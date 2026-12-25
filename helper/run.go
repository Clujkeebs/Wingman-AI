package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os/exec"
	"regexp"
	"strings"
	"time"
)

// tool runs one of the system's own programs. What it gets are single arguments and never a line for a shell.
func tool(limit time.Duration, in string, name string, args ...string) (string, error) {
	ctx, stop := context.WithTimeout(context.Background(), limit)
	defer stop()
	c := exec.CommandContext(ctx, name, args...)
	hide(c)
	if in != "" {
		c.Stdin = strings.NewReader(in)
	}
	var out, bad bytes.Buffer
	c.Stdout, c.Stderr = &out, &bad
	c.WaitDelay = time.Second
	if err := c.Run(); err != nil {
		if ctx.Err() != nil {
			return "", errors.New("the computer took too long. It may be asking for permission: look at its screen")
		}
		s := strings.TrimSpace(bad.String())
		if s == "" {
			s = err.Error()
		}
		return out.String(), errors.New(line(s, 200))
	}
	return strings.TrimRight(out.String(), "\r\n"), nil
}

// maker is who made it. "The tab in Safari" is no name of Safari, but "Google Sheets" is one of Sheets.
var maker = regexp.MustCompile(`^(google|microsoft|ms|adobe|apple|the|my) `)

// closest finds the name that was meant among those that are there: "chrome" is Google Chrome, and "word" is Microsoft Word.
func closest(said string, there []string) string {
	want := flat(strings.TrimSuffix(strings.ToLower(said), " app"))
	if want == "" {
		return ""
	}
	best, score := "", 0
	for _, n := range there {
		f, s := flat(n), 0
		switch {
		case f == want || strings.ReplaceAll(f, " ", "") == strings.ReplaceAll(want, " ", ""):
			s = 1000
		case strings.HasSuffix(f, " "+want): // Microsoft Word, Google Chrome
			s = 600
		case strings.HasPrefix(f, want+" "):
			s = 500
		case strings.Contains(" "+f+" ", " "+want+" "):
			s = 400
		case len(want) > 3 && strings.HasPrefix(f, want):
			s = 300
		case maker.MatchString(want) && maker.ReplaceAllString(want, "") == f: // they say Google Sheets, and here it is Sheets
			s = 250
		}
		if s > 0 {
			s -= min(200, len(f)-len(want)) // the shortest that fits
		}
		if s > score {
			best, score = n, s
		}
	}
	return best
}

func decode(s string, to any) error { return json.Unmarshal([]byte(s), to) }
