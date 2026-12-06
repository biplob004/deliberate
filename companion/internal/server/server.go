// Package server answers the extension's messages over Native Messaging.
//
// Requests (extension → companion), each with a unique "id":
//
//	{type:"hello"}                                    → {type:"hello", version, tools}
//	{type:"prepare"}                                  → progress…, {type:"ready", tools}
//	{type:"transcript", videoId, ollamaUrl, model}    → progress…, {type:"transcript", meta, parts}, {type:"text", seq, text}×parts
//	{type:"cancel", target}                           → stops request `target`
//
// Any request can end with {type:"error", code, msg}.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"sync"

	"deliberate/companion/internal/nativemsg"
	"deliberate/companion/internal/tools"
	"deliberate/companion/internal/transcript"
)

// Version of the companion, reported by hello (set at build time).
var Version = "dev"

// TextPartSize keeps each message well under the 1 MB browser limit.
const TextPartSize = 256 * 1024

type request struct {
	ID        string `json:"id"`
	Type      string `json:"type"`
	VideoID   string `json:"videoId"`
	OllamaURL string `json:"ollamaUrl"`
	Model     string `json:"model"`
	Target    string `json:"target"`
}

type Server struct {
	out     *nativemsg.Writer
	mu      sync.Mutex
	cancels map[string]context.CancelFunc
	toolsMu sync.Mutex // one tool download/update at a time
	wg      sync.WaitGroup
}

func New(w io.Writer) *Server {
	return &Server{out: nativemsg.NewWriter(w), cancels: map[string]context.CancelFunc{}}
}

// Serve handles messages until the browser closes the connection.
func (s *Server) Serve(in io.Reader) error {
	transcript.PruneCache()
	for {
		raw, err := nativemsg.Read(in)
		if err != nil {
			s.cancelAll()
			s.wg.Wait()
			if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
				return nil
			}
			return err
		}
		var req request
		if err := json.Unmarshal(raw, &req); err != nil || req.ID == "" {
			_ = s.out.Send(map[string]any{"type": "error", "code": "BAD_REQUEST", "msg": "malformed message"})
			continue
		}
		s.dispatch(req)
	}
}

func (s *Server) send(id string, msg map[string]any) {
	msg["id"] = id
	_ = s.out.Send(msg)
}

func (s *Server) sendErr(id string, err error) {
	var te *transcript.Error
	switch {
	case errors.As(err, &te):
		s.send(id, map[string]any{"type": "error", "code": te.Code, "msg": te.Msg})
	case errors.Is(err, context.Canceled):
		s.send(id, map[string]any{"type": "error", "code": "CANCELLED", "msg": "Stopped."})
	default:
		s.send(id, map[string]any{"type": "error", "code": "INTERNAL", "msg": err.Error()})
	}
}

func (s *Server) dispatch(req request) {
	switch req.Type {
	case "hello":
		s.send(req.ID, map[string]any{"type": "hello", "version": Version, "tools": tools.CurrentStatus(context.Background())})
	case "cancel":
		s.mu.Lock()
		if c := s.cancels[req.Target]; c != nil {
			c()
		}
		s.mu.Unlock()
	case "prepare", "transcript":
		ctx, cancel := context.WithCancel(context.Background())
		s.mu.Lock()
		s.cancels[req.ID] = cancel
		s.mu.Unlock()
		s.wg.Add(1)
		go func() {
			defer s.wg.Done()
			defer func() {
				s.mu.Lock()
				delete(s.cancels, req.ID)
				s.mu.Unlock()
				cancel()
			}()
			s.run(ctx, req)
		}()
	default:
		s.send(req.ID, map[string]any{"type": "error", "code": "BAD_REQUEST", "msg": "unknown request type " + req.Type})
	}
}

func (s *Server) run(ctx context.Context, req request) {
	progress := func(msg string) { s.send(req.ID, map[string]any{"type": "progress", "msg": msg}) }

	s.toolsMu.Lock()
	t, err := tools.Ensure(ctx, progress)
	s.toolsMu.Unlock()
	if err != nil {
		s.sendErr(req.ID, &transcript.Error{Code: "TOOLS_MISSING", Msg: err.Error()})
		return
	}
	if req.Type == "prepare" {
		s.send(req.ID, map[string]any{"type": "ready", "tools": tools.CurrentStatus(ctx)})
		return
	}

	res, err := transcript.Get(ctx, t, req.VideoID, transcript.AI{OllamaURL: req.OllamaURL, Model: req.Model}, progress)
	if err != nil {
		s.sendErr(req.ID, err)
		return
	}
	parts := splitText(res.Text, TextPartSize)
	meta := *res
	meta.Text = ""
	s.send(req.ID, map[string]any{"type": "transcript", "meta": meta, "parts": len(parts)})
	for i, p := range parts {
		s.send(req.ID, map[string]any{"type": "text", "seq": i, "text": p})
	}
}

// splitText cuts text into pieces of at most n bytes without splitting a UTF-8 character.
func splitText(text string, n int) []string {
	var parts []string
	for len(text) > n {
		cut := n
		for cut > 0 && (text[cut]&0xC0) == 0x80 {
			cut--
		}
		parts = append(parts, text[:cut])
		text = text[cut:]
	}
	return append(parts, text)
}

func (s *Server) cancelAll() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, c := range s.cancels {
		c()
	}
}
