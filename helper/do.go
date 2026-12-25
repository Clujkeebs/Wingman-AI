package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"regexp"
	"runtime"
	"strings"
	"unicode"
)

// App is something that runs with a window.
type App struct {
	Name  string `json:"name"`
	Title string `json:"title,omitempty"`
	Front bool   `json:"front,omitempty"`
}

// System is what differs between a Mac and Windows.
type System interface {
	Name() string                        // what this computer is called
	Can() []string                       // what works here
	OpenApp(name string) (string, error) // what was really opened
	OpenURL(u string) error
	OpenFile(path string) error
	Apps() ([]App, error)
	Quit(name string) (string, error)
	Bin(path string) error
	Look() ([][]byte, error) // one JPEG for each display
	Volume() (int, bool, error)
	SetVolume(to int, mute bool) error
	Media(what string) error
	Lock() error
	Sleep() error
	Copy(text string) error
	Pasted() (string, error)
	Notify(title, text string) error
}

var always = []string{"open", "installed", "find", "list", "read", "send", "save", "move", "folder", "update"}

func abilities() []string {
	l := append(append([]string{}, always...), sys.Can()...)
	if runtime.GOOS == "darwin" || runtime.GOOS == "windows" {
		l = append(l, "awake")
	}
	if _, ok := sys.(keyed); ok {
		l = append(l, "talkkey")
	}
	return l
}

var errArgs = errors.New("that can't be done like this")
var scheme = regexp.MustCompile(`^(?i)(https?|mailto|tel|sms|facetime|facetime-audio|spotify|music|maps)$`)

// web takes an address that only shows something. Settings, scripts, files and programs have schemes of their own, and none of them is here.
func web(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || len(raw) > 4000 || !scheme.MatchString(u.Scheme) || strings.IndexFunc(raw, func(r rune) bool { return unicode.IsControl(r) || unicode.IsSpace(r) || r == '"' }) >= 0 {
		return "", errors.New("that address isn't opened from here")
	}
	return u.String(), nil
}

// words is a name as a person says it: no control characters, no switches, not a path.
func words(s string) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" || len(s) > 120 || strings.HasPrefix(s, "-") || strings.IndexFunc(s, unicode.IsControl) >= 0 || strings.ContainsAny(s, "/\\\"<>|*?`$;") {
		return "", errArgs
	}
	return s, nil
}

// do does one thing. Everything that isn't here can't be done, whoever asks.
func do(ctx context.Context, c Config, what string, raw json.RawMessage) (any, error) {
	var a struct {
		App, URL, Path, Words, Kind, Folder, Name, Text, Title, To, What string
		Days, Volume, By                                                 int
		Mute, Open, Set, Enter                                           bool
		Points                                                           [][2]int
		Button                                                           string
		Times, X, Y, Most                                                int
		Moves                                                            []Move
		Clear                                                            []string
		With                                                             []string
	}
	if len(raw) > 0 {
		if err := json.Unmarshal(raw, &a); err != nil {
			return nil, errArgs
		}
	}
	switch what {
	case "open":
		switch {
		case a.URL != "":
			u, err := web(a.URL)
			if err != nil {
				return nil, err
			}
			return map[string]string{"opened": u}, sys.OpenURL(u)
		case a.Path != "":
			p, err := mine(a.Path)
			if err != nil {
				return nil, err
			}
			if !shows(p) {
				return nil, errors.New("from here I open documents, pictures, music, films and folders. The rest is opened by you")
			}
			return map[string]string{"opened": short(p)}, sys.OpenFile(p)
		default:
			n, err := words(a.App)
			if err != nil {
				return nil, err
			}
			got, err := sys.OpenApp(n)
			return map[string]string{"opened": got}, err
		}
	case "find":
		return find(ctx, a.Words, a.Kind, a.Days)
	case "list":
		if a.Most < 1 || a.Most > 400 {
			a.Most = 60
		}
		return list(a.Folder, a.Most)
	case "move":
		return move(a.Moves, a.Clear)
	case "folder":
		p, made, err := folderAt(a.Path)
		return map[string]any{"path": short(p), "made": made}, err
	case "installed":
		return map[string]any{"apps": installedNames()}, nil
	case "read":
		p, err := mine(a.Path)
		if err != nil {
			return nil, err
		}
		return read(p)
	case "send":
		p, err := mine(a.Path)
		if err != nil {
			return nil, err
		}
		return upload(ctx, c, a.To, p)
	case "save":
		p, err := download(ctx, c, a.To, a.Name)
		if err != nil {
			return nil, err
		}
		if a.Open && shows(p) {
			_ = sys.OpenFile(p)
		}
		return map[string]string{"path": short(p)}, nil
	case "bin":
		p, err := mine(a.Path)
		if err != nil {
			return nil, err
		}
		if i, err := os.Stat(p); err != nil || i.IsDir() && !paper.MatchString(p) {
			return nil, errors.New("only single files are thrown away from here, never a whole folder")
		}
		return map[string]string{"binned": short(p)}, sys.Bin(p)
	case "apps":
		l, err := sys.Apps()
		return map[string]any{"apps": l}, err
	case "quit":
		n, err := words(a.App)
		if err != nil {
			return nil, err
		}
		got, err := sys.Quit(n)
		return map[string]string{"quit": got}, err
	case "look":
		l, err := sys.Look()
		if err != nil {
			return nil, err
		}
		return map[string]any{"screens": l}, nil // base64 by itself
	case "scene":
		return scene()
	case "shot":
		return shot()
	case "click":
		return nil, click(a.Points, a.Button, a.Times)
	case "type":
		return nil, keys(a.Text, a.Enter)
	case "key":
		return nil, key(a.Name, a.With)
	case "scroll":
		return nil, scroll(a.What, a.X, a.Y)
	case "volume":
		if !a.Set {
			v, m, err := sys.Volume()
			return map[string]any{"volume": v, "mute": m}, err
		}
		v, m, err := sys.Volume()
		if err != nil {
			return nil, err
		}
		if a.By != 0 {
			v, m = v+a.By, false
		} else if a.Volume >= 0 && !a.Mute && a.What != "mute" {
			v, m = a.Volume, false
		}
		if a.What == "mute" {
			m = a.Mute
		}
		v = max(0, min(100, v))
		return map[string]any{"volume": v, "mute": m}, sys.SetVolume(v, m)
	case "media":
		if a.What != "playpause" && a.What != "next" && a.What != "previous" {
			return nil, errArgs
		}
		return nil, sys.Media(a.What)
	case "lock":
		return nil, sys.Lock()
	case "sleep":
		return nil, sys.Sleep()
	case "copy":
		if len(a.Text) > 1<<20 {
			return nil, errArgs
		}
		return nil, sys.Copy(a.Text)
	case "pasted":
		t, err := sys.Pasted()
		if len(t) > 200_000 {
			t = t[:200_000]
		}
		return map[string]string{"text": t}, err
	case "note":
		return nil, sys.Notify(line(a.Title, 80), line(a.Text, 300))
	}
	return nil, errors.New("this computer's Wingman doesn't know that yet")
}

func line(s string, most int) string {
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return ' '
		}
		return r
	}, s)
	if r := []rune(s); len(r) > most {
		s = string(r[:most])
	}
	return s
}
