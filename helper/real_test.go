package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// On a real Mac and a real PC, with their own apps, screen, clipboard and bin. WINGMAN_REAL=1 says that this machine may be used for it.
func TestForReal(t *testing.T) {
	if os.Getenv("WINGMAN_REAL") == "" {
		t.Skip("only where it may")
	}
	app := map[string]string{"darwin": "TextEdit", "windows": "Notepad"}[runtime.GOOS]
	if app == "" {
		t.Skip("not here")
	}
	t.Logf("this is %q", sys.Name())
	there := func(want bool) bool {
		for range 40 {
			l, err := sys.Apps()
			if err != nil {
				t.Fatal(err)
			}
			for _, a := range l {
				if strings.EqualFold(a.Name, app) == want && want {
					return true
				}
			}
			if !want {
				gone := true
				for _, a := range l {
					gone = gone && !strings.EqualFold(a.Name, app)
				}
				if gone {
					return true
				}
			}
			time.Sleep(500 * time.Millisecond)
		}
		return false
	}
	got, err := sys.OpenApp(strings.ToLower(app))
	if err != nil || !strings.EqualFold(got, app) {
		t.Fatalf("open: %q %v", got, err)
	}
	if !there(true) {
		l, _ := sys.Apps()
		t.Fatalf("%s isn't open: %+v", app, l)
	}
	if _, err := sys.Quit(app); err != nil || !there(false) {
		t.Fatalf("quit: %v", err)
	}
	if _, err := sys.OpenApp("no such app at all"); err == nil || !strings.Contains(err.Error(), "no app called") {
		t.Fatalf("an app that isn't there: %v", err)
	}
	dir := filepath.Join(home(), "Documents")
	_ = os.MkdirAll(dir, 0o755)
	p := filepath.Join(dir, "Wingman wörks 'here' $x.txt")
	if err := os.WriteFile(p, []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := sys.OpenFile(p); err != nil || !there(true) {
		t.Fatalf("open a file: %v", err)
	}
	_, _ = sys.Quit(app)
	there(false)
	if err := sys.Bin(p); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(p); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("it is still there: %v", err)
	}
	for _, s := range []string{"hello", "ünï — “quotes” $x `y` 'z'\nsecond line", `"; echo no`} {
		if err := sys.Copy(s); err != nil {
			t.Fatal(err)
		}
		if got, err := sys.Pasted(); err != nil || strings.ReplaceAll(got, "\r\n", "\n") != s {
			t.Fatalf("clipboard: %q %v, not %q", got, err, s)
		}
	}
	if l, err := sys.Look(); err != nil {
		t.Logf("NOT PROVEN screen: %v", err)
	} else {
		for _, b := range l {
			if !bytes.HasPrefix(b, []byte{0xff, 0xd8}) || len(b) < 5000 {
				t.Fatalf("that is no picture: %d bytes", len(b))
			}
			if at := os.Getenv("WINGMAN_REAL_SHOT"); at != "" {
				_ = os.WriteFile(at, b, 0o644)
			}
		}
		t.Logf("%d screens", len(l))
	}
	if v, m, err := sys.Volume(); err != nil {
		t.Logf("NOT PROVEN sound: %v", err)
	} else {
		if err := sys.SetVolume(30, false); err != nil {
			t.Fatal(err)
		}
		if now, mute, err := sys.Volume(); err != nil || now < 27 || now > 33 || mute {
			t.Fatalf("volume: %d %v %v", now, mute, err)
		}
		if err := sys.SetVolume(30, true); err != nil {
			t.Fatal(err)
		}
		if _, mute, _ := sys.Volume(); !mute {
			t.Fatal("it isn't mute")
		}
		_ = sys.SetVolume(v, m)
	}
	if err := sys.Notify("Wingman", "It's “$x” \"done\""); err != nil {
		t.Logf("NOT PROVEN notification: %v", err)
	}
	if err := sys.Media("playpause"); err != nil {
		t.Logf("NOT PROVEN media key: %v", err)
	}
}
