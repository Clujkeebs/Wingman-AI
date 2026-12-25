package main

import (
	"bytes"
	"context"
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
	if runtime.GOOS == "darwin" { // nothing that is said becomes a line of the script
		mark := filepath.Join(home(), "wingman-owned")
		for _, x := range [][2]string{{"-e", `property x : do shell script "touch ` + mark + `"`}, {"-l", "JavaScript"}, {"--", "-e"}} {
			_ = sys.Notify(x[0], x[1])
			_, _ = script(5*time.Second, `function run(a){ return a.length }`, x[0], x[1])
		}
		if _, err := os.Stat(mark); err == nil {
			t.Fatal("a title was run")
		}
		if s, err := script(5*time.Second, `function run(a){ return a.slice(1).join("|") }`, "-e", "x"); err != nil || s != "-e|x" {
			t.Fatalf("what was said arrives changed: %q %v", s, err)
		}
	}
	if err := sys.Notify("Wingman", "It's “$x” \"done\""); err != nil {
		t.Logf("NOT PROVEN notification: %v", err)
	}
	if err := sys.Media("playpause"); err != nil {
		t.Logf("NOT PROVEN media key: %v", err)
	}
}

// Reading the screen, the mouse and the keys, in a real app.
func TestHandsForReal(t *testing.T) {
	app := map[string]string{"darwin": "TextEdit", "windows": "Notepad"}[runtime.GOOS]
	if os.Getenv("WINGMAN_REAL") == "" || app == "" {
		t.Skip("only where it may")
	}
	s, err := screen()
	if err != nil {
		t.Fatal(err)
	}
	if err := s.MayControl(false); err != nil {
		if os.Getenv("WINGMAN_REAL_HANDS") != "" {
			t.Fatal(err)
		}
		t.Skipf("NOT PROVEN hands: %v", err)
	}
	p := filepath.Join(home(), "Documents", "Wingman hands.txt")
	_ = os.MkdirAll(filepath.Dir(p), 0o755)
	if err := os.WriteFile(p, []byte("first line"), 0o644); err != nil {
		t.Fatal(err)
	}
	defer os.Remove(p)
	if err := sys.OpenFile(p); err != nil {
		t.Fatal(err)
	}
	see := func() Scene {
		v, err := scene()
		if err != nil {
			t.Fatal(err)
		}
		return v.(Scene)
	}
	var v Scene
	var field *Thing
	for range 30 {
		time.Sleep(700 * time.Millisecond)
		v = see()
		for i := range v.Things {
			if x := &v.Things[i]; strings.EqualFold(v.App, app) && (x.Kind == "TextView" || x.Kind == "TextField") && strings.Contains(x.Value+x.Text, "first line") {
				field = x
			}
		}
		if field != nil {
			break
		}
	}
	if field == nil {
		t.Fatalf("the text isn't seen: %+v", v)
	}
	t.Logf("%s, %q, %dx%d on display %d, %d things, for example %+v", v.App, v.Title, v.W, v.H, v.Display, len(v.Things), v.Things[:min(6, len(v.Things))])
	if b, err := s.Shot(v.Display); err != nil || len(b) < 4000 {
		t.Logf("NOT PROVEN picture: %v", err)
	}
	if err := click([][2]int{{field.X + field.W/2, field.Y + field.H/2}}, "", 1); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	if x, y := s.Cursor(); abs(x-(field.X+field.W/2)) > 3 && v.Display == 0 || abs(y-(field.Y+field.H/2)) > 3 && v.Display == 0 {
		t.Fatalf("the mouse is at %d %d, not in the text at %+v", x, y, field)
	}
	words := "Hällo — it's “me” 🙂 $x `y`"
	if err := keys(words+"\nsecond", false); err != nil {
		t.Fatal(err)
	}
	time.Sleep(500 * time.Millisecond)
	for _, k := range []string{"a", "c"} {
		if err := key(k, []string{"cmd"}); err != nil {
			t.Fatal(err)
		}
		time.Sleep(400 * time.Millisecond)
	}
	got, err := sys.Pasted()
	for i := 1; i < 40 && err == nil && !strings.Contains(got, words); i++ { // a busy machine marks and copies late
		if time.Sleep(300 * time.Millisecond); i%8 == 0 {
			a := key("a", []string{"cmd"})
			time.Sleep(500 * time.Millisecond)
			t.Log("copied once more", a, key("c", []string{"cmd"}))
		}
		got, err = sys.Pasted()
	}
	if err != nil || !strings.Contains(got, words) {
		for _, x := range see().Things {
			if x.Kind == "TextView" || x.Kind == "TextField" {
				t.Logf("what stands there: %+v", x)
			}
		}
		t.Log(diagnose())
	}
	if err != nil || !strings.Contains(got, words) || !strings.Contains(strings.ToLower(got), "second") || !strings.Contains(got, "first line") {
		t.Fatalf("typed: %q %v", got, err)
	}
	// A menu opens, is read, and closes again.
	menu := func(want string) *Thing {
		for range 12 {
			v = see()
			for i := range v.Things {
				if x := &v.Things[i]; strings.HasPrefix(x.Text, want) && (x.Kind == "MenuItem" || x.Kind == "Button" || x.Kind == "MenuButton") {
					return x
				}
			}
			time.Sleep(300 * time.Millisecond)
		}
		return nil
	}
	if f := menu("File"); f == nil {
		t.Fatalf("no File menu: %+v", v.Things)
	} else if err := click([][2]int{{f.X + f.W/2, f.Y + f.H/2}}, "", 1); err != nil {
		t.Fatal(err)
	}
	if x := menu("Save"); x == nil {
		t.Fatalf("the open menu isn't seen: %+v", v.Things)
	} else {
		t.Logf("in the menu: %+v", *x)
	}
	if err := key("escape", nil); err != nil {
		t.Fatal(err)
	}
	if err := scroll("down", 0, 0); err != nil {
		t.Fatal(err)
	}
	if s.Front() == "" {
		t.Fatal("it can't be told which program is in front")
	}
	// The person takes the mouse: nothing more is done.
	_ = s.Click(hand.x+40, hand.y+40, "", 1)
	if err := keys("no", false); err != errTaken && err != errFront { // their click can bring another app to the front
		t.Fatalf("their mouse: %v", err)
	}
	for _, x := range [][2]int{{-5, 10}, {99999, 10}} {
		if err := click([][2]int{x}, "", 1); err == nil {
			t.Fatal("a place outside")
		}
	}
	for _, k := range [][]string{{"space", "cmd"}, {"tab", "cmd"}, {"r", "win"}, {"f4", "alt"}, {"q", "cmd"}, {"a"}} {
		if err := key(k[0], k[1:]); err != errArgs {
			t.Fatalf("%v: %v", k, err)
		}
	}
	// Where commands are typed, nothing is seen and nothing is typed.
	_ = os.Remove(p)
	if runtime.GOOS == "darwin" {
		if _, err := sys.OpenApp("Terminal"); err != nil {
			t.Fatal(err)
		}
	} else if err := start("cmd.exe", ""); err != nil {
		t.Fatal(err)
	}
	for range 20 {
		time.Sleep(500 * time.Millisecond)
		if v = see(); closed.MatchString(v.App) {
			break
		}
	}
	if !closed.MatchString(v.App) || len(v.Things) != 0 || v.Title != "" {
		t.Fatalf("a place for commands: %+v", v)
	}
	if err := keys("echo no", true); err == nil || !strings.Contains(err.Error(), "don't type") {
		t.Fatalf("typed a command: %v", err)
	}
	if _, err := shot(); err == nil {
		t.Fatal("looked into it")
	}
	if runtime.GOOS == "darwin" { // on a PC the build machine itself runs in such a window
		_, _ = sys.Quit(v.App)
	}
}

func abs(n int) int { return max(n, -n) }

// The key for talking, pressed as a keyboard does it.
func TestTalkKeyForReal(t *testing.T) {
	if os.Getenv("WINGMAN_REAL") == "" {
		t.Skip("only where it may")
	}
	k, ok := sys.(keyed)
	if !ok {
		t.Skip("not here")
	}
	said := make(chan string, 9)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go watchKey(ctx, k, 25*time.Millisecond, func(s string) { said <- s })
	next := func(d time.Duration) string {
		select {
		case s := <-said:
			return s
		case <-time.After(d):
			return ""
		}
	}
	holdKey(false, true)
	if s := next(6 * time.Second); s != "down" {
		t.Fatalf("held: %q; %s", s, keysNow())
	}
	holdKey(false, false)
	if s := next(6 * time.Second); s != "up" {
		t.Fatalf("let go: %q; %s", s, keysNow())
	}
	holdKey(false, true)
	time.Sleep(100 * time.Millisecond)
	holdKey(true, true)
	holdKey(true, false)
	if s := next(900 * time.Millisecond); s != "" {
		t.Errorf("a shortcut: %q", s)
	}
	holdKey(false, false)
}
