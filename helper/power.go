package main

import (
	"context"
	"encoding/json"
	"time"
)

type powerState struct {
	Awake   bool `json:"awake"`
	Plugged bool `json:"plugged"`
}

// The socket reader handles requests in order. Closing it releases any lease.
type nightLease struct {
	stop context.CancelFunc
	done chan struct{}
}

func (n *nightLease) close() {
	if n.stop != nil {
		n.stop()
		<-n.done
		n.stop = nil
	}
}

func (n *nightLease) set(parent context.Context, raw json.RawMessage, report func(any)) (powerState, error) {
	var a struct{ Until int64 }
	if json.Unmarshal(raw, &a) != nil || a.Until < 0 || a.Until > time.Now().Add(24*time.Hour).UnixMilli() {
		return powerState{}, errArgs
	}
	n.close()
	if a.Until <= time.Now().UnixMilli() || parent.Err() != nil {
		return powerState{Plugged: onAC()}, nil
	}
	until := time.UnixMilli(a.Until)
	ctx, stop := context.WithDeadline(parent, until)
	done := make(chan struct{})
	n.stop, n.done = stop, done
	ready := make(chan powerState, 1)
	go func() {
		defer close(done)
		defer stop()
		if !onAC() {
			ready <- powerState{}
			return
		}
		release, ok := inhibitSleep(ctx, until)
		if !ok {
			ready <- powerState{Plugged: true}
			return
		}
		ready <- powerState{Awake: true, Plugged: true}
		t := time.NewTicker(10 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				release()
				return
			case <-t.C:
				if !onAC() {
					release()
					if ctx.Err() == nil {
						report(map[string]any{"power": powerState{}})
					}
					return
				}
			}
		}
	}()
	return <-ready, nil
}
