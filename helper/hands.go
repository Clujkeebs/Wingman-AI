package main

import (
	"errors"
	"math"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Thing is one control on the screen, as the system describes it to a screen reader.
type Thing struct {
	Kind  string `json:"kind"`
	Text  string `json:"text,omitempty"`
	Value string `json:"value,omitempty"`
	X     int    `json:"x"`
	Y     int    `json:"y"`
	W     int    `json:"w"`
	H     int    `json:"h"`
	Depth int    `json:"depth,omitempty"`
	Focus bool   `json:"focus,omitempty"`
}

// Scene is the app in front and what can be used in it. Places are counted from the corner of the display it is on.
type Scene struct {
	App     string  `json:"app"`
	Title   string  `json:"title,omitempty"`
	Display int     `json:"display"`
	W       int     `json:"w"`
	H       int     `json:"h"`
	Things  []Thing `json:"things"`
	More    bool    `json:"more,omitempty"`
}

// Screen is what the mouse, the keys and the eyes of a system can do.
type Screen interface {
	MayControl(ask bool) error
	Scene() (Scene, error)
	Front() string // which program is in front, "" when that can't be told
	Shot(display int) ([]byte, error)
	Click(x, y int, button string, times int) error // on the whole desk of displays
	Cursor() (int, int)
	Origin(display int) (x, y, w, h int, err error)
	Type(text string) error
	Key(name string, with []string) error
	Scroll(x, y, right, down int) error
}

// Where nothing is typed or clicked, whoever asks: what runs commands, and what keeps passwords.
var closed = regexp.MustCompile(`(?i)^(terminal|iterm2?|warp|ghostty|alacritty|kitty|hyper|wezterm.*|tabby|console|script editor|automator|shortcuts|keychain access|passwords|1password.*|bitwarden|lastpass|dashlane|keeper.*|keepass.*|proton pass|enpass|windows terminal|windowsterminal|command prompt|cmd|windows powershell.*|powershell.*|pwsh|conhost|openconsole|registry editor|regedit|run|mmc|task scheduler|credential manager|git bash|mintty|ubuntu|debian|wsl.*)$`)

var hand struct {
	sync.Mutex
	display int
	app     string
	front   string
	x, y    int // where the mouse was left
	at      time.Time
}

var errTaken = errors.New("you are using the mouse yourself, so I stopped")
var errFront = errors.New("another app came to the front, so I stopped")

func screen() (Screen, error) {
	s, ok := sys.(Screen)
	if !ok {
		return nil, errors.New("that doesn't work on this computer yet")
	}
	return s, nil
}

func scene() (any, error) {
	s, err := screen()
	if err != nil {
		return nil, err
	}
	if err := s.MayControl(true); err != nil {
		return nil, err
	}
	// What is described and what is in front have to be the same program: it is where the next key goes.
	var v Scene
	var err2 error
	front := s.Front()
	for range 3 {
		if v, err2 = s.Scene(); err2 != nil {
			return nil, err2
		}
		now := s.Front()
		if now == front {
			break
		}
		front = now
	}
	hand.Lock()
	hand.display, hand.app, hand.front = v.Display, v.App, front
	hand.Unlock()
	if closed.MatchString(v.App) { // named, but not described
		v.Things = nil
		v.Title = ""
	}
	return v, nil
}

func shot() (any, error) {
	s, err := screen()
	if err != nil {
		return nil, err
	}
	hand.Lock()
	d, app := hand.display, hand.app
	hand.Unlock()
	if closed.MatchString(app) {
		return nil, errors.New(app + " is one of the apps I don't look into while I work")
	}
	b, err := s.Shot(d)
	return map[string]any{"picture": b}, err
}

// ready says whether something may be done now, and that the mouse is still where it was left.
func ready(s Screen) error {
	if err := s.MayControl(true); err != nil {
		return err
	}
	if hand.app == "" { // this program has started anew, or it was another computer that was looked at
		return errors.New("I haven't looked at this screen yet, so I did nothing")
	}
	if closed.MatchString(hand.app) {
		return errors.New(hand.app + " is one of the apps I don't type or click in")
	}
	// They may have gone to another window since it was looked at. Nothing meant for one app goes to another.
	if f := s.Front(); f != "" && hand.front != "" && f != hand.front {
		return errFront
	}
	if x, y := s.Cursor(); time.Since(hand.at) < 20*time.Second && math.Hypot(float64(x-hand.x), float64(y-hand.y)) > 24 {
		hand.at = time.Time{}
		return errTaken
	}
	return nil
}
func left(s Screen) { hand.x, hand.y = s.Cursor(); hand.at = time.Now() }

func click(points [][2]int, button string, times int) error {
	s, err := screen()
	if err != nil {
		return err
	}
	hand.Lock()
	defer hand.Unlock()
	if err := ready(s); err != nil {
		return err
	}
	if button != "" && button != "right" || times < 0 || times > 2 || len(points) == 0 || len(points) > 12 {
		return errArgs
	}
	ox, oy, w, h, err := s.Origin(hand.display)
	if err != nil {
		return err
	}
	defer left(s)
	for i, p := range points {
		if p[0] < 0 || p[1] < 0 || p[0] >= w || p[1] >= h {
			return errors.New("that place isn't on the screen")
		}
		if i > 0 {
			time.Sleep(60 * time.Millisecond)
		}
		if err := s.Click(ox+p[0], oy+p[1], button, max(1, times)); err != nil {
			return err
		}
	}
	return nil
}

func keys(text string, enter bool) error {
	s, err := screen()
	if err != nil {
		return err
	}
	hand.Lock()
	defer hand.Unlock()
	if err := ready(s); err != nil {
		return err
	}
	if len(text) > 20_000 {
		return errArgs
	}
	defer left(s)
	if text != "" {
		// A line break in a text could send it. Return is asked for by itself.
		if err := s.Type(strings.Map(func(r rune) rune {
			if r == '\r' || r != '\n' && r != '\t' && (r < 32 || r == 127) {
				return -1
			}
			return r
		}, text)); err != nil {
			return err
		}
	}
	if enter {
		return s.Key("return", nil)
	}
	return nil
}

// Keys that may be pressed, by name. Nothing here starts a program or leaves the app by itself.
var pressable = regexp.MustCompile(`^(return|tab|escape|backspace|delete|up|down|left|right|home|end|pageup|pagedown|space|a|c|v|x|z|f|l|n|s|t|w|r|p|b|i|u|k|enter)$`)
var held = regexp.MustCompile(`^(cmd|shift|alt)$`) // cmd is Command on a Mac and Ctrl on a PC

func key(name string, with []string) error {
	s, err := screen()
	if err != nil {
		return err
	}
	hand.Lock()
	defer hand.Unlock()
	if err := ready(s); err != nil {
		return err
	}
	if !pressable.MatchString(name) || len(with) > 2 || len(name) == 1 && len(with) == 0 || name == "space" && len(with) > 0 || name == "tab" && len(with) > 0 && with[0] != "shift" { // the search that starts programs, and other apps
		return errArgs
	}
	for _, m := range with {
		if !held.MatchString(m) {
			return errArgs
		}
	}
	defer left(s)
	return s.Key(name, with)
}

func scroll(way string, x, y int) error {
	s, err := screen()
	if err != nil {
		return err
	}
	hand.Lock()
	defer hand.Unlock()
	if err := ready(s); err != nil {
		return err
	}
	ox, oy, w, h, err := s.Origin(hand.display)
	if err != nil {
		return err
	}
	if x <= 0 || y <= 0 || x >= w || y >= h {
		x, y = w/2, h/2
	}
	d := map[string][2]int{"down": {0, 1}, "up": {0, -1}, "right": {1, 0}, "left": {-1, 0}}
	v, ok := d[way]
	if !ok {
		return errArgs
	}
	defer left(s)
	return s.Scroll(ox+x, oy+y, v[0]*w*2/3, v[1]*h*2/3)
}
