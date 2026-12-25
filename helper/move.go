package main

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

// Files and folders are put somewhere else or get another name. Nothing is ever written over, nothing private is moved or moved to, and what
// was moved can be moved back: Wingman keeps the list.

// Move is one of them.
type Move struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// Left is one that stayed where it was, and why.
type Left struct {
	Path string `json:"path"`
	Why  string `json:"why"`
}

// fixed are the folders everybody has. What is in them moves, they don't.
func fixed(p string) bool {
	h, err := real(home())
	return err != nil || p == h || filepath.Dir(p) == h || p == drive(h) || filepath.Dir(p) == filepath.Join(h, "Library", "Mobile Documents")
}

// source is the thing itself, not what a link points to.
func source(p string) (string, os.FileInfo, error) {
	p, err := absolute(p)
	if err != nil {
		return "", nil, err
	}
	dir, err := mine(filepath.Dir(p))
	if err != nil {
		return "", nil, err
	}
	at := filepath.Join(dir, filepath.Base(p))
	i, err := os.Lstat(at)
	if err != nil {
		return "", nil, errors.New("it isn't there")
	}
	if !allowed(at) || !plainly(at) {
		return "", nil, errAway
	}
	if !i.IsDir() && !i.Mode().IsRegular() {
		return "", nil, errors.New("it is a link, not a file")
	}
	if i.IsDir() && fixed(at) {
		return "", nil, errors.New("that folder is one every computer has, so it stays")
	}
	return at, i, nil
}

// folderAt gives a folder, with those on the way that weren't there yet.
func folderAt(p string) (string, []string, error) {
	p, err := absolute(p)
	if err != nil {
		return "", nil, err
	}
	var names []string
	at := p
	for {
		if i, err := os.Stat(at); err == nil {
			if !i.IsDir() {
				return "", nil, errors.New("there is a file of that name")
			}
			break
		}
		if up := filepath.Dir(at); up == at || len(names) > 8 {
			return "", nil, errArgs
		} else {
			names, at = append([]string{filepath.Base(at)}, names...), up
		}
	}
	if at, err = mine(at); err != nil {
		return "", nil, err
	}
	var made []string
	for _, n := range names {
		if n = named(n); n == "" {
			return "", made, errArgs
		}
		if at = filepath.Join(at, n); !allowed(at) {
			return "", made, errAway
		}
		if err := os.Mkdir(at, 0o755); err != nil && !errors.Is(err, fs.ErrExist) {
			return "", made, refused(err)
		}
		made = append(made, short(at))
	}
	return at, made, nil
}

// named is a name as this system takes it. Never a hidden one. What a Mac allows stays as it is: a file goes back under the name it had.
func named(n string) string {
	if runtime.GOOS == "windows" {
		n = strings.TrimRight(notInNames.ReplaceAllString(n, " "), " .")
	}
	n = strings.Map(func(r rune) rune {
		if r < 32 || r == '/' {
			return ' '
		}
		return r
	}, n)
	if strings.TrimSpace(n) == "" || len(n) > 250 || strings.HasPrefix(strings.TrimSpace(n), ".") {
		return ""
	}
	return n
}

func refused(err error) error {
	if errors.Is(err, fs.ErrPermission) {
		return errors.New("this computer doesn't let me change that. On a Mac, allow it in System Settings, Privacy & Security, Files and Folders")
	}
	if strings.Contains(err.Error(), "cross-device") || strings.Contains(err.Error(), "different disk") {
		return errors.New("that is on another disk")
	}
	return errors.New("it couldn't be moved. It may be open in an app")
}

func one(m Move) (string, []string, error) {
	from, i, err := source(m.From)
	if err != nil {
		return "", nil, err
	}
	to, err := absolute(m.To)
	if err != nil {
		return "", nil, err
	}
	dir, name := filepath.Dir(to), filepath.Base(to)
	// A folder that is there, or one written with a slash at its end, is where it goes. Anything else is its new name.
	if t, err := os.Stat(to); strings.HasSuffix(m.To, "/") || strings.HasSuffix(m.To, `\`) || err == nil && t.IsDir() && !os.SameFile(t, i) {
		dir, name = to, filepath.Base(from)
	}
	if name == filepath.Base(from) { // it keeps its name, whatever that is
	} else if name = named(name); name == "" {
		return "", nil, errArgs
	}
	// Its ending says what it is, so that stays.
	if e := filepath.Ext(from); !i.IsDir() && !strings.EqualFold(filepath.Ext(name), e) {
		name += e
	}
	if d, err := filepath.Rel(from, dir); i.IsDir() && err == nil && d != ".." && !strings.HasPrefix(d, ".."+string(os.PathSeparator)) {
		return "", nil, errors.New("a folder can't go into itself")
	}
	dir, made, err := folderAt(dir)
	if err != nil {
		return "", made, err
	}
	e := filepath.Ext(name)
	if i.IsDir() {
		e = ""
	}
	stem := strings.TrimSuffix(name, e)
	for n := 1; n < 500; n++ {
		at := filepath.Join(dir, name)
		if n > 1 {
			at = filepath.Join(dir, fmt.Sprintf("%s %d%s", stem, n, e))
		}
		if at == from {
			return "", made, errors.New("it is there already")
		}
		if !allowed(at) {
			return "", made, errAway
		}
		if t, err := os.Lstat(at); err == nil && !os.SameFile(t, i) { // only big and small letters differ: the same one
			continue
		}
		if err := os.Rename(from, at); err != nil {
			return "", made, refused(err)
		}
		return at, made, nil
	}
	return "", made, errors.New("there are too many of that name")
}

// move does them one after the other. What can't be moved stays and is named.
func move(l []Move, clear []string) (any, error) {
	if len(l) == 0 && len(clear) == 0 || len(l) > 500 || len(clear) > 500 {
		return nil, errArgs
	}
	moved, left, made := []Move{}, []Left{}, []string{}
	for _, m := range l {
		from, _ := absolute(m.From)
		at, new, err := one(m)
		if made = append(made, new...); err != nil {
			left = append(left, Left{m.From, err.Error()})
			continue
		}
		moved = append(moved, Move{short(from), short(at)})
	}
	cleared := []string{}
	// Folders that were made for it before go again, when nothing is in them any more.
	for i := len(clear) - 1; i >= 0; i-- {
		if p, err := mine(clear[i]); err == nil && !fixed(p) {
			if d, err := os.ReadDir(p); err == nil && len(d) == 1 && d[0].Name() == ".DS_Store" {
				_ = os.Remove(filepath.Join(p, ".DS_Store"))
			}
			if os.Remove(p) == nil { // never one with something in it
				cleared = append(cleared, clear[i])
			}
		}
	}
	return map[string]any{"moved": moved, "left": left, "made": made, "cleared": cleared}, nil
}
