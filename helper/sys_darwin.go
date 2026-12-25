package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
)

type mac struct{}

var sys System = mac{}

func hide(*exec.Cmd) {}
func attach()        {}

// script runs a few fixed lines in JavaScript for Automation. What was said goes in as arguments, behind a fixed word: the program that runs it
// reads everything that begins with "-" right after its lines as an option, and an option can be another line.
func script(limit time.Duration, code string, args ...string) (string, error) {
	return tool(limit, "", "/usr/bin/osascript", append([]string{"-l", "JavaScript", "-e", code, "wingman"}, args...)...)
}

func (mac) Name() string {
	if n, err := tool(3*time.Second, "", "/usr/sbin/scutil", "--get", "ComputerName"); err == nil && n != "" {
		return line(n, 60)
	}
	return "Mac"
}
func (mac) Can() []string {
	return []string{"bin", "apps", "quit", "look", "volume", "media", "lock", "sleep", "copy", "pasted", "note", "scene", "shot", "click", "type", "key", "scroll"}
}

func installed() map[string]string {
	at := map[string]string{}
	for _, dir := range []string{"/System/Library/CoreServices/Applications", "/System/Applications/Utilities", "/Applications/Utilities", "/System/Applications", "/Applications", filepath.Join(home(), "Applications")} {
		l, _ := os.ReadDir(dir)
		for _, d := range l {
			p := filepath.Join(dir, d.Name())
			if strings.HasSuffix(d.Name(), ".app") {
				at[strings.TrimSuffix(d.Name(), ".app")] = p
			} else if d.IsDir() && dir == "/Applications" { // Adobe and others keep theirs one folder deeper
				in, _ := os.ReadDir(p)
				for _, e := range in {
					if strings.HasSuffix(e.Name(), ".app") {
						at[strings.TrimSuffix(e.Name(), ".app")] = filepath.Join(p, e.Name())
					}
				}
			}
		}
	}
	at["Finder"] = "/System/Library/CoreServices/Finder.app"
	return at
}

func (mac) OpenApp(name string) (string, error) {
	there := installed()
	names := make([]string, 0, len(there))
	for n := range there {
		names = append(names, n)
	}
	n := closest(name, names)
	if n == "" {
		return "", errors.New("there is no app called " + name + " on this Mac")
	}
	_, err := tool(15*time.Second, "", "/usr/bin/open", "-a", there[n])
	return n, err
}
func (mac) OpenURL(u string) error {
	_, err := tool(15*time.Second, "", "/usr/bin/open", u)
	return err
}
func (mac) OpenFile(p string) error {
	_, err := tool(15*time.Second, "", "/usr/bin/open", p)
	return err
}

const running = `ObjC.import("AppKit"); function run(a){ const r=$.NSWorkspace.sharedWorkspace.runningApplications, o=[]; for(let i=0;i<r.count;i++){ const x=r.objectAtIndex(i); if(Number(x.activationPolicy)!==0) continue; o.push({name:ObjC.unwrap(x.localizedName)||"", front:!!x.active, pid:Number(x.processIdentifier)}) } `

func (mac) Apps() ([]App, error) {
	s, err := script(10*time.Second, running+`return JSON.stringify(o) }`)
	if err != nil {
		return nil, err
	}
	var l []App
	err = json.Unmarshal([]byte(s), &l)
	return l, err
}
func (m mac) Quit(name string) (string, error) {
	l, err := m.Apps()
	if err != nil {
		return "", err
	}
	var names []string
	for _, a := range l {
		names = append(names, a.Name)
	}
	n := closest(name, names)
	if n == "" {
		return "", errors.New(name + " isn't open")
	}
	// The app is asked, as with Command-Q. What isn't saved makes it ask back.
	_, err = script(10*time.Second, running+`const k=o.find(x=>x.name===a[1]); if(k) $.NSRunningApplication.runningApplicationWithProcessIdentifier(k.pid).terminate; }`, n)
	return n, err
}
func (mac) Bin(p string) error {
	s, err := script(20*time.Second, `ObjC.import("Foundation"); function run(a){ return $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(a[1]), $(), $()) ? "yes" : "no" }`, p)
	if err == nil && s != "yes" {
		err = errors.New("it couldn't be moved to the Trash")
	}
	return err
}
func mayLook() error {
	s, _ := script(10*time.Second, `ObjC.import("CoreGraphics"); function run(){ if($.CGPreflightScreenCaptureAccess()) return "yes"; $.CGRequestScreenCaptureAccess(); return "no" }`)
	if strings.TrimSpace(s) == "no" {
		return errors.New("your Mac doesn't let Wingman see the screen yet: allow it in System Settings, Privacy & Security, Screen & System Audio Recording")
	}
	return nil
}
func (mac) Look() ([][]byte, error) {
	if err := mayLook(); err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp("", "wingman-look-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	var at []string
	for i := range 4 {
		at = append(at, filepath.Join(dir, fmt.Sprintf("%d.jpg", i)))
	}
	if _, err = tool(20*time.Second, "", "/usr/sbin/screencapture", append([]string{"-x", "-t", "jpg"}, at...)...); err != nil {
		return nil, err
	}
	var out [][]byte
	for _, p := range at {
		if _, err := os.Stat(p); err != nil {
			continue
		}
		_, _ = tool(20*time.Second, "", "/usr/bin/sips", "-Z", "1800", "-s", "formatOptions", "70", p)
		if b, err := os.ReadFile(p); err == nil {
			out = append(out, b)
		}
	}
	if len(out) == 0 {
		return nil, errors.New("there was nothing to see")
	}
	return out, nil
}
func (mac) Volume() (int, bool, error) {
	s, err := tool(10*time.Second, "", "/usr/bin/osascript", "-e", `set v to get volume settings`, "-e", `return (output volume of v as text) & " " & (output muted of v as text)`)
	if err != nil {
		return 0, false, err
	}
	f := strings.Fields(s)
	if len(f) != 2 {
		return 0, false, errors.New("the sound of this Mac can't be set right now")
	}
	n, err := strconv.Atoi(f[0])
	if err != nil {
		return 0, false, errors.New("the sound of what plays right now is set on the speaker or display itself")
	}
	return n, f[1] == "true", nil
}
func (mac) SetVolume(to int, mute bool) error {
	m := "without"
	if mute {
		m = "with"
	}
	_, err := tool(10*time.Second, "", "/usr/bin/osascript", "-e", fmt.Sprintf("set volume output volume %d %s output muted", to, m))
	return err
}
func (m mac) Media(what string) error {
	l, _ := m.Apps()
	for _, name := range []string{"Spotify", "Music"} {
		for _, a := range l {
			if a.Name == name {
				verb := map[string]string{"playpause": "playpause", "next": "next track", "previous": "previous track"}[what]
				_, err := tool(30*time.Second, "", "/usr/bin/osascript", "-e", `tell application "`+name+`" to `+verb)
				return err
			}
		}
	}
	code := map[string]string{"playpause": "16", "next": "17", "previous": "18"}[what]
	_, err := script(10*time.Second, `ObjC.import("AppKit"); function run(a){ for(const d of [10,11]){ const e=$.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(14,{x:0,y:0},d<<8,0,0,$(),8,(Number(a[1])<<16)|(d<<8),-1); $.CGEventPost(0,e.CGEvent) } }`, code)
	return err
}
func (mac) Lock() error {
	s, err := script(10*time.Second, `ObjC.import("Foundation"); function run(){ if(!$.NSBundle.bundleWithPath("/System/Library/PrivateFrameworks/login.framework").load) return "no"; ObjC.bindFunction("SACLockScreenImmediate",["int",[]]); $.SACLockScreenImmediate(); return "yes" }`)
	if err != nil || strings.TrimSpace(s) != "yes" {
		_, err = tool(10*time.Second, "", "/usr/bin/pmset", "displaysleepnow")
	}
	return err
}
func (mac) Sleep() error {
	_, err := tool(10*time.Second, "", "/usr/bin/pmset", "sleepnow")
	return err
}
func (mac) Copy(t string) error {
	if t == "" {
		t = " "
	}
	_, err := tool(5*time.Second, t, "/usr/bin/pbcopy")
	return err
}
func (mac) Pasted() (string, error) {
	// Password managers mark what they put there.
	if s, _ := script(5*time.Second, `ObjC.import("AppKit"); function run(){ const t=$.NSPasteboard.generalPasteboard.types; for(let i=0;i<t.count;i++) if(/Concealed|Transient/.test(ObjC.unwrap(t.objectAtIndex(i)))) return "secret"; return "" }`); s == "secret" {
		return "", errSecret
	}
	return tool(5*time.Second, "", "/usr/bin/pbpaste", "-Prefer", "txt")
}
func (mac) Notify(title, text string) error {
	_, err := tool(10*time.Second, "", "/usr/bin/osascript", "-e", "on run a", "-e", "display notification (item 3 of a) with title (item 2 of a)", "-e", "end run", "wingman", title, text)
	return err
}

func fromElsewhere(p string) {
	_, _ = tool(5*time.Second, "", "/usr/bin/xattr", "-w", "com.apple.quarantine", fmt.Sprintf("0081;%x;Wingman;", time.Now().Unix()), p)
}

const label = "app.wingman.computer"

func agentPath() string { return filepath.Join(home(), "Library", "LaunchAgents", label+".plist") }

// startAtLogin leaves it to the system to start this and to start it again when it ends by a mistake.
func startAtLogin(on bool) error {
	who := "gui/" + strconv.Itoa(os.Getuid())
	_, _ = tool(10*time.Second, "", "/bin/launchctl", "bootout", who+"/"+label)
	if !on {
		_ = os.Remove(agentPath())
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if first := filepath.Join(ownDir(), "wingman"); filepath.Base(exe) == "newer" { // see host
		exe = first
	}
	esc := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")
	plist := `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>` + label + `</string><key>ProgramArguments</key><array><string>` + esc.Replace(exe) + `</string><string>run</string></array><key>RunAtLoad</key><true/><key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict><key>ProcessType</key><string>Interactive</string><key>LimitLoadToSessionType</key><string>Aqua</string></dict></plist>`
	if err := os.MkdirAll(filepath.Dir(agentPath()), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(agentPath(), []byte(plist), 0o644); err != nil {
		return err
	}
	for range 5 { // right after it was taken out, the system needs a moment
		if _, err = tool(10*time.Second, "", "/bin/launchctl", "bootstrap", who, agentPath()); err == nil {
			return nil
		}
		time.Sleep(700 * time.Millisecond)
	}
	return err
}

func onlyOne() (func(), error) {
	_ = os.MkdirAll(ownDir(), 0o700)
	f, err := os.OpenFile(filepath.Join(ownDir(), "lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	if err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		f.Close()
		return nil, err
	}
	return func() { f.Close() }, nil
}

func installedNames() []string {
	var l []string
	for n := range installed() {
		l = append(l, n)
	}
	return l
}

func place(name string) string {
	if name == "Videos" {
		name = "Movies"
	}
	return filepath.Join(home(), name)
}

// concealed: hidden in the Finder.
func concealed(i os.FileInfo) bool {
	s, ok := i.Sys().(*syscall.Stat_t)
	return ok && s.Flags&0x8000 != 0
}
