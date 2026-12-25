package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

// Linux can open things and hand over files. Nothing more has been made for it yet.
type linux struct{}

var sys System = linux{}
var notHere = errors.New("that doesn't work on Linux yet")

func hide(*exec.Cmd) {}
func attach()        {}

func (linux) Name() string {
	n, _ := os.Hostname()
	if n == "" {
		n = "Linux"
	}
	return line(n, 60)
}
func (linux) Can() []string { return []string{"note"} }
func (linux) OpenApp(name string) (string, error) {
	return "", errors.New("apps can't be opened by name on Linux yet")
}
func show(what string) error              { _, err := tool(15*time.Second, "", "xdg-open", what); return err }
func (linux) OpenURL(u string) error      { return show(u) }
func (linux) OpenFile(p string) error     { return show(p) }
func (linux) Apps() ([]App, error)        { return nil, notHere }
func (linux) Quit(string) (string, error) { return "", notHere }
func (linux) Bin(string) error            { return notHere }
func (linux) Look() ([][]byte, error)     { return nil, notHere }
func (linux) Volume() (int, bool, error)  { return 0, false, notHere }
func (linux) SetVolume(int, bool) error   { return notHere }
func (linux) Media(string) error          { return notHere }
func (linux) Lock() error                 { return notHere }
func (linux) Sleep() error                { return notHere }
func (linux) Copy(string) error           { return notHere }
func (linux) Pasted() (string, error)     { return "", notHere }
func (linux) Notify(title, text string) error {
	_, err := tool(10*time.Second, "", "notify-send", "--", title, text)
	return err
}
func fromElsewhere(string) {}

func startAtLogin(on bool) error {
	at := filepath.Join(home(), ".config", "autostart", "wingman-computer.desktop")
	if !on {
		_ = os.Remove(at)
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(at), 0o755); err != nil {
		return err
	}
	return os.WriteFile(at, []byte("[Desktop Entry]\nType=Application\nName=Wingman\nExec=\""+exe+"\" run\n"), 0o644)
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
func installedNames() []string { return nil }

func place(name string) string     { return filepath.Join(home(), name) }
func concealed(i os.FileInfo) bool { return false }
