package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
	"unsafe"

	"github.com/ebitengine/purego"
)

// The Mac's own interfaces for screen readers and input, called without anything in between.
type cgPoint struct{ X, Y float64 }
type cgRect struct{ X, Y, W, H float64 }
type ref = uintptr

var mc struct {
	once sync.Once
	err  error

	release     func(ref)
	retain      func(ref) ref
	str         func(ref, *byte, uint32) ref
	strGet      func(ref, *byte, int, uint32) bool
	strLen      func(ref) int
	arrLen      func(ref) int
	arrAt       func(ref, int) ref
	arrNew      func(ref, *ref, int, uintptr) ref
	typeOf      func(ref) uintptr
	tStr, tArr  func() uintptr
	tBool, tNum func() uintptr
	boolGet     func(ref) bool
	numGet      func(ref, int, unsafe.Pointer) bool
	dictNew     func(ref, *ref, *ref, int, uintptr, uintptr) ref
	trusted     func() bool
	trustedAsk  func(ref) bool
	wide        func() ref
	appOf       func(int32) ref
	pidOf       func(ref, *int32) int32
	copyAttr    func(ref, ref, *ref) int32
	copyMany    func(ref, ref, uint32, *ref) int32
	setAttr     func(ref, ref, ref) int32
	timeout     func(ref, float32) int32
	valGet      func(ref, uint32, unsafe.Pointer) bool
	tVal        func() uintptr
	mouse       func(ref, uint32, cgPoint, uint32) ref
	keyEvent    func(ref, uint16, bool) ref
	setText     func(ref, int, *uint16)
	setFlags    func(ref, uint64)
	setField    func(ref, uint32, int64)
	wheel       func(ref, uint32, uint32, int32, int32, int32) ref
	post        func(uint32, ref)
	event       func(ref) ref
	location    func(ref) cgPoint
	displays    func(uint32, *uint32, *uint32) int32
	bounds      func(uint32) cgRect
	keyDown     func(int32, uint16) bool
	flagsNow    func(int32) uint64
	counted     func(int32, uint32) uint32
	yes         ref
	names       ref
	str_        map[string]ref
}

var wanted = []string{"AXRole", "AXSubrole", "AXTitle", "AXDescription", "AXValue", "AXPosition", "AXSize", "AXPlaceholderValue", "AXHelp", "AXFocused", "AXChildren"}

func cf(s string) ref {
	if r, ok := mc.str_[s]; ok {
		return r
	}
	b := append([]byte(s), 0)
	r := mc.str(0, &b[0], 0x08000100)
	mc.str_[s] = r
	return r
}

func macs() error {
	mc.once.Do(func() {
		mc.str_ = map[string]ref{}
		var cfl, as uintptr
		if cfl, mc.err = purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_NOW|purego.RTLD_GLOBAL); mc.err != nil {
			return
		}
		if as, mc.err = purego.Dlopen("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", purego.RTLD_NOW|purego.RTLD_GLOBAL); mc.err != nil {
			return
		}
		for n, f := range map[string]any{"CFRelease": &mc.release, "CFRetain": &mc.retain, "CFStringCreateWithCString": &mc.str, "CFStringGetCString": &mc.strGet, "CFStringGetLength": &mc.strLen, "CFArrayGetCount": &mc.arrLen, "CFArrayGetValueAtIndex": &mc.arrAt, "CFArrayCreate": &mc.arrNew, "CFGetTypeID": &mc.typeOf, "CFStringGetTypeID": &mc.tStr, "CFArrayGetTypeID": &mc.tArr, "CFBooleanGetTypeID": &mc.tBool, "CFNumberGetTypeID": &mc.tNum, "CFBooleanGetValue": &mc.boolGet, "CFNumberGetValue": &mc.numGet, "CFDictionaryCreate": &mc.dictNew} {
			purego.RegisterLibFunc(f, cfl, n)
		}
		for n, f := range map[string]any{"AXIsProcessTrusted": &mc.trusted, "AXIsProcessTrustedWithOptions": &mc.trustedAsk, "AXUIElementCreateSystemWide": &mc.wide, "AXUIElementCreateApplication": &mc.appOf, "AXUIElementGetPid": &mc.pidOf, "AXUIElementCopyAttributeValue": &mc.copyAttr, "AXUIElementCopyMultipleAttributeValues": &mc.copyMany, "AXUIElementSetAttributeValue": &mc.setAttr, "AXUIElementSetMessagingTimeout": &mc.timeout, "AXValueGetValue": &mc.valGet, "AXValueGetTypeID": &mc.tVal,
			"CGEventCreateMouseEvent": &mc.mouse, "CGEventCreateKeyboardEvent": &mc.keyEvent, "CGEventKeyboardSetUnicodeString": &mc.setText, "CGEventSetFlags": &mc.setFlags, "CGEventSetIntegerValueField": &mc.setField, "CGEventCreateScrollWheelEvent2": &mc.wheel, "CGEventPost": &mc.post, "CGEventCreate": &mc.event, "CGEventGetLocation": &mc.location, "CGGetActiveDisplayList": &mc.displays, "CGDisplayBounds": &mc.bounds, "CGEventSourceKeyState": &mc.keyDown, "CGEventSourceFlagsState": &mc.flagsNow, "CGEventSourceCounterForEventType": &mc.counted} {
			purego.RegisterLibFunc(f, as, n)
		}
		t, err := purego.Dlsym(cfl, "kCFBooleanTrue")
		if err != nil {
			mc.err = err
			return
		}
		mc.yes = *(*ref)(*(*unsafe.Pointer)(unsafe.Pointer(&t)))
		l := make([]ref, len(wanted))
		for i, w := range wanted {
			l[i] = cf(w)
		}
		cb, _ := purego.Dlsym(cfl, "kCFTypeArrayCallBacks")
		mc.names = mc.arrNew(0, &l[0], len(l), cb)
	})
	return mc.err
}

func text(r ref) string {
	if r == 0 {
		return ""
	}
	switch mc.typeOf(r) {
	case mc.tStr():
		n := min(mc.strLen(r), 4000)*4 + 1
		b := make([]byte, n)
		if !mc.strGet(r, &b[0], n, 0x08000100) {
			return ""
		}
		i := strings.IndexByte(string(b), 0)
		return string(b[:max(0, i)])
	case mc.tBool():
		if mc.boolGet(r) {
			return "on"
		}
		return "off"
	case mc.tNum():
		var v float64
		if mc.numGet(r, 13, unsafe.Pointer(&v)) {
			return strings.TrimSuffix(fmt.Sprintf("%.2f", v), ".00")
		}
	}
	return ""
}

func attr(el ref, name string) ref {
	var v ref
	if el == 0 || mc.copyAttr(el, cf(name), &v) != 0 {
		return 0
	}
	return v
}

// MayControl asks once for the permission. The Mac shows its own question for it.
func (mac) MayControl(ask bool) error {
	if err := macs(); err != nil {
		return err
	}
	if mc.trusted() {
		return nil
	}
	if ask {
		lib, _ := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_NOW)
		k, v := cf("AXTrustedCheckOptionPrompt"), mc.yes
		kc, _ := purego.Dlsym(lib, "kCFTypeDictionaryKeyCallBacks")
		vc, _ := purego.Dlsym(lib, "kCFTypeDictionaryValueCallBacks")
		d := mc.dictNew(0, &k, &v, 1, kc, vc)
		_ = mc.trustedAsk(d)
		mc.release(d)
	}
	return errors.New("your Mac doesn't let Wingman use the mouse and keys yet: allow it in System Settings, Privacy & Security, Accessibility")
}

var macKinds = map[string]string{"AXButton": "Button", "AXCheckBox": "CheckBox", "AXRadioButton": "RadioButton", "AXTextField": "TextField", "AXTextArea": "TextView", "AXComboBox": "ComboBox", "AXPopUpButton": "PopUpButton", "AXMenuButton": "MenuButton", "AXMenuItem": "MenuItem", "AXMenuBarItem": "MenuItem", "AXLink": "Link", "AXStaticText": "StaticText", "AXHeading": "StaticText", "AXImage": "Image", "AXCell": "Cell", "AXRow": "Cell", "AXSlider": "Slider", "AXDisclosureTriangle": "DisclosureTriangle", "AXIncrementor": "Stepper", "AXColorWell": "Button", "AXDockItem": "Button"}

type walk struct {
	out     []Thing
	seen    int
	till    time.Time
	in      cgRect // the display
	win     cgRect
	more    bool
	tooDeep int
}

func inside(a, b cgRect) bool {
	return a.W > 1 && a.H > 1 && a.X < b.X+b.W && a.Y < b.Y+b.H && a.X+a.W > b.X && a.Y+a.H > b.Y
}

func (w *walk) take(el ref, depth int) {
	if w.seen++; w.seen > 4000 || len(w.out) >= 400 || depth > 60 || time.Now().After(w.till) {
		w.more = true
		return
	}
	var l ref
	if mc.copyMany(el, mc.names, 0, &l) != 0 || l == 0 {
		return
	}
	defer mc.release(l)
	at := func(i int) ref {
		if i >= mc.arrLen(l) {
			return 0
		}
		return mc.arrAt(l, i)
	}
	role, sub := text(at(0)), text(at(1))
	var f cgRect
	if p := at(5); p != 0 && mc.typeOf(p) == mc.tVal() {
		mc.valGet(p, 1, unsafe.Pointer(&f.X))
	}
	if s := at(6); s != 0 && mc.typeOf(s) == mc.tVal() {
		mc.valGet(s, 2, unsafe.Pointer(&f.W))
	}
	if f.W > 0 && f.H > 0 && !inside(f, w.win) && role != "AXMenu" && role != "AXMenuItem" {
		return // scrolled away, with everything in it
	}
	kind := macKinds[role]
	if kind == "RadioButton" && sub == "AXTabButton" {
		kind = "Tab"
	}
	if sub == "AXSecureTextField" {
		kind = "SecureTextField"
	} else if sub == "AXSearchField" {
		kind = "SearchField"
	} else if sub == "AXSwitch" {
		kind = "Switch"
	}
	if kind != "" && inside(f, w.in) {
		name, value := text(at(2)), text(at(4))
		if name == "" {
			name = text(at(3))
		}
		if name == "" {
			name = text(at(7))
		}
		if name == "" && kind != "StaticText" && kind != "Cell" {
			name = text(at(8))
		}
		if name == "" && sub != "" && kind == "Button" {
			name = map[string]string{"AXCloseButton": "Close window", "AXMinimizeButton": "Minimize window", "AXZoomButton": "Zoom window", "AXFullScreenButton": "Full screen"}[sub]
		}
		switch kind {
		case "StaticText":
			if value != "" && name == "" {
				name, value = value, ""
			}
		case "SecureTextField":
			value = ""
		case "CheckBox", "Switch", "RadioButton", "Tab":
			value = map[string]string{"1": "on", "0": "off", "2": "mixed"}[value]
		}
		if name != "" || value != "" || kind == "TextField" || kind == "TextView" || kind == "SecureTextField" || kind == "SearchField" || kind == "Cell" || kind == "Button" {
			w.out = append(w.out, Thing{Kind: kind, Text: line(name, 300), Value: line(value, 300), X: int(f.X - w.in.X), Y: int(f.Y - w.in.Y), W: int(f.W), H: int(f.H), Depth: depth, Focus: text(at(9)) == "on"})
		}
	}
	kids := at(10)
	if role == "AXMenuBarItem" || role == "AXMenuButton" || role == "AXPopUpButton" { // its menu, only while it is open
		if kids == 0 || mc.typeOf(kids) != mc.tArr() || mc.arrLen(kids) == 0 {
			return
		}
		if m := attr(mc.arrAt(kids, 0), "AXVisibleChildren"); m != 0 {
			open := mc.typeOf(m) == mc.tArr() && mc.arrLen(m) > 0
			mc.release(m)
			if !open {
				return
			}
		}
	}
	if role == "AXTable" || role == "AXOutline" || role == "AXList" {
		for _, n := range []string{"AXVisibleRows", "AXVisibleChildren"} {
			if v := attr(el, n); v != 0 {
				if mc.typeOf(v) == mc.tArr() && mc.arrLen(v) > 0 {
					defer mc.release(v)
					kids = v
					break
				}
				mc.release(v)
			}
		}
	}
	if kids == 0 || mc.typeOf(kids) != mc.tArr() {
		return
	}
	for i := range mc.arrLen(kids) {
		w.take(mc.arrAt(kids, i), depth+1)
	}
}

func screens() []cgRect {
	var ids [8]uint32
	var n uint32
	if mc.displays(8, &ids[0], &n) != 0 {
		return nil
	}
	var out []cgRect
	for i := range n {
		out = append(out, mc.bounds(ids[i]))
	}
	return out
}
func frame(el ref) cgRect {
	var f cgRect
	if p := attr(el, "AXPosition"); p != 0 {
		mc.valGet(p, 1, unsafe.Pointer(&f.X))
		mc.release(p)
	}
	if s := attr(el, "AXSize"); s != 0 {
		mc.valGet(s, 2, unsafe.Pointer(&f.W))
		mc.release(s)
	}
	return f
}

func (m mac) front() (App, int32, error) {
	s, err := script(10*time.Second, running+`return JSON.stringify(o.filter(x=>x.front).concat([{name:"",pid:0}])[0]) }`)
	if err != nil {
		return App{}, 0, err
	}
	var a struct {
		Name string
		Pid  int32
	}
	if err := decode(s, &a); err != nil || a.Pid == 0 {
		return App{}, 0, errors.New("no app is in front")
	}
	return App{Name: a.Name, Front: true}, a.Pid, nil
}

// Front asks the system itself, which takes a moment only. Looking at a scene is much slower.
func (m mac) Front() string {
	if macs() != nil {
		return ""
	}
	if pid := focused(); pid != 0 {
		return fmt.Sprint(pid)
	}
	// An app that is busy doesn't answer that. The system itself knows it too, only slower.
	if _, pid, err := m.front(); err == nil {
		return fmt.Sprint(pid)
	}
	return ""
}
func focused() int32 {
	all := mc.wide()
	defer mc.release(all)
	mc.timeout(all, 1)
	app := attr(all, "AXFocusedApplication")
	if app == 0 {
		return 0
	}
	defer mc.release(app)
	var pid int32
	if mc.pidOf(app, &pid) != 0 {
		return 0
	}
	return pid
}

var asked = map[int32]bool{}

func (m mac) Scene() (Scene, error) {
	if err := macs(); err != nil {
		return Scene{}, err
	}
	a, pid, err := m.front()
	if err != nil {
		return Scene{}, err
	}
	app := mc.appOf(pid)
	defer mc.release(app)
	mc.timeout(app, 2)
	// Browsers and apps made like them describe their pages only when somebody asks for it.
	if !asked[pid] {
		asked[pid] = true
		x, y := mc.setAttr(app, cf("AXManualAccessibility"), mc.yes), mc.setAttr(app, cf("AXEnhancedUserInterface"), mc.yes)
		if x == 0 || y == 0 {
			time.Sleep(600 * time.Millisecond)
		}
	}
	win := attr(app, "AXFocusedWindow")
	if win == 0 {
		win = attr(app, "AXMainWindow")
	}
	all := screens()
	if len(all) == 0 {
		return Scene{}, errors.New("the screen is off or locked")
	}
	d, f := 0, all[0]
	if win != 0 {
		defer mc.release(win)
		f = frame(win)
		best := 0.0
		for i, s := range all {
			if o := max(0, min(f.X+f.W, s.X+s.W)-max(f.X, s.X)) * max(0, min(f.Y+f.H, s.Y+s.H)-max(f.Y, s.Y)); o > best {
				d, best = i, o
			}
		}
	}
	w := &walk{till: time.Now().Add(3 * time.Second), in: all[d], win: f}
	if win != 0 {
		w.take(win, 1)
	}
	if bar := attr(app, "AXMenuBar"); bar != 0 {
		w.win = all[d]
		w.take(bar, 1)
		mc.release(bar)
	}
	title := ""
	if win != 0 {
		if t := attr(win, "AXTitle"); t != 0 {
			title = line(text(t), 160)
			mc.release(t)
		}
	}
	return Scene{App: a.Name, Title: title, Display: d, W: int(all[d].W), H: int(all[d].H), Things: w.out, More: w.more}, nil
}

func (m mac) Origin(d int) (int, int, int, int, error) {
	if err := macs(); err != nil {
		return 0, 0, 0, 0, err
	}
	l := screens()
	if d < 0 || d >= len(l) {
		return 0, 0, 0, 0, errors.New("that display is gone")
	}
	return int(l[d].X), int(l[d].Y), int(l[d].W), int(l[d].H), nil
}
func (m mac) Shot(d int) ([]byte, error) {
	if err := mayLook(); err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp("", "wingman-look-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	p := filepath.Join(dir, "0.jpg")
	if _, err = tool(20*time.Second, "", "/usr/sbin/screencapture", "-x", "-C", "-t", "jpg", "-D", fmt.Sprint(d+1), p); err != nil {
		return nil, err
	}
	_, _ = tool(20*time.Second, "", "/usr/bin/sips", "-Z", "1440", "-s", "formatOptions", "60", p)
	return os.ReadFile(p)
}
func (mac) Cursor() (int, int) {
	if macs() != nil {
		return 0, 0
	}
	e := mc.event(0)
	defer mc.release(e)
	p := mc.location(e)
	return int(p.X), int(p.Y)
}
func send(e ref) { mc.post(0, e); mc.release(e) }
func (mac) Click(x, y int, button string, times int) error {
	p, down, up, b := cgPoint{float64(x), float64(y)}, uint32(1), uint32(2), uint32(0)
	if button == "right" {
		down, up, b = 3, 4, 1
	}
	send(mc.mouse(0, 5, p, 0))
	time.Sleep(40 * time.Millisecond)
	for i := range times {
		for _, k := range []uint32{down, up} {
			e := mc.mouse(0, k, p, b)
			mc.setField(e, 1, int64(i+1))
			send(e)
			time.Sleep(25 * time.Millisecond)
		}
	}
	return nil
}

var macKeys = map[string]uint16{"return": 36, "enter": 36, "tab": 48, "space": 49, "backspace": 51, "delete": 117, "escape": 53, "left": 123, "right": 124, "down": 125, "up": 126, "home": 115, "end": 119, "pageup": 116, "pagedown": 121, "a": 0, "c": 8, "v": 9, "x": 7, "z": 6, "f": 3, "l": 37, "n": 45, "s": 1, "t": 17, "w": 13, "r": 15, "p": 35, "b": 11, "i": 34, "u": 32, "k": 40}

func (mac) Key(name string, with []string) error {
	code, ok := macKeys[name]
	if !ok {
		return errArgs
	}
	var flags uint64
	for _, m := range with {
		flags |= map[string]uint64{"cmd": 1 << 20, "shift": 1 << 17, "alt": 1 << 19}[m]
	}
	for _, down := range []bool{true, false} {
		e := mc.keyEvent(0, code, down)
		mc.setFlags(e, flags)
		send(e)
		time.Sleep(20 * time.Millisecond)
	}
	return nil
}
func (m mac) Type(s string) error {
	for i, part := range strings.Split(s, "\n") {
		if i > 0 { // a new line, not "send"
			if err := m.Key("return", []string{"shift"}); err != nil {
				return err
			}
		}
		u := utf16.Encode([]rune(part))
		for len(u) > 0 {
			n := min(16, len(u))
			if n < len(u) && u[n-1] >= 0xD800 && u[n-1] < 0xDC00 { // never half a letter
				n--
			}
			for _, down := range []bool{true, false} {
				e := mc.keyEvent(0, 0, down)
				mc.setFlags(e, 0)
				mc.setText(e, n, &u[0])
				send(e)
			}
			u = u[n:]
			time.Sleep(12 * time.Millisecond)
		}
	}
	return nil
}
func (mac) Scroll(x, y, right, down int) error {
	send(mc.mouse(0, 5, cgPoint{float64(x), float64(y)}, 0))
	time.Sleep(30 * time.Millisecond)
	for range 6 {
		send(mc.wheel(0, 0, 2, int32(-down/6), int32(-right/6), 0))
		time.Sleep(15 * time.Millisecond)
	}
	return nil
}

// The right Command key. macOS tells the state of a key without any permission, and of the others only how often one was pressed.
func (mac) TalkKey() bool {
	return macs() == nil && (mc.keyDown(0, 54) || mc.keyDown(1, 54) || mc.flagsNow(0)&0x10 != 0) // 0x10: the Command key on the right
}

var pressed uint32

func (mac) OtherKeys() bool {
	n := uint32(0)
	for _, t := range []uint32{1, 3, 10, 25} { // the buttons of the mouse, and keys
		n += mc.counted(0, t)
	}
	was := pressed
	pressed = n
	return n != was || mc.flagsNow(0)&(1<<17|1<<18|1<<19) != 0 // Shift, Control, Option
}
