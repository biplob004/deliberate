package selfinstall

import (
	"encoding/json"
	"testing"
)

func TestManifests(t *testing.T) {
	var chrome, firefox map[string]any
	b, _ := Manifest("/opt/deliberate-companion", false)
	_ = json.Unmarshal(b, &chrome)
	b, _ = Manifest("/opt/deliberate-companion", true)
	_ = json.Unmarshal(b, &firefox)

	if chrome["name"] != HostName || chrome["type"] != "stdio" || chrome["path"] != "/opt/deliberate-companion" {
		t.Errorf("chrome manifest: %v", chrome)
	}
	origins := chrome["allowed_origins"].([]any)
	if origins[0] != "chrome-extension://dfognddmdpjplifhkdcmjbcakgeofdkg/" {
		t.Errorf("origins: %v", origins)
	}
	if _, ok := firefox["allowed_origins"]; ok || firefox["allowed_extensions"].([]any)[0] != FirefoxExtensionID {
		t.Errorf("firefox manifest: %v", firefox)
	}
}
