package main

import (
	"fmt"
	"time"

	"github.com/ebitengine/purego"
)

// diagnose tells apart: events that aren't allowed, and events that go somewhere else.
func diagnose() string {
	lib, _ := purego.Dlopen("/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices", purego.RTLD_NOW)
	var may func() bool
	purego.RegisterLibFunc(&may, lib, "CGPreflightPostEventAccess")
	out := fmt.Sprintf("may post: %v; ", may())
	was, _ := sys.Pasted()
	for _, tap := range []uint32{0, 1, 2} {
		for _, k := range []uint16{0, 8} {
			for _, down := range []bool{true, false} {
				e := mc.keyEvent(0, k, down)
				mc.setFlags(e, 1<<20)
				mc.post(tap, e)
				mc.release(e)
				time.Sleep(30 * time.Millisecond)
			}
			time.Sleep(300 * time.Millisecond)
		}
		now, _ := sys.Pasted()
		out += fmt.Sprintf("tap %d copies: %v %q; ", tap, now != was, line(now, 80))
	}
	s, _ := tool(10*time.Second, "", "/usr/bin/osascript", "-e", `tell application "System Events" to keystroke "a" using command down`, "-e", `delay 0.3`, "-e", `tell application "System Events" to keystroke "c" using command down`, "-e", `delay 0.3`)
	now, _ := sys.Pasted()
	return out + fmt.Sprintf("System Events (%s) copies: %q", s, line(now, 80))
}

// holdKey presses the key for talking the way a keyboard does, or another one.
func holdKey(other, down bool) {
	code := uint16(54)
	if other {
		code = 3
	}
	e := mc.keyEvent(0, code, down)
	if down && !other {
		mc.setFlags(e, 1<<20|0x10)
	}
	send(e)
}
