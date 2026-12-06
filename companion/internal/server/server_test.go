package server

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestSplitTextKeepsCharactersWhole(t *testing.T) {
	text := strings.Repeat("नमस्ते दुनिया ", 5000) // multi-byte characters
	parts := splitText(text, 1000)
	if strings.Join(parts, "") != text {
		t.Fatal("parts don't add up to the text")
	}
	for _, p := range parts {
		if len(p) > 1000 || !utf8.ValidString(p) {
			t.Fatalf("bad part: %d bytes, valid=%v", len(p), utf8.ValidString(p))
		}
	}
}
