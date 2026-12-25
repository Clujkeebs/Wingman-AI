package main

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"strings"
	"sync"
	"syscall"
	"time"
	"unicode/utf16"
	"unsafe"

	"github.com/kbinani/screenshot"
	"golang.org/x/image/draw"
)

// UI Automation, what screen readers use on Windows, called straight through its tables.
var (
	automation  = guid{0xff48dba4, 0x60ef, 0x4201, [8]byte{0xaa, 0x87, 0x54, 0x10, 0x3e, 0xef, 0x59, 0x4e}}
	automationI = guid{0x30cbe57d, 0xd9d0, 0x452a, [8]byte{0xab, 0x13, 0x7a, 0xc5, 0xac, 0x48, 0x25, 0xee}}
	oleaut32    = syscall.NewLazyDLL("oleaut32.dll")
)

type rect struct{ L, T, R, B int32 }

var winKinds = map[int32]string{50000: "Button", 50002: "CheckBox", 50003: "ComboBox", 50004: "TextField", 50005: "Link", 50006: "Image", 50007: "Cell", 50011: "MenuItem", 50013: "RadioButton", 50015: "Slider", 50016: "Stepper", 50019: "Tab", 50020: "StaticText", 50024: "Cell", 50029: "Cell", 50030: "TextView", 50031: "MenuButton", 50035: "Button"}

func bstr(p unsafe.Pointer) string {
	if p == nil {
		return ""
	}
	n, _, _ := oleaut32.NewProc("SysStringLen").Call(uintptr(p))
	s := string(utf16.Decode(unsafe.Slice((*uint16)(p), min(int(n), 4000))))
	_, _, _ = oleaut32.NewProc("SysFreeString").Call(uintptr(p))
	return s
}
func getStr(o unsafe.Pointer, n int) string {
	var p unsafe.Pointer
	if method(o, n, uintptr(unsafe.Pointer(&p))) != 0 {
		return ""
	}
	return bstr(p)
}
func getInt(o unsafe.Pointer, n int) int32 {
	var v int32
	if method(o, n, uintptr(unsafe.Pointer(&v))) != 0 {
		return 0
	}
	return v
}

type variant struct {
	vt      uint16
	_, _, _ uint16
	v       unsafe.Pointer
	_       uintptr
}

// valueOf is what stands in a field. It was fetched together with the rest.
func valueOf(o unsafe.Pointer) string {
	var v variant
	if method(o, 12, 30045, uintptr(unsafe.Pointer(&v))) != 0 || v.vt != 8 {
		return ""
	}
	return bstr(v.v)
}

var uia sync.Mutex

// gather runs f with UI Automation on a thread of its own.
func gather(f func(a unsafe.Pointer) error) error {
	uia.Lock()
	defer uia.Unlock()
	done := make(chan error, 1)
	go func() {
		lockThread()
		_, _, _ = ole32.NewProc("CoInitializeEx").Call(0, 0)
		defer ole32.NewProc("CoUninitialize").Call()
		var a unsafe.Pointer
		if r, _, _ := ole32.NewProc("CoCreateInstance").Call(uintptr(unsafe.Pointer(&automation)), 0, 1, uintptr(unsafe.Pointer(&automationI)), uintptr(unsafe.Pointer(&a))); r != 0 || a == nil {
			done <- errors.New("Windows doesn't say what is on the screen")
			return
		}
		defer method(a, 2)
		done <- f(a)
	}()
	select {
	case err := <-done:
		return err
	case <-time.After(12 * time.Second):
		return errors.New("that app doesn't answer")
	}
}

// under lists everything in a window that can be read or used.
func under(a unsafe.Pointer, h uintptr, in, win image.Rectangle, out *[]Thing) bool {
	var root, req, cond, all unsafe.Pointer
	if method(a, 6, h, uintptr(unsafe.Pointer(&root))) != 0 || root == nil {
		return false
	}
	defer method(root, 2)
	if method(a, 20, uintptr(unsafe.Pointer(&req))) != 0 || req == nil {
		return false
	}
	defer method(req, 2)
	for _, id := range []uintptr{30001, 30003, 30005, 30008, 30013, 30019, 30022, 30045} {
		method(req, 3, id)
	}
	if method(a, 18, uintptr(unsafe.Pointer(&cond))) != 0 || cond == nil {
		return false
	}
	defer method(cond, 2)
	if method(root, 8, 4, uintptr(cond), uintptr(req), uintptr(unsafe.Pointer(&all))) != 0 || all == nil {
		return false
	}
	defer method(all, 2)
	n := getInt(all, 3)
	more := false
	for i := range n {
		if len(*out) >= 400 || i > 6000 {
			more = true
			break
		}
		var e unsafe.Pointer
		if method(all, 4, uintptr(i), uintptr(unsafe.Pointer(&e))) != 0 || e == nil {
			continue
		}
		func() {
			defer method(e, 2)
			kind := winKinds[getInt(e, 53)]
			if kind == "" || getInt(e, 70) != 0 {
				return
			}
			var r rect
			if method(e, 75, uintptr(unsafe.Pointer(&r))) != 0 {
				return
			}
			f := image.Rect(int(r.L), int(r.T), int(r.R), int(r.B))
			if f.Dx() < 2 || f.Dy() < 2 || !f.Overlaps(win) || !f.Overlaps(in) {
				return
			}
			name, value := getStr(e, 55), ""
			if getInt(e, 67) != 0 {
				kind = "SecureTextField"
			} else if kind == "TextField" || kind == "TextView" || kind == "ComboBox" || kind == "Slider" {
				value = valueOf(e)
			}
			if name == "" && kind != "StaticText" {
				name = getStr(e, 63)
			}
			if name == "" && value == "" && (kind == "Image" || kind == "StaticText") {
				return
			}
			*out = append(*out, Thing{Kind: kind, Text: line(name, 300), Value: line(value, 300), X: f.Min.X - in.Min.X, Y: f.Min.Y - in.Min.Y, W: f.Dx(), H: f.Dy(), Depth: 1, Focus: getInt(e, 58) != 0})
		}()
	}
	return more
}

func windowRect(h uintptr) image.Rectangle {
	var r rect
	_, _, _ = user32.NewProc("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&r)))
	return image.Rect(int(r.L), int(r.T), int(r.R), int(r.B))
}

// exe is the program a window belongs to, by the name people know.
func exe(h uintptr) (string, uint32) {
	var id uint32
	_, _, _ = user32.NewProc("GetWindowThreadProcessId").Call(h, uintptr(unsafe.Pointer(&id)))
	name := ""
	if p, _, _ := kernel32.NewProc("OpenProcess").Call(0x1000, 0, uintptr(id)); p != 0 {
		path, size := make([]uint16, 1024), uint32(1024)
		if ok, _, _ := kernel32.NewProc("QueryFullProcessImageNameW").Call(p, 0, uintptr(unsafe.Pointer(&path[0])), uintptr(unsafe.Pointer(&size))); ok != 0 {
			s := syscall.UTF16ToString(path[:size])
			name = strings.TrimSuffix(s[strings.LastIndex(s, `\`)+1:], ".exe")
		}
		_, _, _ = kernel32.NewProc("CloseHandle").Call(p)
	}
	return name, id
}

func (windows) MayControl(bool) error { return nil }

func (windows) Front() string {
	h, _, _ := user32.NewProc("GetForegroundWindow").Call()
	if h == 0 {
		return ""
	}
	name, id := exe(h)
	if strings.EqualFold(name, "ApplicationFrameHost") { // one program shows the windows of many
		return fmt.Sprintf("%d %d", id, h)
	}
	return fmt.Sprint(id)
}

func (windows) Scene() (Scene, error) {
	h, _, _ := user32.NewProc("GetForegroundWindow").Call()
	if h == 0 {
		return Scene{}, errors.New("no app is in front, or the screen is locked")
	}
	name, id := exe(h)
	b := make([]uint16, 512)
	_, _, _ = user32.NewProc("GetWindowTextW").Call(h, uintptr(unsafe.Pointer(&b[0])), 512)
	title, win, d := syscall.UTF16ToString(b), windowRect(h), 0
	best := -1
	for i := range screenshot.NumActiveDisplays() {
		if o := win.Intersect(screenshot.GetDisplayBounds(i)); o.Dx()*o.Dy() > best {
			d, best = i, o.Dx()*o.Dy()
		}
	}
	in := screenshot.GetDisplayBounds(d)
	s := Scene{App: called(name, title), Title: line(title, 160), Display: d, W: in.Dx(), H: in.Dy()}
	if closed.MatchString(s.App) || closed.MatchString(name) {
		if !closed.MatchString(s.App) {
			s.App = name
		}
		return s, nil
	}
	err := gather(func(a unsafe.Pointer) error {
		// Menus and lists that are open are windows of their own, in front of the one they belong to.
		var pops []uintptr
		each := syscall.NewCallback(func(w, _ uintptr) uintptr {
			if w == h {
				return 1
			}
			if v, _, _ := user32.NewProc("IsWindowVisible").Call(w); v == 0 {
				return 1
			}
			if _, p := exe(w); p == id {
				c := make([]uint16, 64)
				_, _, _ = user32.NewProc("GetClassNameW").Call(w, uintptr(unsafe.Pointer(&c[0])), 64)
				own, _, _ := user32.NewProc("GetWindow").Call(w, 4)
				if cl := syscall.UTF16ToString(c); cl == "#32768" || own == h || strings.Contains(cl, "PopupHost") {
					pops = append(pops, w)
				}
			}
			return 1
		})
		_, _, _ = user32.NewProc("EnumWindows").Call(each, 0)
		for _, p := range pops {
			if r := windowRect(p); r.Dx() > 4 && r.Dy() > 4 {
				s.More = under(a, p, in, r, &s.Things) || s.More
			}
		}
		s.More = under(a, h, in, win, &s.Things) || s.More
		return nil
	})
	return s, err
}
func (windows) Origin(d int) (int, int, int, int, error) {
	if d < 0 || d >= screenshot.NumActiveDisplays() {
		return 0, 0, 0, 0, errors.New("that display is gone")
	}
	b := screenshot.GetDisplayBounds(d)
	return b.Min.X, b.Min.Y, b.Dx(), b.Dy(), nil
}
func (windows) Shot(d int) ([]byte, error) {
	m, err := screenshot.CaptureDisplay(d)
	if err != nil {
		return nil, errors.New("the screen can't be seen right now. It may be locked")
	}
	return small(m, 1440, 60)
}
func small(m *image.RGBA, wide, quality int) ([]byte, error) {
	var pic image.Image = m
	if w, h := m.Bounds().Dx(), m.Bounds().Dy(); w > wide {
		s := image.NewRGBA(image.Rect(0, 0, wide, h*wide/w))
		draw.ApproxBiLinear.Scale(s, s.Bounds(), m, m.Bounds(), draw.Src, nil)
		pic = s
	}
	var b bytes.Buffer
	err := jpeg.Encode(&b, pic, &jpeg.Options{Quality: quality})
	return b.Bytes(), err
}
func (windows) Cursor() (int, int) {
	var p struct{ X, Y int32 }
	_, _, _ = user32.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&p)))
	return int(p.X), int(p.Y)
}
func (windows) Click(x, y int, button string, times int) error {
	if r, _, _ := user32.NewProc("SetCursorPos").Call(uintptr(int32(x)), uintptr(int32(y))); r == 0 {
		return errors.New("Windows didn't let me use the mouse. The screen may be locked")
	}
	time.Sleep(40 * time.Millisecond)
	down, up := uintptr(2), uintptr(4)
	if button == "right" {
		down, up = 8, 16
	}
	m := user32.NewProc("mouse_event")
	for range times {
		_, _, _ = m.Call(down, 0, 0, 0, 0)
		time.Sleep(25 * time.Millisecond)
		_, _, _ = m.Call(up, 0, 0, 0, 0)
		time.Sleep(25 * time.Millisecond)
	}
	return nil
}

type keyInput struct {
	kind  uint32
	_     uint32
	vk    uint16
	scan  uint16
	flags uint32
	time  uint32
	_     uint32
	extra uintptr
	_     [8]byte
}

func press2(l []keyInput) error {
	n, _, _ := user32.NewProc("SendInput").Call(uintptr(len(l)), uintptr(unsafe.Pointer(&l[0])), unsafe.Sizeof(l[0]))
	if int(n) != len(l) {
		return errors.New("Windows didn't let me type there. That app may run as administrator")
	}
	return nil
}

var winKeys = map[string]uint16{"return": 13, "enter": 13, "tab": 9, "space": 32, "backspace": 8, "delete": 46, "escape": 27, "left": 37, "up": 38, "right": 39, "down": 40, "home": 36, "end": 35, "pageup": 33, "pagedown": 34}

func (windows) Key(name string, with []string) error {
	vk, ok := winKeys[name]
	if !ok {
		if len(name) != 1 {
			return errArgs
		}
		vk = uint16(strings.ToUpper(name)[0])
	}
	var l []keyInput
	hold := func(v uint16, up bool) {
		f := uint32(0)
		if up {
			f = 2
		}
		if v >= 33 && v <= 46 {
			f |= 1 // the arrows and their neighbours
		}
		l = append(l, keyInput{kind: 1, vk: v, flags: f})
	}
	mods := map[string]uint16{"cmd": 17, "shift": 16, "alt": 18}
	for _, m := range with {
		hold(mods[m], false)
	}
	hold(vk, false)
	hold(vk, true)
	for i := range with {
		hold(mods[with[len(with)-1-i]], true)
	}
	return press2(l)
}
func (w windows) Type(s string) error {
	for i, part := range strings.Split(s, "\n") {
		if i > 0 { // a new line, not "send"
			if err := w.Key("return", []string{"shift"}); err != nil {
				return err
			}
		}
		u := utf16.Encode([]rune(part))
		for len(u) > 0 {
			n := min(24, len(u))
			if n < len(u) && u[n-1] >= 0xD800 && u[n-1] < 0xDC00 {
				n--
			}
			var l []keyInput
			for _, c := range u[:n] {
				l = append(l, keyInput{kind: 1, scan: c, flags: 4}, keyInput{kind: 1, scan: c, flags: 6})
			}
			if err := press2(l); err != nil {
				return err
			}
			u = u[n:]
			time.Sleep(12 * time.Millisecond)
		}
	}
	return nil
}
func (windows) Scroll(x, y, right, down int) error {
	_, _, _ = user32.NewProc("SetCursorPos").Call(uintptr(int32(x)), uintptr(int32(y)))
	time.Sleep(30 * time.Millisecond)
	m := user32.NewProc("mouse_event")
	for range max(1, max(right, -right, down, -down)/110) {
		if down != 0 {
			a := int32(-120)
			if down < 0 {
				a = 120
			}
			_, _, _ = m.Call(0x800, 0, 0, uintptr(uint32(a)), 0)
		} else {
			a := int32(120)
			if right < 0 {
				a = -120
			}
			_, _, _ = m.Call(0x1000, 0, 0, uintptr(uint32(a)), 0)
		}
		time.Sleep(15 * time.Millisecond)
	}
	return nil
}

// The right Ctrl key. Of all others Windows is asked only while it is held, and only whether one of them was pressed.
func (windows) TalkKey() bool {
	s, _, _ := user32.NewProc("GetAsyncKeyState").Call(0xA3)
	return s&0x8000 != 0
}
func (windows) OtherKeys() bool {
	p, any := user32.NewProc("GetAsyncKeyState"), false
	for k := uintptr(1); k < 0xFF; k++ {
		if k == 0xA3 || k == 0x11 { // it is itself also "a Ctrl"
			continue
		}
		if s, _, _ := p.Call(k); s&0x8001 != 0 {
			any = true
		}
	}
	return any
}
