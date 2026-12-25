package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// Where new versions of this program come from. The server can say that there is one, but not where to get it.
var releases = "https://github.com/Clujkeebs/Wingman-AI/releases/download/computers-latest/"

// newer is the new version once it lies in place. run starts it when the line is closed.
var newer string

func fileName() string {
	n := "wingman-" + runtime.GOOS + "-" + runtime.GOARCH
	if runtime.GOOS == "windows" {
		n += ".exe"
	}
	return n
}

func get(ctx context.Context, u string, limit int64) ([]byte, error) {
	r, err := http.NewRequestWithContext(ctx, "GET", u, nil)
	if err != nil {
		return nil, err
	}
	// GitHub hands its files out from a second address of its own.
	c := &http.Client{CheckRedirect: func(q *http.Request, via []*http.Request) error {
		if len(via) > 5 || q.URL.Scheme != "https" || !strings.HasSuffix(q.URL.Hostname(), ".githubusercontent.com") && q.URL.Hostname() != "github.com" {
			return errors.New("the new version isn't there")
		}
		return nil
	}}
	a, err := c.Do(r)
	if err != nil {
		return nil, err
	}
	defer a.Body.Close()
	if a.StatusCode != 200 {
		return nil, errors.New("the new version isn't there")
	}
	b, err := io.ReadAll(io.LimitReader(a.Body, limit+1))
	if err == nil && int64(len(b)) > limit {
		err = errors.New("the new version is too large")
	}
	return b, err
}

// update puts the new version in the place of this one and starts it.
func update(ctx context.Context) error {
	ctx, stop := context.WithTimeout(ctx, 3*time.Minute)
	defer stop()
	sums, err := get(ctx, releases+"sums.txt", 1<<16)
	if err != nil {
		return err
	}
	want := ""
	for _, l := range strings.Split(string(sums), "\n") {
		if f := strings.Fields(l); len(f) == 2 && strings.TrimPrefix(f[1], "*") == fileName() {
			want = f[0]
		}
	}
	if len(want) != 64 {
		return errors.New("there is no version for this computer")
	}
	b, err := get(ctx, releases+fileName(), 64<<20)
	if err != nil {
		return err
	}
	if h := sha256.Sum256(b); hex.EncodeToString(h[:]) != want {
		return errors.New("the new version didn't arrive whole")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if exe, err = filepath.EvalSymlinks(exe); err != nil {
		return err
	}
	if old, err := os.ReadFile(exe); err == nil && sha256.Sum256(old) == sha256.Sum256(b) {
		return errors.New("this is the newest version")
	}
	exe = home0(exe)
	next, was := exe+".new", exe+".old"
	if err := os.WriteFile(next, b, 0o755); err != nil {
		return err
	}
	t, done := context.WithTimeout(ctx, 15*time.Second)
	defer done()
	c := exec.CommandContext(t, next, "version") // does it start at all?
	hide(c)
	if err := c.Run(); err != nil {
		_ = os.Remove(next)
		return errors.New("the new version doesn't start here")
	}
	_ = os.Remove(was)
	if err := os.Rename(exe, was); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := os.Rename(next, exe); err != nil {
		_ = os.Rename(was, exe)
		return err
	}
	newer = exe
	return nil
}
