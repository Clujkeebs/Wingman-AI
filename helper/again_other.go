//go:build !windows

package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
)

const another = 75 // what the version inside says when a newer one lies there

// host is what the system starts. On a Mac it stays the program that was allowed to see the screen and use the mouse, because the Mac gives such a
// permission to one exact file: every version after the first runs inside it. Elsewhere the new version simply takes the place of the old.
func host() {
	if runtime.GOOS != "darwin" || os.Getenv("WINGMAN_INSIDE") != "" {
		run()
		return
	}
	for {
		in := filepath.Join(ownDir(), "newer")
		if !newerThan(in) {
			run() // comes back when it is over, or when a newer version lies there
			if newer == "" {
				return
			}
			newer = ""
			continue
		}
		c := exec.Command(in, "run")
		c.Env = append(os.Environ(), "WINGMAN_INSIDE=1")
		c.Stdout, c.Stderr = os.Stdout, os.Stderr
		err := c.Run()
		var e *exec.ExitError
		if errors.As(err, &e) && e.ExitCode() == another {
			continue
		}
		if err != nil && !errors.As(err, &e) { // it doesn't start: without it, then
			_ = os.Remove(in)
			continue
		}
		if e != nil {
			os.Exit(1) // the system starts it again
		}
		return
	}
}

// newerThan says whether that file is a later version than this one.
func newerThan(p string) bool {
	if _, err := os.Stat(p); err != nil {
		return false
	}
	v, err := tool(10*time.Second, "", p, "version")
	a, e1 := strconv.Atoi(strings.TrimSpace(v))
	b, _ := strconv.Atoi(Version)
	return err == nil && e1 == nil && a > b
}

// home0 is where a new version is put.
func home0(exe string) string {
	if runtime.GOOS == "darwin" {
		return filepath.Join(ownDir(), "newer")
	}
	return exe
}

// again hands over to the new version. The lock and the connection end with the old one.
func again(exe string) {
	if runtime.GOOS == "darwin" {
		if os.Getenv("WINGMAN_INSIDE") != "" {
			os.Exit(another)
		}
		return // back to host, which sees it
	}
	_ = syscall.Exec(exe, []string{exe, "run"}, os.Environ())
}
