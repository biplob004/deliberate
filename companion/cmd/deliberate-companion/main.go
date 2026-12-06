// deliberate-companion fetches YouTube transcripts for Deliberate's Ask video.
//
// Double-click it (or run it with no arguments) to install it for the current
// user. After that the browser starts it when needed.
//
//	deliberate-companion                 install (same as "install")
//	deliberate-companion uninstall       remove it and its browser registrations
//	deliberate-companion transcript ID   print a video's transcript (for testing)
//	deliberate-companion register DIR    write the browser manifest into DIR (for development)
//	deliberate-companion version
package main

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"deliberate/companion/internal/selfinstall"
	"deliberate/companion/internal/server"
	"deliberate/companion/internal/tools"
	"deliberate/companion/internal/transcript"
)

func main() {
	args := os.Args[1:]

	// Started by a browser: Chrome passes the extension's origin, Firefox
	// passes the manifest path and the extension ID.
	if len(args) > 0 && (strings.HasPrefix(args[0], "chrome-extension://") || strings.HasSuffix(args[0], ".json")) {
		if err := server.New(os.Stdout).Serve(os.Stdin); err != nil {
			fmt.Fprintln(os.Stderr, "deliberate-companion:", err)
			os.Exit(1)
		}
		return
	}

	cmd := "install"
	if len(args) > 0 {
		cmd = strings.TrimLeft(args[0], "-")
	}
	switch cmd {
	case "install":
		install(len(args) == 0)
	case "uninstall":
		if err := selfinstall.Uninstall(); err != nil {
			exit("Couldn't uninstall: %v", err)
		}
		fmt.Println("Deliberate companion removed.")
	case "transcript":
		if len(args) < 2 {
			exit("usage: deliberate-companion transcript VIDEO_ID")
		}
		printTranscript(args[1])
	case "register":
		if len(args) < 2 {
			exit("usage: deliberate-companion register DIR")
		}
		self, _ := os.Executable()
		self, _ = filepath.Abs(self)
		p, err := selfinstall.WriteManifest(args[1], self, false)
		if err != nil {
			exit("%v", err)
		}
		fmt.Println(p)
	case "version":
		fmt.Println(server.Version)
	default:
		exit("unknown command %q", cmd)
	}
}

func install(doubleClicked bool) {
	res, err := selfinstall.Install()
	if err != nil {
		fmt.Println("Couldn't install the Deliberate companion:", err)
	} else {
		fmt.Println("Deliberate companion installed.")
		fmt.Println("  Program:", res.Exe)
		fmt.Println("  Registered with:", strings.Join(res.Registered, ", "))
		fmt.Println("\nReturn to the Deliberate Setup page in your browser. You can close this window.")
	}
	// A double-clicked console window on Windows closes instantly; keep it open.
	if doubleClicked && runtime.GOOS == "windows" {
		fmt.Print("\nPress Enter to close.")
		_, _ = bufio.NewReader(os.Stdin).ReadString('\n')
	}
	if err != nil {
		os.Exit(1)
	}
}

func printTranscript(id string) {
	ctx := context.Background()
	progress := func(m string) { fmt.Fprintln(os.Stderr, "·", m) }
	t, err := tools.Ensure(ctx, progress)
	if err != nil {
		exit("%v", err)
	}
	ai := transcript.AI{OllamaURL: envOr("OLLAMA_URL", "http://127.0.0.1:11434"), Model: envOr("MODEL", "lfm3-omni")}
	r, err := transcript.Get(ctx, t, id, ai, progress)
	if err != nil {
		exit("%v", err)
	}
	fmt.Fprintf(os.Stderr, "· %s | %s | %s | source: %s\n", r.Title, r.Channel, transcript.Timestamp(r.Duration), r.Source)
	fmt.Println(r.Text)
}

func envOr(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func exit(format string, a ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", a...)
	os.Exit(1)
}
