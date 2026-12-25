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
	"sync/atomic"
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
	for _, n := range []string{"setup.exe", "run.command", "report.pyz", "report.msc", "x.appref-ms", "x.msixbundle", "x.wsb", "x.xlsb", "x.dotm", "x.alfredworkflow", "a.out", "python3.11", "tool", "page.html", "x.svg", "x.webloc", "x.unknown"} {
		put(t, h, "Downloads/"+n, "x")
		if _, bad := ask(t, "open", args{"path": "~/Downloads/" + n}); !strings.Contains(bad, "opened by you") {
			t.Errorf("open %q: %q", n, bad)
		}
	}
	for _, n := range []string{"Tool.app", "Deploy.workflow", "Pane.prefPane"} {
		_ = os.MkdirAll(filepath.Join(h, "Downloads", n), 0o755)
		if _, bad := ask(t, "open", args{"path": "~/Downloads/" + n}); bad == "" {
			t.Errorf("open %q was allowed", n)
		}
	}
	// What opens doors, under all its names. And what only sounds like it.
	for _, n := range []string{"github-recovery-codes.txt", "Backup-codes-me.txt", "discord_backup_codes.txt", "seed-phrase.txt", "recovery-key.txt", "mnemonic.txt", "client_secret_12.json", "new_user_credentials.csv", "AuthKey_AB12.p8", "accessKeys.csv", "private key.txt", "my api key.txt", "github_token.txt", "release.keystore", "lastpass_export.csv", "bitwarden_export_2026.json", "logins.csv", "secrets.yaml", "Pässwörter.kdbx", "cookies.sqlite", "real.key", "my_passwords.xlsx", "Wallet backup.txt"} {
		put(t, h, "Documents/"+n, "-----BEGIN")
		if _, bad := ask(t, "read", args{"path": "~/Documents/" + n}); !strings.Contains(bad, "private") {
			t.Errorf("read %q: %q", n, bad)
		}
	}
	put(t, h, "Documents/innocent.txt", "notes\n-----BEGIN RSA PRIVATE KEY-----\nMII")
	for _, what := range []string{"read", "send"} {
		if _, bad := ask(t, what, args{"path": "~/Documents/innocent.txt", "to": strings.Repeat("a", 24)}); !strings.Contains(bad, "private") {
			t.Errorf("%s: a key by what is in it: %q", what, bad)
		}
	}
	for _, n := range []string{"Cookies for the bake sale.docx", "Secret Santa list.xlsx", "Token economy.pdf", "Talk.key", "Seed catalog 2026.pdf", "Keyboard manual.pdf", "Login page design.png", "Invoice 3:14.pdf"} {
		if runtime.GOOS == "windows" && strings.Contains(n, ":") {
			continue
		}
		put(t, h, "Pictures/"+n, "PK")
		if _, bad := ask(t, "open", args{"path": "~/Pictures/" + n}); bad != "" {
			t.Errorf("open %q: %q", n, bad)
		}
	}
	f.took()
	for _, p := range []string{"~", "~/Documents", "~/Desktop", "~/Desktop/Cards", "~/Library/Mobile Documents/com~apple~CloudDocs"} {
		if _, bad := ask(t, "bin", args{"path": p}); bad == "" {
			t.Errorf("bin %q was allowed", p)
		}
	}
	for _, u := range []string{"file:///etc/passwd", "javascript:alert(1)", "ms-settings:privacy", "x-apple.systempreferences:x", "shell:startup", "search-ms:query=x", "https://a b", "https://x\n", "ssh://x", "vbscript:x", "ms-msdt:/id", "https://x\" & calc", "steam://rungameid/440", "raycast://script-commands/deploy", "obsidian://new?file=x&overwrite=true", "cursor://x/mcp/install?a", "vscode://x", "slack://x"} {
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
	for _, what := range []string{"run", "exec", "shell", "delete", "write"} {
		if _, bad := ask(t, what, args{"path": "~/Documents/plan.txt", "text": "x"}); !strings.Contains(bad, "doesn't know") {
			t.Errorf("%s: %q", what, bad)
		}
	}
}

func put(t *testing.T, h, p, s string) {
	t.Helper()
	at := filepath.Join(h, filepath.FromSlash(p))
	_ = os.MkdirAll(filepath.Dir(at), 0o755)
	if err := os.WriteFile(at, []byte(s), 0o755); err != nil {
		t.Fatal(err)
	}
}

func names(m map[string]any) string {
	var out []string
	for _, x := range m["files"].([]any) {
		out = append(out, x.(map[string]any)["path"].(string))
	}
	return filepath.ToSlash(strings.Join(out, ", "))
}

func TestFilesAreMovedNamedAndPutBack(t *testing.T) {
	_, h := setup(t)
	at := func(p string) string { return filepath.Join(h, filepath.FromSlash(p)) }
	there := func(p, want string) {
		t.Helper()
		if b, err := os.ReadFile(at(p)); err != nil || string(b) != want {
			t.Errorf("%s: %q %v", p, b, err)
		}
	}
	go1 := func(l ...string) (map[string]any, string) {
		m := []args{}
		for i := 0; i < len(l); i += 2 {
			m = append(m, args{"from": l[i], "to": l[i+1]})
		}
		return ask(t, "move", args{"moves": m})
	}
	// Into a folder that isn't there yet, and a new name that keeps its ending.
	r, bad := go1("~/Documents/Invoice March.pdf", "~/Documents/Invoices/2026/", "~/Documents/plan.txt", "~/Documents/Shopping list")
	if bad != "" || len(r["moved"].([]any)) != 2 || len(r["left"].([]any)) != 0 {
		t.Fatal(r, bad)
	}
	there("Documents/Invoices/2026/Invoice March.pdf", "%PDF")
	there("Documents/Shopping list.txt", "buy cards")
	if m := r["made"].([]any); len(m) != 2 || filepath.ToSlash(m[0].(string)) != "~/Documents/Invoices" {
		t.Error(m)
	}
	// Nothing is written over: the second one of a name gets a number. Another ending doesn't make it something else.
	_ = os.WriteFile(at("Downloads/Invoice March.pdf"), []byte("%PDF new"), 0o644)
	if r, bad = go1("~/Downloads/Invoice March.pdf", "~/Documents/Invoices/2026", "~/Documents/Shopping list.txt", "~/Desktop/run.command"); bad != "" || len(r["moved"].([]any)) != 2 {
		t.Fatal(r, bad)
	}
	there("Documents/Invoices/2026/Invoice March.pdf", "%PDF")
	there("Documents/Invoices/2026/Invoice March 2.pdf", "%PDF new")
	there("Desktop/run.command.txt", "buy cards")
	// Private things don't move, nothing moves to where programs live, and the folders everybody has stay.
	link := at("Documents/way out")
	_ = os.Symlink(at(".ssh"), link)
	outside := t.TempDir()
	for _, m := range [][2]string{{"~/Documents/passwords.txt", "~/Desktop/"}, {"~/.ssh/id_ed25519", "~/Desktop/"}, {"~/Desktop/run.command.txt", "~/.ssh/"}, {"~/Desktop/run.command.txt", "~/Library/LaunchAgents/"}, {"~/Desktop/run.command.txt", "~/AppData/Roaming/x/"}, {"~/Desktop/run.command.txt", outside + "/"}, {"~/Desktop/run.command.txt", "~/Desktop/.hidden"}, {"~/Desktop/run.command.txt", "~/Desktop/../../x"},
		{"~/Documents", "~/Desktop/"}, {"~", "~/Desktop/"}, {"~/Documents/way out", "~/Desktop/"}, {"~/Documents/way out/id_ed25519", "~/Desktop/"}, {"~/Desktop/run.command.txt", "~/Documents/way out/"}, {"~/Documents/Invoices", "~/Documents/Invoices/2026/"}, {"~/nothing.txt", "~/Desktop/"}, {"~/Desktop/run.command.txt", "~/Desktop/"}} {
		if r, bad := go1(m[0], m[1]); bad == "" && len(r["moved"].([]any)) != 0 {
			t.Errorf("%v moved: %v", m, r)
		}
	}
	there("Desktop/run.command.txt", "buy cards")
	there(".ssh/id_ed25519", "KEY")
	if e, _ := os.ReadDir(outside); len(e) != 0 {
		t.Error("something is outside")
	}
	// And back: the folders that were made for it go when they are empty, never one with something in it.
	if r, bad = ask(t, "move", args{"moves": []args{{"from": "~/Documents/Invoices/2026/Invoice March.pdf", "to": "~/Documents/Invoice March.pdf"}}, "clear": []string{"~/Documents/Invoices", "~/Documents/Invoices/2026", "~/Documents/Taxes", "~/Documents"}}); bad != "" {
		t.Fatal(bad)
	}
	there("Documents/Invoice March.pdf", "%PDF")
	there("Documents/Invoices/2026/Invoice March 2.pdf", "%PDF new")
	there("Documents/Taxes/invoice march old.pdf", "%PDF 1")
	if _, bad = go1("~/Documents/Invoices/2026/Invoice March 2.pdf", "~/Downloads/"); bad != "" {
		t.Fatal(bad)
	}
	_, _ = ask(t, "move", args{"clear": []string{"~/Documents/Invoices", "~/Documents/Invoices/2026"}})
	if _, err := os.Stat(at("Documents/Invoices")); err == nil {
		t.Error("the empty folders are still there")
	}
	// A name that is there already stays as it is, also on the way back.
	odd := "Who is this, “really” 12:25..pdf"
	if runtime.GOOS == "windows" {
		odd = "Who is this, “really” 12 25..pdf"
	}
	_ = os.WriteFile(at("Downloads/"+odd), []byte("odd"), 0o644)
	if r, bad = go1("~/Downloads/"+odd, "~/Desktop/Odd/"); bad != "" || len(r["moved"].([]any)) != 1 {
		t.Fatal(r, bad)
	}
	there("Desktop/Odd/"+odd, "odd")
	if r, bad = go1("~/Desktop/Odd/"+odd, "~/Downloads/Plain"); bad != "" {
		t.Fatal(bad)
	}
	if r, bad = ask(t, "move", args{"moves": []args{{"from": "~/Downloads/Plain.pdf", "to": "~/Downloads/" + odd}}, "clear": []string{"~/Desktop/Odd", "~/Desktop/Cards"}}); bad != "" || len(r["cleared"].([]any)) != 1 {
		t.Fatal(r, bad)
	}
	there("Downloads/"+odd, "odd")
	if r, bad := ask(t, "folder", args{"path": "~/Desktop/Receipts 2026"}); bad != "" || filepath.ToSlash(r["path"].(string)) != "~/Desktop/Receipts 2026" {
		t.Error(r, bad)
	}
	for _, p := range []string{"~/.config/x", "~/Library/x", outside + "/x", "~/Desktop/my passwords", ""} {
		if _, bad := ask(t, "folder", args{"path": p}); bad == "" {
			t.Errorf("folder %q", p)
		}
	}
}

func TestFilesAreFoundReadAndOpened(t *testing.T) {
	f, h := setup(t)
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
	// However an é is written, by them or by the disk.
	put(t, h, "Documents/Re\u0301sume\u0301 2026.pdf", "%PDF")
	for _, w := range []string{"résumé", "resume", "re\u0301sume\u0301"} {
		if m, _ := ask(t, "find", args{"words": w}); !strings.Contains(names(m), "2026.pdf") {
			t.Errorf("%q: %v", w, m)
		}
	}
	if runtime.GOOS != "windows" && os.Getuid() != 0 {
		_ = os.Chmod(filepath.Join(h, "Desktop"), 0)
		if m, _ := ask(t, "find", args{"words": "charizard"}); len(m["denied"].([]any)) != 1 {
			t.Errorf("it doesn't say where it couldn't look: %v", m)
		}
		_ = os.Chmod(filepath.Join(h, "Desktop"), 0o755)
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

// A stand-in for the screen: what is typed and clicked, and where the mouse is.
type desk struct {
	stand
	app  string
	x, y int
}

func (d *desk) MayControl(bool) error { return nil }
func (d *desk) Front() string         { return d.app }
func (d *desk) Scene() (Scene, error) {
	return Scene{App: d.app, Title: "secret title", Display: 1, W: 1000, H: 800, Things: []Thing{{Kind: "Button", Text: "Send", X: 10, Y: 10, W: 80, H: 30}}}, nil
}
func (d *desk) Shot(n int) ([]byte, error) { return []byte{0xff, 0xd8, byte(n)}, nil }
func (d *desk) Click(x, y int, b string, n int) error {
	d.x, d.y = x, y
	d.add(strings.Join([]string{"click", b, itoa(x), itoa(y), itoa(n)}, " "))
	return nil
}
func (d *desk) Cursor() (int, int)                       { return d.x, d.y }
func (d *desk) Origin(n int) (int, int, int, int, error) { return n * 2000, -100, 1000, 800, nil }
func (d *desk) Type(s string) error                      { d.add("type " + s); return nil }
func (d *desk) Key(n string, w []string) error {
	d.add("key " + strings.Join(append(w, n), "+"))
	return nil
}
func (d *desk) Scroll(x, y, r, n int) error { d.x, d.y = x, y; d.add("scroll " + itoa(n)); return nil }
func itoa(n int) string                     { b, _ := json.Marshal(n); return string(b) }

func TestHandsStopWhereTheyMust(t *testing.T) {
	f, _ := setup(t)
	d := &desk{stand: stand{f}, app: "Mail"}
	sys = d
	hand.at, hand.app = time.Time{}, ""
	if _, bad := ask(t, "type", args{"text": "meant for another computer", "enter": true}); !strings.Contains(bad, "haven't looked") || f.took() != "" {
		t.Error("typed blindly: " + bad)
	}
	m, bad := ask(t, "scene", nil)
	if bad != "" || m["app"] != "Mail" || len(m["things"].([]any)) != 1 {
		t.Fatal(m, bad)
	}
	if _, bad := ask(t, "click", args{"points": [][2]int{{50, 25}}}); bad != "" || f.took() != "click  2050 -75 1" { // on the second display, where the app is
		t.Error(bad)
	}
	if _, bad := ask(t, "type", args{"text": "Hi\nthere\r\x1b[2J\x00", "enter": true}); bad != "" || f.took() != "type Hi\nthere[2J|key return" {
		t.Error(bad)
	}
	for in, ok := range map[string]bool{`{"name":"a","with":["cmd"]}`: true, `{"name":"down"}`: true, `{"name":"tab","with":["shift"]}`: true, `{"name":"space","with":["cmd"]}`: false, `{"name":"tab","with":["cmd"]}`: false, `{"name":"r","with":["win"]}`: false, `{"name":"q","with":["cmd"]}`: false, `{"name":"a"}`: false, `{"name":"f4","with":["alt"]}`: false} {
		if _, err := do(context.Background(), Config{}, "key", json.RawMessage(in)); (err == nil) != ok {
			t.Errorf("%s: %v", in, err)
		}
	}
	f.took()
	for _, a := range []any{args{"points": [][2]int{{-1, 5}}}, args{"points": [][2]int{{1000, 5}}}, args{"points": [][2]int{}}, args{"points": [][2]int{{1, 1}}, "button": "middle"}, args{"points": [][2]int{{1, 1}}, "times": 9}} {
		if _, bad := ask(t, "click", a); bad == "" {
			t.Errorf("%v", a)
		}
	}
	// They take the mouse themselves.
	d.x += 200
	if _, bad := ask(t, "type", args{"text": "no"}); !strings.Contains(bad, "yourself") {
		t.Error(bad)
	}
	// Another app came to the front since it was looked at.
	hand.at, d.app = time.Time{}, "Slack"
	for _, what := range []string{"click", "type", "key", "scroll"} {
		if _, bad := ask(t, what, args{"points": [][2]int{{5, 5}}, "text": "meant for Mail", "name": "down", "what": "down"}); !strings.Contains(bad, "came to the front") {
			t.Errorf("%s: %q", what, bad)
		}
	}
	for _, app := range []string{"Terminal", "iTerm2", "Windows PowerShell", "WindowsTerminal", "Command Prompt", "Keychain Access", "1Password", "Passwords", "Registry Editor", "Script Editor"} {
		d.app = app
		hand.at = time.Time{}
		if m, _ := ask(t, "scene", nil); m["app"] != app || m["things"] != nil || m["title"] != nil {
			t.Errorf("%v", m)
		}
		for _, what := range []string{"click", "type", "key", "scroll", "shot"} {
			if _, bad := ask(t, what, args{"points": [][2]int{{5, 5}}, "text": "rm -rf", "name": "down", "what": "down"}); !strings.Contains(bad, "one of the apps") {
				t.Errorf("%s in %s: %q", what, app, bad)
			}
		}
	}
	if s := f.took(); s != "" {
		t.Errorf("done all the same: %s", s)
	}
}

func TestClosest(t *testing.T) {
	there := []string{"Google Chrome", "Chrome Remote Desktop", "Microsoft Word", "WordPad", "Notes", "Sticky Notes", "Visual Studio Code", "Xcode", "Figma", "zoom.us", "System Settings"}
	for in, want := range map[string]string{"chrome": "Google Chrome", "Word": "Microsoft Word", "notes": "Notes", "code": "Visual Studio Code", "xcode": "Xcode", "figma app": "Figma", "zoom": "zoom.us", "settings": "System Settings", "photoshop": "", "x": "", "Apple Notes": "Notes", "Adobe Illustrator": "", "take notes on zoom": "", "tab in xcode": "", "this window in Notes": "", "my budget in Microsoft Word": "", "the Figma": "Figma"} {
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
	var inner atomic.Int32
	router := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		inner.Add(1)
		_, _ = io.WriteString(w, "the password of the network")
	}))
	defer router.Close()
	m.HandleFunc("GET /v1/computer/{to}", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.PathValue("to"), "r") {
			http.Redirect(w, r, router.URL+"/admin", http.StatusFound)
			return
		}
		_, _ = io.WriteString(w, "from there")
	})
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
	// An answer that points into the home network is not followed.
	far := strings.Repeat("r", 24)
	if a := tell(`{"id":"6","do":"save","args":{"to":"` + far + `","name":"router.txt"}}`); a["ok"] != false || inner.Load() != 0 {
		t.Error("it went elsewhere", a)
	}
	_ = ws.Close(4001, "signed out")
	if err := <-over; err != errSignedOut {
		t.Error(err)
	}
}

type keys4 struct {
	mu          sync.Mutex
	down, other bool
}

func (k *keys4) TalkKey() bool { k.mu.Lock(); defer k.mu.Unlock(); return k.down }
func (k *keys4) OtherKeys() bool {
	k.mu.Lock()
	defer k.mu.Unlock()
	o := k.other
	k.other = false
	return o
}
func (k *keys4) set(down, other bool) { k.mu.Lock(); k.down, k.other = down, other; k.mu.Unlock() }

func TestTheKeyForTalking(t *testing.T) {
	k, said := &keys4{}, make(chan string, 20)
	ctx, stop := context.WithCancel(context.Background())
	go watchKey(ctx, k, 5*time.Millisecond, func(s string) { said <- s })
	hear := func(want string) {
		t.Helper()
		select {
		case s := <-said:
			if s != want {
				t.Errorf("%q, not %q", s, want)
			}
		case <-time.After(1500 * time.Millisecond):
			if want != "" {
				t.Errorf("no %q", want)
			}
		}
	}
	still := func(d time.Duration) {
		t.Helper()
		select {
		case s := <-said:
			t.Errorf("it said %q", s)
		case <-time.After(d):
		}
	}
	// Held, and let go.
	k.set(true, true) // something pressed long before doesn't count
	hear("down")
	k.set(false, false)
	hear("up")
	// A slip, and a shortcut with it.
	k.set(true, false)
	still(150 * time.Millisecond)
	k.set(false, false)
	still(50 * time.Millisecond)
	k.set(true, false)
	time.Sleep(60 * time.Millisecond)
	k.set(true, true)
	still(600 * time.Millisecond)
	k.set(false, false)
	still(50 * time.Millisecond)
	// Another key while talking: it was a shortcut after all.
	k.set(true, false)
	hear("down")
	k.set(true, true)
	hear("cancel")
	still(500 * time.Millisecond)
	k.set(false, false)
	still(50 * time.Millisecond)
	// The line ends in the middle of a sentence.
	k.set(true, false)
	hear("down")
	stop()
	hear("cancel")
}
