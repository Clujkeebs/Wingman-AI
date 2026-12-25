package main

import (
	"context"
	"encoding/json"
	"testing"
)

func TestPowerLimits(t *testing.T) {
	var n nightLease
	defer n.close()
	for _, raw := range []string{`{"until":-1}`, `{"until":"tomorrow"}`, `{"until":9999999999999}`} {
		if _, err := n.set(context.Background(), json.RawMessage(raw), nil); err == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
	if s, err := n.set(context.Background(), json.RawMessage(`{"until":0}`), nil); err != nil || s.Awake {
		t.Fatal("stopping should release the lease")
	}
}
