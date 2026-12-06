//go:build network

package tools

import (
	"context"
	"os"
	"testing"
)

// go test -tags network ./internal/tools  (downloads ~40 MB)
func TestDownloadDeno(t *testing.T) {
	t.Setenv("XDG_DATA_HOME", t.TempDir())
	if err := os.MkdirAll(ToolsDirForTest(), 0o755); err != nil {
		t.Fatal(err)
	}
	p, err := downloadDeno(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if st, err := os.Stat(p); err != nil || st.Size() < 10<<20 {
		t.Fatalf("deno at %s: %v", p, err)
	}
}
