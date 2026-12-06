// Package tools finds or downloads the programs the companion runs:
// yt-dlp (always the official standalone build, kept up to date), a
// JavaScript runtime that yt-dlp needs for YouTube (system Node.js or Deno,
// otherwise a downloaded Deno), and ffmpeg (needed only for videos without
// captions).
package tools

import (
	"archive/zip"
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"deliberate/companion/internal/paths"
)

// Tools are resolved program paths.
type Tools struct {
	YtDlp  string
	FFmpeg string // empty if not found
	// JSRuntime is the value for yt-dlp's --js-runtimes, e.g. "node:/usr/bin/node".
	JSRuntime string
}

// Status describes what's present without downloading anything.
type Status struct {
	YtDlp     string `json:"ytdlp"`     // version, or "" if not downloaded yet
	FFmpeg    bool   `json:"ffmpeg"`    // found on this computer
	JSRuntime string `json:"jsRuntime"` // "node", "deno", or ""
}

const updateEvery = 24 * time.Hour

func ytDlpPath() string { return filepath.Join(paths.ToolsDir(), paths.Exe("yt-dlp")) }

// CurrentStatus reports tool availability without side effects.
func CurrentStatus(ctx context.Context) Status {
	s := Status{FFmpeg: findFFmpeg() != ""}
	if _, err := os.Stat(ytDlpPath()); err == nil {
		out, err := exec.CommandContext(ctx, ytDlpPath(), "--version").Output()
		if err == nil {
			s.YtDlp = strings.TrimSpace(string(out))
		}
	}
	if rt := findJSRuntime(); rt != "" {
		s.JSRuntime = strings.SplitN(rt, ":", 2)[0]
	}
	return s
}

// Ensure returns usable tools, downloading yt-dlp (and Deno if needed) on
// first use and updating yt-dlp at most once a day.
func Ensure(ctx context.Context, progress func(string)) (*Tools, error) {
	if err := os.MkdirAll(paths.ToolsDir(), 0o755); err != nil {
		return nil, err
	}
	t := &Tools{YtDlp: ytDlpPath(), FFmpeg: findFFmpeg()}

	if _, err := os.Stat(t.YtDlp); err != nil {
		progress("Downloading yt-dlp (one time)…")
		if err := downloadYtDlp(ctx, t.YtDlp); err != nil {
			return nil, fmt.Errorf("downloading yt-dlp: %w", err)
		}
		touch(updateStamp())
	} else if stale(updateStamp()) {
		progress("Updating yt-dlp…")
		uctx, cancel := context.WithTimeout(ctx, 90*time.Second)
		_ = exec.CommandContext(uctx, t.YtDlp, "-U").Run() // keep going with the old one if this fails
		cancel()
		touch(updateStamp())
	}

	t.JSRuntime = findJSRuntime()
	if t.JSRuntime == "" {
		progress("Downloading a JavaScript runtime for yt-dlp (one time)…")
		p, err := downloadDeno(ctx)
		if err != nil {
			return nil, fmt.Errorf("downloading Deno: %w", err)
		}
		t.JSRuntime = "deno:" + p
	}
	return t, nil
}

func updateStamp() string { return filepath.Join(paths.ToolsDir(), ".yt-dlp-updated") }

func stale(stamp string) bool {
	st, err := os.Stat(stamp)
	return err != nil || time.Since(st.ModTime()) > updateEvery
}

func touch(p string) {
	_ = os.WriteFile(p, []byte(time.Now().Format(time.RFC3339)), 0o644)
}

// ---- finding programs ----
// When the browser starts the companion it may not inherit the shell's PATH
// (for example nvm's Node), so common install locations are checked too.

func findFirst(cands ...string) string {
	for _, c := range cands {
		if c == "" {
			continue
		}
		if filepath.IsAbs(c) {
			if st, err := os.Stat(c); err == nil && !st.IsDir() {
				return c
			}
			continue
		}
		if p, err := exec.LookPath(c); err == nil {
			return p
		}
	}
	return ""
}

func findFFmpeg() string {
	return findFirst(paths.Exe("ffmpeg"), "/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg",
		filepath.Join(paths.ToolsDir(), paths.Exe("ffmpeg")))
}

func findJSRuntime() string {
	h, _ := os.UserHomeDir()
	if p := findFirst(paths.Exe("deno"), filepath.Join(h, ".deno", "bin", paths.Exe("deno")),
		filepath.Join(paths.ToolsDir(), paths.Exe("deno"))); p != "" {
		return "deno:" + p
	}
	nvm, _ := filepath.Glob(filepath.Join(h, ".nvm", "versions", "node", "*", "bin", "node"))
	sort.Sort(sort.Reverse(sort.StringSlice(nvm))) // newest-looking first
	cands := append([]string{paths.Exe("node"), "/usr/bin/node", "/usr/local/bin/node", "/opt/homebrew/bin/node"}, nvm...)
	if p := findFirst(cands...); p != "" {
		return "node:" + p
	}
	return ""
}

// ---- downloads (always verified against the publisher's SHA-256 sums) ----

func ytDlpAsset() (string, error) {
	switch runtime.GOOS + "/" + runtime.GOARCH {
	case "linux/amd64":
		return "yt-dlp_linux", nil
	case "linux/arm64":
		return "yt-dlp_linux_aarch64", nil
	case "darwin/amd64", "darwin/arm64":
		return "yt-dlp_macos", nil
	case "windows/amd64", "windows/arm64":
		return "yt-dlp.exe", nil
	}
	return "", fmt.Errorf("no yt-dlp build for %s/%s", runtime.GOOS, runtime.GOARCH)
}

func downloadYtDlp(ctx context.Context, dest string) error {
	asset, err := ytDlpAsset()
	if err != nil {
		return err
	}
	base := "https://github.com/yt-dlp/yt-dlp/releases/latest/download/"
	sums, err := fetch(ctx, base+"SHA2-256SUMS")
	if err != nil {
		return err
	}
	want := ""
	sc := bufio.NewScanner(strings.NewReader(string(sums)))
	for sc.Scan() {
		f := strings.Fields(sc.Text())
		if len(f) == 2 && f[1] == asset {
			want = f[0]
		}
	}
	if want == "" {
		return fmt.Errorf("%s missing from SHA2-256SUMS", asset)
	}
	return downloadVerified(ctx, base+asset, want, dest, 0o755)
}

func denoAsset() (string, error) {
	switch runtime.GOOS + "/" + runtime.GOARCH {
	case "linux/amd64":
		return "deno-x86_64-unknown-linux-gnu.zip", nil
	case "linux/arm64":
		return "deno-aarch64-unknown-linux-gnu.zip", nil
	case "darwin/amd64":
		return "deno-x86_64-apple-darwin.zip", nil
	case "darwin/arm64":
		return "deno-aarch64-apple-darwin.zip", nil
	case "windows/amd64":
		return "deno-x86_64-pc-windows-msvc.zip", nil
	}
	return "", fmt.Errorf("no Deno build for %s/%s", runtime.GOOS, runtime.GOARCH)
}

func downloadDeno(ctx context.Context) (string, error) {
	asset, err := denoAsset()
	if err != nil {
		return "", err
	}
	base := "https://github.com/denoland/deno/releases/latest/download/"
	sum, err := fetch(ctx, base+asset+".sha256sum")
	if err != nil {
		return "", err
	}
	want := strings.Fields(string(sum))
	if len(want) == 0 {
		return "", fmt.Errorf("empty checksum for %s", asset)
	}
	zipPath := filepath.Join(paths.ToolsDir(), asset)
	if err := downloadVerified(ctx, base+asset, want[0], zipPath, 0o644); err != nil {
		return "", err
	}
	defer os.Remove(zipPath)
	dest := filepath.Join(paths.ToolsDir(), paths.Exe("deno"))
	if err := unzipOne(zipPath, paths.Exe("deno"), dest); err != nil {
		return "", err
	}
	return dest, nil
}

func fetch(ctx context.Context, url string) ([]byte, error) {
	req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("%s: HTTP %d", url, resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 1<<20))
}

func downloadVerified(ctx context.Context, url, wantSHA, dest string, mode os.FileMode) error {
	req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("%s: HTTP %d", url, resp.StatusCode)
	}
	tmp := dest + ".download"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return err
	}
	h := sha256.New()
	if _, err := io.Copy(io.MultiWriter(f, h), resp.Body); err != nil {
		f.Close()
		os.Remove(tmp)
		return err
	}
	f.Close()
	if got := hex.EncodeToString(h.Sum(nil)); !strings.EqualFold(got, wantSHA) {
		os.Remove(tmp)
		return fmt.Errorf("checksum mismatch for %s", filepath.Base(url))
	}
	return os.Rename(tmp, dest)
}

func unzipOne(zipPath, name, dest string) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer zr.Close()
	for _, f := range zr.File {
		if filepath.Base(f.Name) != name {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		defer rc.Close()
		out, err := os.OpenFile(dest, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
		if err != nil {
			return err
		}
		if _, err := io.Copy(out, rc); err != nil {
			out.Close()
			return err
		}
		return out.Close()
	}
	return fmt.Errorf("%s not found in %s", name, filepath.Base(zipPath))
}
