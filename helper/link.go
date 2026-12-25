package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// own talks to their server and to nothing else: an answer that points elsewhere, into the home network for example, is not followed.
var own = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

var errSignedOut = errors.New("signed out")
var errRestart = errors.New("a new version starts")

// Ask is one thing Wingman wants done here.
type Ask struct {
	ID   string          `json:"id"`
	Do   string          `json:"do"`
	Args json.RawMessage `json:"args"`
}

// connect holds the line until it breaks.
func connect(ctx context.Context, c Config) error {
	ctx, end := context.WithCancel(ctx)
	defer end()
	dial, stop := context.WithTimeout(ctx, 20*time.Second)
	ws, r, err := websocket.Dial(dial, strings.Replace(c.Server, "http", "ws", 1)+"/v1/computer", &websocket.DialOptions{HTTPClient: own, HTTPHeader: http.Header{"Authorization": {"Door " + c.Key}, "User-Agent": {"WingmanComputer/" + Version}}})
	stop()
	if err != nil {
		if r != nil && r.StatusCode == http.StatusUnauthorized {
			return errSignedOut
		}
		return err
	}
	defer ws.CloseNow()
	var lease nightLease
	defer lease.close()
	ws.SetReadLimit(4 << 20)
	var write sync.Mutex
	send := func(v any) {
		b, err := json.Marshal(v)
		if err != nil {
			return
		}
		write.Lock()
		defer write.Unlock()
		t, stop := context.WithTimeout(ctx, 30*time.Second)
		defer stop()
		_ = ws.Write(t, websocket.MessageText, b)
	}
	send(map[string]any{"hello": map[string]any{"name": sys.Name(), "os": runtime.GOOS, "version": Version, "can": abilities()}})
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case <-time.After(25 * time.Second):
				t, stop := context.WithTimeout(ctx, 20*time.Second)
				err := ws.Ping(t)
				stop()
				if err != nil {
					end()
					return
				}
			}
		}
	}()
	restart := make(chan struct{}, 1)
	busy := make(chan struct{}, 8)
	var key sync.Mutex
	quiet := func() {} // ends looking at the key for talking
	defer func() { key.Lock(); quiet(); key.Unlock() }()
	for {
		_, b, err := ws.Read(ctx)
		if err != nil {
			select {
			case <-restart:
				return errRestart
			default:
			}
			if websocket.CloseStatus(err) == 4001 {
				return errSignedOut
			}
			return err
		}
		var a Ask
		if json.Unmarshal(b, &a) != nil || a.ID == "" {
			continue
		}
		if a.Do == "awake" {
			v, err := lease.set(ctx, a.Args, send)
			if err != nil {
				send(map[string]any{"id": a.ID, "ok": false, "error": plain(err)})
			} else {
				send(map[string]any{"id": a.ID, "ok": true, "value": v})
			}
			continue
		}
		busy <- struct{}{}
		go func() {
			defer func() {
				<-busy
				if p := recover(); p != nil {
					send(map[string]any{"id": a.ID, "ok": false, "error": "that went wrong on the computer"})
				}
			}()
			if a.Do == "update" {
				err := update(ctx)
				if err != nil {
					send(map[string]any{"id": a.ID, "ok": false, "error": err.Error()})
					return
				}
				send(map[string]any{"id": a.ID, "ok": true})
				restart <- struct{}{}
				end()
				return
			}
			if a.Do == "talkkey" {
				var x struct{ On bool }
				_ = json.Unmarshal(a.Args, &x)
				k, ok := sys.(keyed)
				key.Lock()
				quiet()
				quiet = func() {}
				if ok && x.On {
					w, stop := context.WithCancel(ctx)
					quiet = stop
					go watchKey(w, k, 25*time.Millisecond, func(s string) { send(map[string]any{"key": s}) })
				}
				key.Unlock()
				send(map[string]any{"id": a.ID, "ok": ok, "error": "this computer has no key for that"})
				return
			}
			v, err := do(ctx, c, a.Do, a.Args)
			if err != nil {
				send(map[string]any{"id": a.ID, "ok": false, "error": plain(err)})
				return
			}
			send(map[string]any{"id": a.ID, "ok": true, "value": v})
		}()
	}
}

func plain(err error) string {
	s := strings.ReplaceAll(err.Error(), home(), "~")
	if len(s) > 300 {
		s = s[:300]
	}
	return fmt.Sprint(s)
}
