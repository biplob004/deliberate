// Package paths says where the companion keeps its files. Everything lives in
// the user's own folders, so installing never needs administrator rights.
package paths

import (
	"os"
	"path/filepath"
	"runtime"
)

func home() string {
	h, _ := os.UserHomeDir()
	return h
}

// AppDir holds the installed companion and its tools.
//
//	Windows: %LOCALAPPDATA%\Deliberate
//	macOS:   ~/Library/Application Support/Deliberate
//	Linux:   $XDG_DATA_HOME/deliberate (default ~/.local/share/deliberate)
func AppDir() string {
	switch runtime.GOOS {
	case "windows":
		if d := os.Getenv("LOCALAPPDATA"); d != "" {
			return filepath.Join(d, "Deliberate")
		}
		return filepath.Join(home(), "AppData", "Local", "Deliberate")
	case "darwin":
		return filepath.Join(home(), "Library", "Application Support", "Deliberate")
	default:
		if d := os.Getenv("XDG_DATA_HOME"); d != "" {
			return filepath.Join(d, "deliberate")
		}
		return filepath.Join(home(), ".local", "share", "deliberate")
	}
}

// ToolsDir holds downloaded yt-dlp (and a JS runtime if the system has none).
func ToolsDir() string { return filepath.Join(AppDir(), "tools") }

// CacheDir holds transcripts. Safe to delete.
func CacheDir() string {
	if d, err := os.UserCacheDir(); err == nil {
		return filepath.Join(d, "deliberate")
	}
	return filepath.Join(AppDir(), "cache")
}

// Exe adds ".exe" on Windows.
func Exe(name string) string {
	if runtime.GOOS == "windows" {
		return name + ".exe"
	}
	return name
}
