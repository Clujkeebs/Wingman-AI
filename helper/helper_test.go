package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

type fake struct {
	sync.Mutex
	did []string
}

func (f *fake) add(s string) { f.Lock(); f.did = append(f.did, s); f.Unlock() }
func (f *fake) took() string {
	f.Lock()
	defer f.Unlock()
	s := strings.Join(f.did, "|")
	f.did = nil
	return s
}
func (f *fake) Name() string  { return "Test Mac" }
func (f *fake) Can() []string { return []string{"bin", "apps", "volume"} }
func (f *fake) OpenApp(n string) (string, error) {
	f.add("app " + n)
	return closest(n, []string{"Google Chrome", "Chess"}), nil
}
func (f *fake) OpenURL(u string) error        { f.add("url " + u); return nil }
func (f *fake) OpenFile(p string) error       { f.add("file " + filepath.Base(p)); return nil }
func (f *fake) Apps() ([]App, error)          { return []App{{Name: "Chess", Front: true}}, nil }
func (f *fake) Quit(n string) (string, error) { f.add("quit " + n); return n, nil }
func (f *fake) Bin(p string) error            { f.add("bin " + filepath.Base(p)); return nil }
func (f *fake) Look() ([][]byte, error)       { return [][]byte{{0xff, 0xd8}}, nil }
func (f *fake) Volume() (int, bool, error)    { return 40, false, nil }
func (f *fake) SetVolume(to int, m bool) error {
	b, _ := json.Marshal([]any{to, m})
	f.add(string(b))
	return nil
}
func (f *fake) Media(w string) error { f.add(w); return nil }

func (f *fake) Sleep() error             { return nil }
func (f *fake) Copy(t string) error      { f.add("copy " + t); return nil }
func (f *fake) Pasted() (string, error)  { return "words", nil }
func (f *fake) Notify(a, b string) error { f.add(a + ": " + b); return nil }

type stand struct{ *fake }

func (stand) Lock() error { return nil }

func setup(t *testing.T) (*fake, string) {
	h := t.TempDir()
	h, _ = filepath.EvalSymlinks(h)
	t.Setenv("HOME", h)
	t.Setenv("USERPROFILE", h)
	t.Setenv("WINGMAN_COMPUTER_DIR", filepath.Join(h, ".wingman"))
	f := &fake{}
	was := sys
	sys = stand{f}
	t.Cleanup(func() { sys = was })
	for p, s := range map[string]string{"Documents/Invoice March.pdf": "%PDF", "Documents/Taxes/invoice march old.pdf": "%PDF 1", "Documents/plan.txt": "buy cards", "Downloads/setup.exe": "MZ", "Downloads/run.command": "#!", "Desktop/Cards/Charizard.jpg": "jpg",
		".ssh/id_ed25519": "KEY", "Documents/passwords.txt": "x", "Documents/server.pem": "x", "Library/Cookies/x.txt": "x", "AppData/Local/y.txt": "x", "Projects/app/node_modules/invoice march.pdf": "x", "Documents/my wallet seed.txt": "x", "Library/Mobile Documents/com~apple~CloudDocs/Trip.pages": "x"} {
		at := filepath.Join(h, filepath.FromSlash(p))
		_ = os.MkdirAll(filepath.Dir(at), 0o755)
		if err := os.WriteFile(at, []byte(s), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	old := time.Now().Add(-90 * 24 * time.Hour)
	_ = os.Chtimes(filepath.Join(h, "Documents", "Taxes", "invoice march old.pdf"), old, old)
	return f, h
}
func ask(t *testing.T, what string, args any) (map[string]any, string) {
	t.Helper()
	b, _ := json.Marshal(args)
	v, err := do(context.Background(), Config{}, what, b)
	if err != nil {
		return nil, err.Error()
	}
	b, _ = json.Marshal(v)
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	return m, ""
}

type args = map[string]any

func TestNothingPrivateAndNothingThatRuns(t *testing.T) {
	f, h := setup(t)
	if runtime.GOOS != "windows" {
		_ = os.Symlink(filepath.Join(h, ".ssh"), filepath.Join(h, "Documents", "keys"))
		_ = os.Symlink("/etc/hosts", filepath.Join(h, "Documents", "hosts.txt"))
	}
	for _, p := range []string{"~/.ssh/id_ed25519", "~/Documents/passwords.txt", "~/Documents/server.pem", "~/Library/Cookies/x.txt", "~/AppData/Local/y.txt", "~/Documents/keys/id_ed25519", "~/Documents/hosts.txt", "~/Documents/../../../etc/hosts", "/etc/hosts", `C:\Windows\win.ini`, `\\server\share\x`, "//server/x", "~/Documents/my wallet seed.txt", "", "~/Documents/plan.txt:stream"} {
		for _, what := range []string{"read", "open", "send", "bin"} {
			if what == "open" && p == "" {
				continue
			}
			if v, bad := ask(t, what, args{"path": p, "to": strings.Repeat("a", 24)}); bad == "" {
				t.Errorf("%s %q was allowed: %v", what, p, v)
			}
		}
	}
	for _, p := range []string{"~/Downloads/setup.exe", "~/Downloads/run.command"} {
		if _, bad := ask(t, "open", args{"path": p}); !strings.Contains(bad, "program") {
			t.Errorf("open %q: %q", p, bad)
		}
	}
	for _, p := range []string{"~", "~/Documents", "~/Desktop"} {
		if _, bad := ask(t, "bin", args{"path": p}); bad == "" {
			t.Errorf("bin %q was allowed", p)
		}
	}
	for _, u := range []string{"file:///etc/passwd", "javascript:alert(1)", "ms-settings:privacy", "x-apple.systempreferences:x", "shell:startup", "search-ms:query=x", "https://a b", "https://x\n", "ssh://x", "vbscript:x", "ms-msdt:/id", "https://x\" & calc"} {
		if _, bad := ask(t, "open", args{"url": u}); bad == "" {
			t.Errorf("open %q was allowed", u)
		}
	}
	for _, a := range []string{"-a Terminal", "../../x", "a\"b", "$(x)", "a;b", "", "/bin/sh"} {
		if _, bad := ask(t, "open", args{"app": a}); bad == "" {
			t.Errorf("app %q was allowed", a)
		}
	}
	if s := f.took(); s != "" {
		t.Errorf("something was done all the same: %s", s)
	}
	for _, what := range []string{"run", "exec", "shell", "delete", "write", "type", "click"} {
		if _, bad := ask(t, what, args{"path": "~/Documents/plan.txt", "text": "x"}); !strings.Contains(bad, "doesn't know") {
			t.Errorf("%s: %q", what, bad)
		}
	}
}

func names(m map[string]any) string {
	var out []string
	for _, x := range m["files"].([]any) {
		out = append(out, x.(map[string]any)["path"].(string))
	}
	return filepath.ToSlash(strings.Join(out, ", "))
}

func TestFilesAreFoundReadAndOpened(t *testing.T) {
	f, _ := setup(t)
	if m, bad := ask(t, "find", args{"words": "invoice march"}); bad != "" || names(m) != "~/Documents/Invoice March.pdf, ~/Documents/Taxes/invoice march old.pdf" {
		t.Errorf("%v %s", m, bad)
	}
	if m, _ := ask(t, "find", args{"words": "invoice", "days": 7}); names(m) != "~/Documents/Invoice March.pdf" {
		t.Errorf("%v", m)
	}
	if m, _ := ask(t, "find", args{"kind": "picture"}); names(m) != "~/Desktop/Cards/Charizard.jpg" {
		t.Errorf("%v", m)
	}
	if m, _ := ask(t, "find", args{"words": "cards", "kind": "folder"}); names(m) != "~/Desktop/Cards" {
		t.Errorf("%v", m)
	}
	if m, _ := ask(t, "find", args{"words": "trip"}); names(m) != "~/Library/Mobile Documents/com~apple~CloudDocs/Trip.pages" {
		t.Errorf("%v", m)
	}
	for _, w := range []string{"password", "id_ed25519", "server pem", "cookies", "wallet"} {
		if m, _ := ask(t, "find", args{"words": w}); names(m) != "" {
			t.Errorf("%s: %v", w, m)
		}
	}
	if m, _ := ask(t, "list", args{"folder": "~/Documents"}); strings.Contains(names(m), "passwords") || !strings.Contains(names(m), "plan.txt") {
		t.Errorf("%v", m)
	}
	if m, _ := ask(t, "read", args{"path": "~/Documents/plan.txt"}); m["text"] != "buy cards" {
		t.Errorf("%v", m)
	}
	if _, bad := ask(t, "open", args{"path": "~/Documents/Invoice March.pdf"}); bad != "" || f.took() != "file Invoice March.pdf" {
		t.Error(bad)
	}
	if m, _ := ask(t, "open", args{"app": "chrome"}); m["opened"] != "Google Chrome" {
		t.Errorf("%v", m)
	}
	f.took()
	for in, want := range map[string]string{`{"set":true,"by":10}`: "[50,false]", `{"set":true,"by":-90}`: "[0,false]", `{"set":true,"volume":30}`: "[30,false]", `{"set":true,"what":"mute","mute":true}`: "[40,true]", `{"set":true,"what":"mute","mute":false}`: "[40,false]"} {
		_, err := do(context.Background(), Config{}, "volume", json.RawMessage(in))
		if got := f.took(); err != nil || got != want {
			t.Errorf("%s: %s %v", in, got, err)
		}
	}
}

func TestClosest(t *testing.T) {
	there := []string{"Google Chrome", "Chrome Remote Desktop", "Microsoft Word", "WordPad", "Notes", "Sticky Notes", "Visual Studio Code", "Xcode", "Figma", "zoom.us", "System Settings"}
	for in, want := range map[string]string{"chrome": "Google Chrome", "Word": "Microsoft Word", "notes": "Notes", "code": "Visual Studio Code", "xcode": "Xcode", "figma app": "Figma", "zoom": "zoom.us", "settings": "System Settings", "photoshop": "", "x": ""} {
		if got := closest(in, there); got != want {
			t.Errorf("%s: %q, not %q", in, got, want)
		}
	}
}

// The whole way: a line that is pasted, the key, the connection, a file out, a file in, and the end.
func TestTheWholeWay(t *testing.T) {
	f, h := setup(t)
	key, up, asks := "k-"+strings.Repeat("x", 41), make(chan string, 1), make(chan *websocket.Conn, 1)
	m := http.NewServeMux()
	m.HandleFunc("POST /door/helper", func(w http.ResponseWriter, r *http.Request) {
		var b struct{ Ticket, Name, Os string }
		_ = json.NewDecoder(r.Body).Decode(&b)
		if b.Ticket != "ticket" || b.Name != "Test Mac" {
			w.WriteHeader(410)
			_, _ = io.WriteString(w, `{"error":"This line was used already"}`)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]string{"key": key})
	})
	in := func(r *http.Request) bool { return r.Header.Get("Authorization") == "Door "+key }
	m.HandleFunc("GET /v1/computer", func(w http.ResponseWriter, r *http.Request) {
		if !in(r) {
			w.WriteHeader(401)
			return
		}
		c, err := websocket.Accept(w, r, nil)
		if err == nil {
			asks <- c
			<-r.Context().Done()
		}
	})
	m.HandleFunc("POST /v1/computer/{to}", func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		up <- r.Header.Get("X-Name") + "=" + string(b)
		_, _ = io.WriteString(w, `{}`)
	})
	m.HandleFunc("GET /v1/computer/{to}", func(w http.ResponseWriter, r *http.Request) { _, _ = io.WriteString(w, "from there") })
	srv := httptest.NewServer(m)
	defer srv.Close()

	if err := join("http://wingman.example", "ticket"); err == nil {
		t.Error("without https")
	}
	if err := join(srv.URL, "used"); err == nil || err.Error() != "This line was used already" {
		t.Error(err)
	}
	if err := join(srv.URL, "ticket"); err != nil {
		t.Fatal(err)
	}
	if i, err := os.Stat(configPath()); err != nil || runtime.GOOS != "windows" && i.Mode().Perm() != 0o600 {
		t.Error("the key can be read by others")
	}
	c, err := load()
	if err != nil {
		t.Fatal(err)
	}
	ctx, stop := context.WithTimeout(context.Background(), 20*time.Second)
	defer stop()
	over := make(chan error, 1)
	go func() { over <- connect(ctx, c) }()
	ws := <-asks
	next := func() map[string]any {
		_, b, err := ws.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		return m
	}
	if hi := next()["hello"].(map[string]any); hi["name"] != "Test Mac" || hi["os"] != runtime.GOOS {
		t.Error(hi)
	}
	tell := func(s string) map[string]any { _ = ws.Write(ctx, websocket.MessageText, []byte(s)); return next() }
	to := strings.Repeat("t", 24)
	if a := tell(`{"id":"1","do":"send","args":{"path":"~/Documents/Invoice March.pdf","to":"` + to + `"}}`); a["ok"] != true || <-up != "Invoice%20March.pdf=%PDF" {
		t.Error(a)
	}
	if a := tell(`{"id":"2","do":"send","args":{"path":"~/Documents/plan.txt","to":"../../elsewhere"}}`); a["ok"] != false {
		t.Error(a)
	}
	if a := tell(`{"id":"3","do":"save","args":{"to":"` + to + `","name":"../../evil/plan.txt","open":true}}`); a["ok"] != true || filepath.ToSlash(a["value"].(map[string]any)["path"].(string)) != "~/Downloads/plan.txt" || f.took() != "file plan.txt" {
		t.Error(a)
	}
	if a := tell(`{"id":"4","do":"save","args":{"to":"` + to + `","name":"plan.txt"}}`); filepath.ToSlash(a["value"].(map[string]any)["path"].(string)) != "~/Downloads/plan 2.txt" {
		t.Error(a)
	}
	if b, _ := os.ReadFile(filepath.Join(h, "Downloads", "plan.txt")); string(b) != "from there" {
		t.Error(string(b))
	}
	if a := tell(`{"id":"5","do":"apps"}`); a["value"].(map[string]any)["apps"].([]any)[0].(map[string]any)["name"] != "Chess" {
		t.Error(a)
	}
	_ = ws.Close(4001, "signed out")
	if err := <-over; err != errSignedOut {
		t.Error(err)
	}
}
