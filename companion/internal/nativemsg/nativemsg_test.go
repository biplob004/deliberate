package nativemsg

import (
	"bytes"
	"encoding/binary"
	"strings"
	"testing"
)

func TestRoundTrip(t *testing.T) {
	var buf bytes.Buffer
	w := NewWriter(&buf)
	if err := w.Send(map[string]string{"type": "hello"}); err != nil {
		t.Fatal(err)
	}
	got, err := Read(&buf)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != `{"type":"hello"}` {
		t.Fatalf("got %s", got)
	}
}

func TestRejectsOversizedOutgoing(t *testing.T) {
	w := NewWriter(&bytes.Buffer{})
	if err := w.Send(strings.Repeat("x", MaxOutgoing)); err != ErrTooLarge {
		t.Fatalf("want ErrTooLarge, got %v", err)
	}
}

func TestRejectsCorruptLength(t *testing.T) {
	var buf bytes.Buffer
	_ = binary.Write(&buf, binary.NativeEndian, uint32(maxIncoming+1))
	if _, err := Read(&buf); err == nil {
		t.Fatal("want error")
	}
}
