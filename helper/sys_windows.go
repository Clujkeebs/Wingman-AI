package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"image/jpeg"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/kbinani/screenshot"
	"golang.org/x/image/draw"
	"image"
)

type windows struct{}

var sys System = windows{}

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	shell32  = syscall.NewLazyDLL("shell32.dll")
	powrprof = syscall.NewLazyDLL("powrprof.dll")
	ole32    = syscall.NewLazyDLL("ole32.dll")
)

func init() {
	// Real pixels, whatever the display is scaled to.
	if p := user32.NewProc("SetProcessDpiAwarenessContext"); p.Find() == nil {
		_, _, _ = p.Call(^uintptr(3)) // per monitor, version 2
	}
}

func hide(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}

// attach writes into the window it was started from. It is built without one of its own, so that none flashes up at sign-in.
func attach() {
	if r, _, _ := kernel32.NewProc("AttachConsole").Call(^uintptr(0)); r != 0 {
		if f, err := os.OpenFile("CONOUT$", os.O_WRONLY, 0); err == nil {
			if i, e := os.Stdout.Stat(); e != nil || i.Mode()&os.ModeNamedPipe == 0 && !i.Mode().IsRegular() {
				os.Stdout, os.Stderr = f, f
			}
		}
	}
}

// power runs a few fixed lines in PowerShell. What was said goes in through the environment and never into the lines.
func power(limit time.Duration, code string, env ...string) (string, error) {
	for i := 0; i+1 < len(env); i += 2 {
		code = "$" + env[i] + "=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64(env[i+1]) + "'));" + code
	}
	return tool(limit, "", "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "$ErrorActionPreference='Stop';[Console]::OutputEncoding=[Text.Encoding]::UTF8;"+code)
}

func (windows) Name() string {
	n, _ := os.Hostname()
	if n == "" {
		n = "PC"
	}
	return line(n, 60)
}
func (windows) Can() []string {
	return []string{"bin", "apps", "quit", "look", "volume", "media", "lock", "sleep", "copy", "pasted", "note"}
}

func start(what, args string) error {
	op, _ := syscall.UTF16PtrFromString("open")
	w, err := syscall.UTF16PtrFromString(what)
	if err != nil {
		return errArgs
	}
	var a *uint16
	if args != "" {
		if a, err = syscall.UTF16PtrFromString(args); err != nil {
			return errArgs
		}
	}
	r, _, _ := shell32.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(op)), uintptr(unsafe.Pointer(w)), uintptr(unsafe.Pointer(a)), 0, 1)
	if r <= 32 {
		return errors.New("Windows didn't open it")
	}
	return nil
}

var apps struct {
	sync.Mutex
	at time.Time
	l  map[string]string
}

// startMenu is every app Windows knows, by its name, with what starts it.
func startMenu() (map[string]string, error) {
	apps.Lock()
	defer apps.Unlock()
	if apps.l != nil && time.Since(apps.at) < 10*time.Minute {
		return apps.l, nil
	}
	s, err := power(40*time.Second, `ConvertTo-Json -Compress @(Get-StartApps | Select-Object Name,AppID)`)
	if err != nil {
		return nil, err
	}
	var l []struct{ Name, AppID string }
	if err := json.Unmarshal([]byte(s), &l); err != nil {
		return nil, errors.New("Windows didn't say which apps there are")
	}
	apps.l, apps.at = map[string]string{}, time.Now()
	for _, a := range l {
		if a.Name != "" && a.AppID != "" && !strings.HasPrefix(strings.ToLower(a.AppID), "http") && !strings.HasPrefix(strings.ToLower(a.Name), "uninstall") {
			apps.l[a.Name] = a.AppID
		}
	}
	return apps.l, nil
}

func (windows) OpenApp(name string) (string, error) {
	l, err := startMenu()
	if err != nil {
		return "", err
	}
	names := make([]string, 0, len(l))
	for n := range l {
		names = append(names, n)
	}
	n := closest(name, names)
	if n == "" && flat(name) == "files" || flat(name) == "explorer" {
		return "File Explorer", start("explorer.exe", "")
	}
	if n == "" {
		return "", errors.New("there is no app called " + name + " on this PC")
	}
	return n, start(`shell:AppsFolder\`+l[n], "")
}
func (windows) OpenURL(u string) error  { return start(u, "") }
func (windows) OpenFile(p string) error { return start(p, "") }

type window struct {
	h     uintptr
	app   string
	title string
}

func windowsOpen() []window {
	var out []window
	text, length, shown, pid := user32.NewProc("GetWindowTextW"), user32.NewProc("GetWindowTextLengthW"), user32.NewProc("IsWindowVisible"), user32.NewProc("GetWindowThreadProcessId")
	style, owner := user32.NewProc("GetWindowLongPtrW"), user32.NewProc("GetWindow")
	open, image_, shut := kernel32.NewProc("OpenProcess"), kernel32.NewProc("QueryFullProcessImageNameW"), kernel32.NewProc("CloseHandle")
	cloaked := syscall.NewLazyDLL("dwmapi.dll").NewProc("DwmGetWindowAttribute")
	each := syscall.NewCallback(func(h, _ uintptr) uintptr {
		if v, _, _ := shown.Call(h); v == 0 {
			return 1
		}
		n, _, _ := length.Call(h)
		if n == 0 {
			return 1
		}
		if s, _, _ := style.Call(h, ^uintptr(19)); s&0x80 != 0 { // a tool window
			return 1
		}
		if o, _, _ := owner.Call(h, 4); o != 0 {
			return 1
		}
		var hidden uint32
		_, _, _ = cloaked.Call(h, 14, uintptr(unsafe.Pointer(&hidden)), 4)
		if hidden != 0 {
			return 1
		}
		b := make([]uint16, n+1)
		_, _, _ = text.Call(h, uintptr(unsafe.Pointer(&b[0])), n+1)
		var id uint32
		_, _, _ = pid.Call(h, uintptr(unsafe.Pointer(&id)))
		name := ""
		if p, _, _ := open.Call(0x1000, 0, uintptr(id)); p != 0 {
			path, size := make([]uint16, 1024), uint32(1024)
			if ok, _, _ := image_.Call(p, 0, uintptr(unsafe.Pointer(&path[0])), uintptr(unsafe.Pointer(&size))); ok != 0 {
				name = strings.TrimSuffix(filepath.Base(syscall.UTF16ToString(path[:size])), ".exe")
			}
			_, _, _ = shut.Call(p)
		}
		title := syscall.UTF16ToString(b)
		if title == "Program Manager" || name == "TextInputHost" || int(id) == os.Getpid() {
			return 1
		}
		out = append(out, window{h, called(name, title), title})
		return 1
	})
	_, _, _ = user32.NewProc("EnumWindows").Call(each, 0)
	return out
}

// called gives a program the name people know it by.
func called(exe, title string) string {
	known := map[string]string{"chrome": "Google Chrome", "msedge": "Microsoft Edge", "firefox": "Firefox", "explorer": "File Explorer", "winword": "Word", "excel": "Excel", "powerpnt": "PowerPoint", "outlook": "Outlook", "olk": "Outlook", "code": "Visual Studio Code", "notepad": "Notepad", "spotify": "Spotify", "ms-teams": "Microsoft Teams", "windowsterminal": "Terminal", "systemsettings": "Settings"}
	if n, ok := known[strings.ToLower(exe)]; ok {
		return n
	}
	if strings.EqualFold(exe, "ApplicationFrameHost") || exe == "" {
		if i := strings.LastIndex(title, " - "); i > 0 {
			return title[i+3:]
		}
		return title
	}
	return strings.ToUpper(exe[:1]) + exe[1:]
}

func (windows) Apps() ([]App, error) {
	front, _, _ := user32.NewProc("GetForegroundWindow").Call()
	at, out := map[string]int{}, []App{}
	for _, w := range windowsOpen() {
		i, there := at[w.app]
		if !there {
			i = len(out)
			at[w.app] = i
			out = append(out, App{Name: w.app, Title: line(w.title, 120)})
		}
		if w.h == front {
			out[i].Front, out[i].Title = true, line(w.title, 120)
		}
	}
	return out, nil
}
func (windows) Quit(name string) (string, error) {
	l := windowsOpen()
	var names []string
	for _, w := range l {
		names = append(names, w.app)
	}
	n := closest(name, names)
	if n == "" {
		return "", errors.New(name + " isn't open")
	}
	for _, w := range l { // asked to close, as with the X. What isn't saved makes it ask back
		if w.app == n {
			_, _, _ = user32.NewProc("PostMessageW").Call(w.h, 0x10, 0, 0)
		}
	}
	return n, nil
}
func (windows) Bin(p string) error {
	_, err := power(40*time.Second, `Add-Type -AssemblyName Microsoft.VisualBasic; if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p,'OnlyErrorDialogs','SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p,'OnlyErrorDialogs','SendToRecycleBin') }`, "p", p)
	if err != nil {
		return errors.New("it couldn't be moved to the Recycle Bin")
	}
	return nil
}
func (windows) Look() ([][]byte, error) {
	var out [][]byte
	for i := range min(4, screenshot.NumActiveDisplays()) {
		m, err := screenshot.CaptureDisplay(i)
		if err != nil {
			continue
		}
		var pic image.Image = m
		if w, h := m.Bounds().Dx(), m.Bounds().Dy(); w > 1800 {
			s := image.NewRGBA(image.Rect(0, 0, 1800, h*1800/w))
			draw.ApproxBiLinear.Scale(s, s.Bounds(), m, m.Bounds(), draw.Src, nil)
			pic = s
		}
		var b bytes.Buffer
		if jpeg.Encode(&b, pic, &jpeg.Options{Quality: 70}) == nil {
			out = append(out, b.Bytes())
		}
	}
	if len(out) == 0 {
		return nil, errors.New("the screen can't be seen right now. It may be locked")
	}
	return out, nil
}

// ---------- sound: the volume of what plays, straight from Windows ----------
type guid struct {
	a    uint32
	b, c uint16
	d    [8]byte
}

var (
	enumerator  = guid{0xBCDE0395, 0xE52F, 0x467C, [8]byte{0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E}}
	enumeratorI = guid{0xA95664D2, 0x9614, 0x4F35, [8]byte{0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6}}
	endpointI   = guid{0x5CDF2C82, 0x841E, 0x4546, [8]byte{0x97, 0x22, 0x0C, 0xF7, 0x40, 0x78, 0x22, 0x9A}}
)

func method(o unsafe.Pointer, n int, args ...uintptr) uintptr {
	table := *(*unsafe.Pointer)(o)
	fn := *(*uintptr)(unsafe.Add(table, uintptr(n)*unsafe.Sizeof(uintptr(0))))
	r, _, _ := syscall.SyscallN(fn, append([]uintptr{uintptr(o)}, args...)...)
	return r
}

var sound sync.Mutex

func speaker(use func(unsafe.Pointer) bool) error {
	sound.Lock()
	defer sound.Unlock()
	silent := errors.New("there are no speakers to set on this PC")
	done := make(chan error, 1)
	go func() {
		lockThread()
		_, _, _ = ole32.NewProc("CoInitializeEx").Call(0, 0)
		defer ole32.NewProc("CoUninitialize").Call()
		var all, dev, vol unsafe.Pointer
		if r, _, _ := ole32.NewProc("CoCreateInstance").Call(uintptr(unsafe.Pointer(&enumerator)), 0, 23, uintptr(unsafe.Pointer(&enumeratorI)), uintptr(unsafe.Pointer(&all))); r != 0 || all == nil {
			done <- silent
			return
		}
		defer method(all, 2)
		if method(all, 4, 0, 1, uintptr(unsafe.Pointer(&dev))) != 0 || dev == nil {
			done <- silent
			return
		}
		defer method(dev, 2)
		if method(dev, 3, uintptr(unsafe.Pointer(&endpointI)), 23, 0, uintptr(unsafe.Pointer(&vol))) != 0 || vol == nil {
			done <- silent
			return
		}
		defer method(vol, 2)
		if !use(vol) {
			done <- silent
			return
		}
		done <- nil
	}()
	return <-done
}
func (windows) Volume() (int, bool, error) {
	var v float32
	var m int32
	err := speaker(func(o unsafe.Pointer) bool {
		return method(o, 9, uintptr(unsafe.Pointer(&v))) == 0 && method(o, 15, uintptr(unsafe.Pointer(&m))) == 0
	})
	return int(math.Round(float64(v) * 100)), m != 0, err
}
func (windows) SetVolume(to int, mute bool) error {
	m := uintptr(0)
	if mute {
		m = 1
	}
	return speaker(func(o unsafe.Pointer) bool {
		return method(o, 7, uintptr(math.Float32bits(float32(to)/100)), 0) == 0 && method(o, 14, m, 0) <= 1
	})
}

func press(code uintptr) {
	k := user32.NewProc("keybd_event")
	_, _, _ = k.Call(code, 0, 0, 0)
	_, _, _ = k.Call(code, 0, 2, 0)
}
func (windows) Media(what string) error {
	press(map[string]uintptr{"playpause": 0xB3, "next": 0xB0, "previous": 0xB1}[what])
	return nil
}
func (windows) Lock() error {
	if r, _, _ := user32.NewProc("LockWorkStation").Call(); r == 0 {
		return errors.New("Windows didn't lock")
	}
	return nil
}
func (windows) Sleep() error {
	go func() { time.Sleep(time.Second); _, _, _ = powrprof.NewProc("SetSuspendState").Call(0, 0, 0) }()
	return nil
}
func (windows) Copy(t string) error {
	_, err := power(20*time.Second, `if ($t -eq '') { $t = ' ' }; Set-Clipboard -Value $t`, "t", t)
	return err
}
func (windows) Pasted() (string, error) { return power(20*time.Second, `Get-Clipboard -Raw`) }
func (windows) Notify(title, text string) error {
	_, err := power(20*time.Second, `[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]|Out-Null;$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent(1);$n=$x.GetElementsByTagName('text');$n.Item(0).AppendChild($x.CreateTextNode($title))|Out-Null;$n.Item(1).AppendChild($x.CreateTextNode($text))|Out-Null;[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))`, "title", title, "text", text)
	return err
}

func fromElsewhere(p string) {
	_ = os.WriteFile(p+":Zone.Identifier", []byte("[ZoneTransfer]\r\nZoneId=3\r\n"), 0o644)
}

const startKey = `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`

func startAtLogin(on bool) error {
	if !on {
		_, _ = tool(10*time.Second, "", "reg.exe", "delete", startKey, "/v", "Wingman", "/f")
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if _, err = tool(10*time.Second, "", "reg.exe", "add", startKey, "/v", "Wingman", "/t", "REG_SZ", "/d", `"`+exe+`" run`, "/f"); err != nil {
		return err
	}
	c := exec.Command(exe, "run") // and now
	hide(c)
	c.SysProcAttr.CreationFlags |= 0x8 | 0x200 // on its own, not a child of this window
	c.SysProcAttr.CreationFlags &^= 0x08000000
	return c.Start()
}

func onlyOne() (func(), error) {
	n, _ := syscall.UTF16PtrFromString(`Local\WingmanComputer`)
	h, _, e := kernel32.NewProc("CreateMutexW").Call(0, 1, uintptr(unsafe.Pointer(n)))
	if h == 0 || e == syscall.Errno(183) {
		return nil, errors.New("already running")
	}
	return func() { _, _, _ = kernel32.NewProc("CloseHandle").Call(h) }, nil
}
