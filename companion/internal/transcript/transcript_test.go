package transcript

import (
	"strings"
	"testing"
)

func formats(ext ...string) []TrackFormat {
	out := make([]TrackFormat, len(ext))
	for i, e := range ext {
		out[i] = TrackFormat{Ext: e}
	}
	return out
}

func TestPickCaptionTrack(t *testing.T) {
	j := formats("json3", "vtt")
	cases := []struct {
		name string
		info Info
		want string
	}{
		{"manual in video language", Info{Language: "de", Subtitles: map[string][]TrackFormat{"en": j, "de": j}}, "captions (de)"},
		{"manual English otherwise", Info{Language: "ja", Subtitles: map[string][]TrackFormat{"fr": j, "en-GB": j}}, "captions (en-GB)"},
		{"ignores live chat", Info{Subtitles: map[string][]TrackFormat{"live_chat": formats("json")}, AutoCaption: map[string][]TrackFormat{"en-orig": j, "en": j}}, "auto-captions (en)"},
		{"auto original, not a translation", Info{Language: "hi", AutoCaption: map[string][]TrackFormat{"ar": j, "en": j, "hi-orig": j, "hi": j}}, "auto-captions (hi)"},
		{"needs json3", Info{Subtitles: map[string][]TrackFormat{"en": formats("vtt")}}, ""},
	}
	for _, c := range cases {
		got := PickCaptionTrack(&c.info)
		label := ""
		if got != nil {
			label = got.Label
		}
		if label != c.want {
			t.Errorf("%s: got %q, want %q", c.name, label, c.want)
		}
	}
	if tr := PickCaptionTrack(&cases[3].info); !tr.Auto || tr.Code != "hi-orig" {
		t.Errorf("auto track = %+v", tr)
	}
}

func TestParseJSON3(t *testing.T) {
	raw := []byte(`{"events":[
		{"tStartMs":0,"segs":[{"utf8":"Hello"},{"utf8":" world"}]},
		{"tStartMs":1500,"segs":[{"utf8":"\n"}]},
		{"tStartMs":30000,"segs":[{"utf8":"still   minute one"}]},
		{"tStartMs":61000,"segs":[{"utf8":"minute two"}]},
		{"tStartMs":3725000,"segs":[{"utf8":"an hour in"}]}
	]}`)
	got, err := ParseJSON3(raw)
	if err != nil {
		t.Fatal(err)
	}
	want := "[0:00] Hello world still minute one\n[1:01] minute two\n[1:02:05] an hour in"
	if got != want {
		t.Errorf("got\n%q\nwant\n%q", got, want)
	}
}

func TestClassifyErrors(t *testing.T) {
	err := classify("WARNING: x\nERROR: [youtube] abc: Sign in to confirm you're not a bot", nil)
	if e, ok := err.(*Error); !ok || e.Code != "YTDLP_BLOCKED" {
		t.Errorf("got %v", err)
	}
	err = classify("ERROR: [youtube] abc: Video unavailable", nil)
	if e := err.(*Error); e.Code != "VIDEO_UNAVAILABLE" || strings.Contains(e.Msg, "ERROR") {
		t.Errorf("got %+v", e)
	}
}

func TestRejectsBadIDs(t *testing.T) {
	_, err := Get(nil, nil, "../../etc", AI{}, func(string) {})
	if e, ok := err.(*Error); !ok || e.Code != "BAD_REQUEST" {
		t.Errorf("got %v", err)
	}
}
