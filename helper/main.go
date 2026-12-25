// Wingman on a Mac or PC: a small program that lets their Wingman open things, find files, hear about what is open and look at the screen here.
// It connects outward to their own server and to nothing else, with a key that opens only this. What it can do is what this folder says and
// no more: it runs no commands, throws nothing away for good and doesn't go near keys and passwords, whoever asks.
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// Version is set when it is built.
var Version = "0"

//go:embed LICENSES.txt
var licenses string

// Config is what it keeps, in a file only this person can read.
type Config struct {
	Server string `json:"server"`
	Key    string `json:"key"`
	Name   string `json:"name"`
}

func home() string { h, _ := os.UserHomeDir(); return h }
func ownDir() string {
	if d := os.Getenv("WINGMAN_COMPUTER_DIR"); d != "" {
		return d
	}
	return filepath.Join(home(), ".wingman")
}
func configPath() string { return filepath.Join(ownDir(), "computer.json") }

func load() (Config, error) {
	var c Config
	b, err := os.ReadFile(configPath())
	if err != nil {
		return c, err
	}
	if err = json.Unmarshal(b, &c); err == nil && (c.Key == "" || c.Server == "") {
		err = errors.New("not connected yet")
	}
	return c, err
}
func save(c Config) error {
	if err := os.MkdirAll(ownDir(), 0o700); err != nil {
		return err
	}
	b, _ := json.Marshal(c)
	return os.WriteFile(configPath(), b, 0o600)
}

// server takes only https, and plain http to this very computer for trying things out.
func server(s string) (string, error) {
	u, err := url.Parse(strings.TrimRight(s, "/"))
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Path != "" {
		return "", errors.New("that is not the address of a Wingman server")
	}
	if u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost")) {
		return "", errors.New("the address has to begin with https")
	}
	return u.String(), nil
}

// join exchanges the ticket of the line they pasted for a key. A ticket works once.
func join(at, ticket string) error {
	s, err := server(at)
	if err != nil {
		return err
	}
	name := sys.Name()
	body, _ := json.Marshal(map[string]string{"ticket": ticket, "name": name, "os": runtime.GOOS})
	r, err := http.Post(s+"/door/helper", "application/json", strings.NewReader(string(body)))
	if err != nil {
		return errors.New("your Wingman server can't be reached. Check the internet connection")
	}
	defer r.Body.Close()
	var a struct{ Key, Error string }
	_ = json.NewDecoder(io.LimitReader(r.Body, 1<<16)).Decode(&a)
	if r.StatusCode != 200 || a.Key == "" {
		if a.Error == "" {
			a.Error = "that didn't work"
		}
		return errors.New(a.Error)
	}
	return save(Config{Server: s, Key: a.Key, Name: name})
}

func say(s string) { fmt.Println(s) }

func main() {
	attach()
	arg := func(i int) string {
		if len(os.Args) > i {
			return os.Args[i]
		}
		return ""
	}
	switch arg(1) {
	case "join":
		if err := join(arg(2), arg(3)); err != nil {
			say("Not connected: " + err.Error() + ".")
			os.Exit(1)
		}
		if err := startAtLogin(true); err != nil {
			say("It works now, but it can't start by itself when you sign in: " + err.Error())
		}
		say("Wingman can use this computer now. You can close this window.")
	case "run":
		run()
	case "off":
		_ = startAtLogin(false)
		if c, err := load(); err == nil {
			leave(c)
		}
		_ = os.Remove(configPath())
		say("Wingman can't use this computer any more.")
	case "version":
		say(Version)
	case "licenses":
		say(licenses)
	default:
		say("Wingman on this computer, version " + Version + "\n\n  run      connect (this happens by itself when you sign in)\n  off      disconnect for good and stop starting by itself\n  version\n  licenses")
	}
}

func run() {
	free, err := onlyOne()
	for i := 0; err != nil && i < 40 && len(os.Args) > 2; i++ { // started by the version before, which is just about to end
		time.Sleep(250 * time.Millisecond)
		free, err = onlyOne()
	}
	if err != nil {
		say("Wingman is already running here.")
		return
	}
	defer free()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	wait := time.Second
	for ctx.Err() == nil {
		c, err := load()
		if err != nil {
			return // taken off
		}
		began := time.Now()
		err = connect(ctx, c)
		if errors.Is(err, errSignedOut) {
			_ = os.Remove(configPath())
			_ = startAtLogin(false)
			return
		}
		if errors.Is(err, errRestart) {
			free()
			again(newer) // the new version takes over
			return
		}
		if time.Since(began) > time.Minute {
			wait = time.Second
		}
		select {
		case <-ctx.Done():
		case <-time.After(wait):
		}
		if wait < time.Minute {
			wait *= 2
		}
	}
}

func leave(c Config) {
	r, err := http.NewRequest("DELETE", c.Server+"/door/helper", nil)
	if err != nil {
		return
	}
	r.Header.Set("Authorization", "Door "+c.Key)
	if a, err := http.DefaultClient.Do(r); err == nil {
		a.Body.Close()
	}
}
