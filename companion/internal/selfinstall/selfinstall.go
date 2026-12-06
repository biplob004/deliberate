// Package selfinstall installs the companion for the current user: it copies
// the program into the user's app folder and registers it as a Native
// Messaging host with every browser it finds. No administrator rights needed.
package selfinstall

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"deliberate/companion/internal/paths"
)

// HostName is the Native Messaging name the extension connects to.
const HostName = "com.deliberate.companion"

// ChromeExtensionIDs may talk to the companion: the development build's fixed
// ID (from its manifest key). Add the Chrome Web Store ID once published.
var ChromeExtensionIDs = []string{"dfognddmdpjplifhkdcmjbcakgeofdkg"}

// FirefoxExtensionID is the gecko ID from the extension's Firefox manifest.
const FirefoxExtensionID = "deliberate@deliberate-extension"

// Browser is one place a Native Messaging manifest can be registered.
type Browser struct {
	Name    string
	Firefox bool
	// ConfigDir must exist for the browser to count as installed (not Windows).
	ConfigDir string
	// ManifestDir is where the manifest file goes (Linux, macOS).
	ManifestDir string
	// RegistryKey points the browser at the manifest (Windows, under HKCU).
	RegistryKey string
}

func home() string {
	h, _ := os.UserHomeDir()
	return h
}

// Browsers lists the supported browsers for this operating system.
func Browsers() []Browser {
	h := home()
	switch runtime.GOOS {
	case "darwin":
		as := filepath.Join(h, "Library", "Application Support")
		mk := func(name, dir string, ff bool) Browser {
			sub := "NativeMessagingHosts"
			return Browser{Name: name, Firefox: ff, ConfigDir: filepath.Join(as, dir), ManifestDir: filepath.Join(as, dir, sub)}
		}
		return []Browser{
			mk("Google Chrome", "Google/Chrome", false),
			mk("Chromium", "Chromium", false),
			mk("Microsoft Edge", "Microsoft Edge", false),
			mk("Brave", "BraveSoftware/Brave-Browser", false),
			mk("Firefox", "Mozilla", true),
		}
	case "windows":
		return []Browser{
			{Name: "Google Chrome", RegistryKey: `HKCU\Software\Google\Chrome\NativeMessagingHosts\` + HostName},
			{Name: "Chromium", RegistryKey: `HKCU\Software\Chromium\NativeMessagingHosts\` + HostName},
			{Name: "Microsoft Edge", RegistryKey: `HKCU\Software\Microsoft\Edge\NativeMessagingHosts\` + HostName},
			{Name: "Brave", RegistryKey: `HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\` + HostName},
			{Name: "Firefox", Firefox: true, RegistryKey: `HKCU\Software\Mozilla\NativeMessagingHosts\` + HostName},
		}
	default: // Linux and other Unix
		cfg := filepath.Join(h, ".config")
		if d := os.Getenv("XDG_CONFIG_HOME"); d != "" {
			cfg = d
		}
		mk := func(name, dir string) Browser {
			return Browser{Name: name, ConfigDir: filepath.Join(cfg, dir), ManifestDir: filepath.Join(cfg, dir, "NativeMessagingHosts")}
		}
		return []Browser{
			mk("Google Chrome", "google-chrome"),
			mk("Google Chrome Beta", "google-chrome-beta"),
			mk("Chromium", "chromium"),
			mk("Microsoft Edge", "microsoft-edge"),
			mk("Brave", "BraveSoftware/Brave-Browser"),
			mk("Vivaldi", "vivaldi"),
			{Name: "Firefox", Firefox: true, ConfigDir: filepath.Join(h, ".mozilla"), ManifestDir: filepath.Join(h, ".mozilla", "native-messaging-hosts")},
		}
	}
}

// Manifest returns the Native Messaging manifest for a browser family.
func Manifest(exePath string, firefox bool) ([]byte, error) {
	m := map[string]any{
		"name":        HostName,
		"description": "Deliberate companion: fetches YouTube transcripts for Ask video",
		"path":        exePath,
		"type":        "stdio",
	}
	if firefox {
		m["allowed_extensions"] = []string{FirefoxExtensionID}
	} else {
		origins := make([]string, len(ChromeExtensionIDs))
		for i, id := range ChromeExtensionIDs {
			origins[i] = "chrome-extension://" + id + "/"
		}
		m["allowed_origins"] = origins
	}
	return json.MarshalIndent(m, "", "  ")
}

// WriteManifest writes the manifest file into dir (used by Install, and by
// tests that point a throwaway browser profile at a development build).
func WriteManifest(dir, exePath string, firefox bool) (string, error) {
	b, err := Manifest(exePath, firefox)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	p := filepath.Join(dir, HostName+".json")
	return p, os.WriteFile(p, b, 0o644)
}

// InstalledExe is where the companion lives after installing.
func InstalledExe() string { return filepath.Join(paths.AppDir(), paths.Exe("deliberate-companion")) }

// Result reports what Install did.
type Result struct {
	Exe        string
	Registered []string
	Skipped    []string
}

// Install copies the running program into the app folder and registers it
// with every browser found. Running it again repairs or updates the install.
func Install() (*Result, error) {
	self, err := os.Executable()
	if err != nil {
		return nil, err
	}
	self, _ = filepath.EvalSymlinks(self)
	dest := InstalledExe()
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return nil, err
	}
	if !samePath(self, dest) {
		if err := copyExe(self, dest); err != nil {
			return nil, fmt.Errorf("copying to %s: %w", dest, err)
		}
	}

	res := &Result{Exe: dest}
	for _, b := range Browsers() {
		ok, err := register(b, dest)
		switch {
		case err != nil:
			return res, fmt.Errorf("%s: %w", b.Name, err)
		case ok:
			res.Registered = append(res.Registered, b.Name)
		default:
			res.Skipped = append(res.Skipped, b.Name)
		}
	}
	if len(res.Registered) == 0 {
		return res, errors.New("no supported browser found (Chrome, Chromium, Edge, Brave or Firefox)")
	}
	return res, nil
}

func register(b Browser, exe string) (bool, error) {
	if runtime.GOOS == "windows" {
		// The manifest lives next to the program; the registry points at it.
		dir := filepath.Join(paths.AppDir(), "manifests", strings.ReplaceAll(b.Name, " ", "-"))
		p, err := WriteManifest(dir, exe, b.Firefox)
		if err != nil {
			return false, err
		}
		out, err := exec.Command("reg", "add", b.RegistryKey, "/ve", "/t", "REG_SZ", "/d", p, "/f").CombinedOutput()
		if err != nil {
			return false, fmt.Errorf("reg add: %v: %s", err, out)
		}
		return true, nil
	}
	if _, err := os.Stat(b.ConfigDir); err != nil {
		return false, nil // browser not installed
	}
	_, err := WriteManifest(b.ManifestDir, exe, b.Firefox)
	return err == nil, err
}

// Uninstall removes every browser registration and the app folder.
func Uninstall() error {
	for _, b := range Browsers() {
		if runtime.GOOS == "windows" {
			_ = exec.Command("reg", "delete", b.RegistryKey, "/f").Run()
			continue
		}
		_ = os.Remove(filepath.Join(b.ManifestDir, HostName+".json"))
	}
	if runtime.GOOS == "windows" {
		// A running .exe can't delete itself; leave the folder if that fails.
		_ = os.RemoveAll(paths.AppDir())
		return nil
	}
	_ = os.RemoveAll(paths.CacheDir())
	return os.RemoveAll(paths.AppDir())
}

func samePath(a, b string) bool {
	ia, err1 := os.Stat(a)
	ib, err2 := os.Stat(b)
	return err1 == nil && err2 == nil && os.SameFile(ia, ib)
}

func copyExe(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dst + ".new"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, dst) // atomic replace, works even while the old one runs (Unix)
}
