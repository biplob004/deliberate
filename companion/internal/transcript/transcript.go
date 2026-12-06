// Package transcript gets the spoken text of a YouTube video from its
// captions (manual or YouTube's auto-generated ones). Results are cached on
// disk. Videos without captions are reported as NO_CAPTIONS.
package transcript

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"deliberate/companion/internal/paths"
	"deliberate/companion/internal/tools"
)

// CacheDays is how long transcripts are kept.
const CacheDays = 30

var videoID = regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`)

// Result is a video's transcript and details.
type Result struct {
	VideoID  string  `json:"videoId"`
	Title    string  `json:"title"`
	Channel  string  `json:"channel"`
	Duration float64 `json:"duration"`
	Language string  `json:"language"`
	// Source is "captions (en)" or "auto-captions (en)".
	Source string `json:"source"`
	// Text has a "[m:ss]" marker about once a minute.
	Text string `json:"text"`
}

// Error carries a stable code the extension can show a specific fix for.
type Error struct {
	Code string
	Msg  string
}

func (e *Error) Error() string { return e.Msg }

func fail(code, format string, a ...any) error {
	return &Error{Code: code, Msg: fmt.Sprintf(format, a...)}
}

// Get returns the transcript, from the cache when possible.
func Get(ctx context.Context, t *tools.Tools, id string, progress func(string)) (*Result, error) {
	if !videoID.MatchString(id) {
		return nil, fail("BAD_REQUEST", "not a YouTube video ID: %q", id)
	}
	if r := fromCache(id); r != nil {
		progress("Using saved transcript (" + r.Source + ")")
		return r, nil
	}

	tmp, err := os.MkdirTemp("", "deliberate-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(tmp)

	progress("Looking for captions…")
	infoPath := filepath.Join(tmp, "info.json")
	raw, err := ytdlp(ctx, t, "-J", "--skip-download", "https://www.youtube.com/watch?v="+id)
	if err != nil {
		return nil, err
	}
	if err := os.WriteFile(infoPath, raw, 0o644); err != nil {
		return nil, err
	}
	var info Info
	if err := json.Unmarshal(raw, &info); err != nil {
		return nil, fmt.Errorf("reading video details: %w", err)
	}

	res := &Result{VideoID: id, Title: info.Title, Channel: info.channel(), Duration: info.Duration, Language: info.Language}
	track := PickCaptionTrack(&info)
	if track == nil {
		return nil, fail("NO_CAPTIONS", "This video has no captions, so Ask can't read it.")
	}
	progress("Reading " + track.Label + "…")
	text, err := downloadCaptions(ctx, t, infoPath, tmp, track)
	if err != nil {
		return nil, err
	}
	if len(strings.Fields(text)) < 20 {
		return nil, fail("NO_CAPTIONS", "This video's captions are almost empty, so Ask can't read it.")
	}
	res.Source, res.Text = track.Label, text
	toCache(res)
	return res, nil
}

// ---- yt-dlp ----

// Info is the part of yt-dlp's -J output Deliberate uses.
type Info struct {
	Title       string                   `json:"title"`
	Channel     string                   `json:"channel"`
	Uploader    string                   `json:"uploader"`
	Duration    float64                  `json:"duration"`
	Language    string                   `json:"language"`
	Subtitles   map[string][]TrackFormat `json:"subtitles"`
	AutoCaption map[string][]TrackFormat `json:"automatic_captions"`
}

type TrackFormat struct {
	Ext string `json:"ext"`
}

func (i *Info) channel() string {
	if i.Channel != "" {
		return i.Channel
	}
	return i.Uploader
}

func ytdlp(ctx context.Context, t *tools.Tools, args ...string) ([]byte, error) {
	base := []string{"--no-warnings", "--no-progress", "--no-playlist", "--js-runtimes", t.JSRuntime}
	cmd := exec.CommandContext(ctx, t.YtDlp, append(base, args...)...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, classify(stderr.String(), err)
	}
	return out, nil
}

// classify turns yt-dlp's error text into a code with a fix the user can act on.
func classify(stderr string, err error) error {
	msg := strings.TrimSpace(stderr)
	if i := strings.LastIndex(msg, "ERROR: "); i >= 0 {
		msg = msg[i+len("ERROR: "):]
	}
	if msg == "" {
		msg = err.Error()
	}
	switch low := strings.ToLower(msg); {
	case strings.Contains(low, "sign in to confirm") || strings.Contains(low, "http error 403") || strings.Contains(low, "http error 429"):
		return fail("YTDLP_BLOCKED", "YouTube refused the request. Try again in a while; yt-dlp updates itself daily. (%s)", firstLine(msg))
	case strings.Contains(low, "video unavailable") || strings.Contains(low, "private video"):
		return fail("VIDEO_UNAVAILABLE", "This video is unavailable or private.")
	case strings.Contains(low, "members-only") || strings.Contains(low, "join this channel"):
		return fail("VIDEO_UNAVAILABLE", "This video is for channel members only.")
	}
	return fail("YTDLP_ERROR", "yt-dlp: %s", firstLine(msg))
}

func firstLine(s string) string {
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = s[:i]
	}
	if len(s) > 300 {
		s = s[:300]
	}
	return s
}

// ---- captions ----

// CaptionTrack is the chosen caption language.
type CaptionTrack struct {
	Code  string
	Auto  bool
	Label string
}

func hasJSON3(fs []TrackFormat) bool {
	for _, f := range fs {
		if f.Ext == "json3" {
			return true
		}
	}
	return false
}

// PickCaptionTrack prefers manual captions in the video's language, then
// English, then any; then the auto-generated original-language track
// ("<lang>-orig"). Machine translations are never used: they are less
// accurate and quickly rate-limited.
func PickCaptionTrack(info *Info) *CaptionTrack {
	lang := strings.SplitN(info.Language, "-", 2)[0]
	codes := func(m map[string][]TrackFormat) []string {
		out := make([]string, 0, len(m))
		for c, fs := range m {
			if c != "live_chat" && hasJSON3(fs) {
				out = append(out, c)
			}
		}
		sort.Strings(out)
		return out
	}
	manual := codes(info.Subtitles)
	for _, pref := range []func(string) bool{
		func(c string) bool { return lang != "" && strings.SplitN(c, "-", 2)[0] == lang },
		func(c string) bool { return strings.HasPrefix(c, "en") },
		func(string) bool { return true },
	} {
		for _, c := range manual {
			if pref(c) {
				return &CaptionTrack{Code: c, Label: "captions (" + c + ")"}
			}
		}
	}
	auto := codes(info.AutoCaption)
	for _, pref := range []func(string) bool{
		func(c string) bool { return strings.HasSuffix(c, "-orig") },
		func(c string) bool { return lang != "" && c == lang },
		func(c string) bool { return c == "en" },
	} {
		for _, c := range auto {
			if pref(c) {
				return &CaptionTrack{Code: c, Auto: true, Label: "auto-captions (" + strings.TrimSuffix(c, "-orig") + ")"}
			}
		}
	}
	return nil
}

func downloadCaptions(ctx context.Context, t *tools.Tools, infoPath, tmp string, track *CaptionTrack) (string, error) {
	flag := "--write-subs"
	if track.Auto {
		flag = "--write-auto-subs"
	}
	if _, err := ytdlp(ctx, t, "--load-info-json", infoPath, "--skip-download", flag,
		"--sub-langs", regexp.QuoteMeta(track.Code), "--sub-format", "json3", "-o", filepath.Join(tmp, "sub")); err != nil {
		return "", err
	}
	files, _ := filepath.Glob(filepath.Join(tmp, "sub*.json3"))
	if len(files) == 0 {
		return "", errors.New("caption file missing")
	}
	raw, err := os.ReadFile(files[0])
	if err != nil {
		return "", err
	}
	return ParseJSON3(raw)
}

// ParseJSON3 turns YouTube's json3 captions into text with a [m:ss] marker
// about once a minute.
func ParseJSON3(raw []byte) (string, error) {
	var doc struct {
		Events []struct {
			TStartMs float64 `json:"tStartMs"`
			Segs     []struct {
				UTF8 string `json:"utf8"`
			} `json:"segs"`
		} `json:"events"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return "", err
	}
	var b strings.Builder
	nextMark := 0.0
	for _, ev := range doc.Events {
		var line strings.Builder
		for _, s := range ev.Segs {
			line.WriteString(s.UTF8)
		}
		text := strings.TrimSpace(strings.ReplaceAll(line.String(), "\n", " "))
		if text == "" {
			continue
		}
		t := ev.TStartMs / 1000
		if t >= nextMark {
			if b.Len() > 0 {
				b.WriteString("\n")
			}
			fmt.Fprintf(&b, "[%s] ", Timestamp(t))
			nextMark = t + 60
		}
		b.WriteString(text)
		b.WriteString(" ")
	}
	text := spaces.ReplaceAllString(b.String(), " ")
	return strings.TrimSpace(strings.ReplaceAll(text, " \n", "\n")), nil
}

var spaces = regexp.MustCompile(`[ \t]+`)

// Timestamp formats seconds as m:ss or h:mm:ss.
func Timestamp(sec float64) string {
	s := int(sec)
	h, m := s/3600, s%3600/60
	if h > 0 {
		return fmt.Sprintf("%d:%02d:%02d", h, m, s%60)
	}
	return fmt.Sprintf("%d:%02d", m, s%60)
}

// ---- cache ----

func cachePath(id string) string { return filepath.Join(paths.CacheDir(), "transcripts", id+".json") }

func fromCache(id string) *Result {
	b, err := os.ReadFile(cachePath(id))
	if err != nil {
		return nil
	}
	var r Result
	if json.Unmarshal(b, &r) != nil || r.Text == "" {
		return nil
	}
	return &r
}

func toCache(r *Result) {
	p := cachePath(r.VideoID)
	if os.MkdirAll(filepath.Dir(p), 0o755) != nil {
		return
	}
	if b, err := json.Marshal(r); err == nil {
		_ = os.WriteFile(p, b, 0o644)
	}
}

// PruneCache deletes transcripts older than CacheDays.
func PruneCache() {
	files, _ := filepath.Glob(filepath.Join(paths.CacheDir(), "transcripts", "*.json"))
	for _, f := range files {
		if st, err := os.Stat(f); err == nil && time.Since(st.ModTime()) > CacheDays*24*time.Hour {
			_ = os.Remove(f)
		}
	}
}
