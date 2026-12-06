// Package nativemsg implements the browser Native Messaging framing: every
// message is a 32-bit length in native byte order followed by UTF-8 JSON.
package nativemsg

import (
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

// MaxOutgoing is the browser's limit for one message sent to the extension.
const MaxOutgoing = 1024 * 1024

// maxIncoming guards against a corrupt length prefix (browsers allow 64 MiB).
const maxIncoming = 64 << 20

var ErrTooLarge = errors.New("message larger than 1 MB")

// Read returns the next message body, or io.EOF when the browser closes the pipe.
func Read(r io.Reader) ([]byte, error) {
	var n uint32
	if err := binary.Read(r, binary.NativeEndian, &n); err != nil {
		return nil, err
	}
	if n > maxIncoming {
		return nil, fmt.Errorf("incoming message of %d bytes is too large", n)
	}
	buf := make([]byte, n)
	if _, err := io.ReadFull(r, buf); err != nil {
		return nil, err
	}
	return buf, nil
}

// Writer sends messages; safe for concurrent use.
type Writer struct {
	mu sync.Mutex
	w  io.Writer
}

func NewWriter(w io.Writer) *Writer { return &Writer{w: w} }

func (w *Writer) Send(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	if len(b) > MaxOutgoing {
		return ErrTooLarge
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if err := binary.Write(w.w, binary.NativeEndian, uint32(len(b))); err != nil {
		return err
	}
	_, err = w.w.Write(b)
	return err
}
