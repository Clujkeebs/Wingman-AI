package main

import (
	"context"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

func onAC() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	b, err := exec.CommandContext(ctx, "/usr/bin/pmset", "-g", "batt").Output()
	return err == nil && strings.Contains(string(b), "'AC Power'")
}
func inhibitSleep(ctx context.Context, until time.Time) (func(), bool) {
	c := exec.CommandContext(ctx, "/usr/bin/caffeinate", "-s", "-t", strconv.Itoa(1+int(time.Until(until).Seconds())))
	if c.Start() != nil {
		return nil, false
	}
	return func() { _ = c.Process.Kill(); _ = c.Wait() }, true
}
