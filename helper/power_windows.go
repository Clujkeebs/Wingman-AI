package main

import (
	"context"
	"runtime"
	"time"
	"unsafe"
)

func onAC() bool {
	var state [3]uint32
	ok, _, _ := kernel32.NewProc("GetSystemPowerStatus").Call(uintptr(unsafe.Pointer(&state)))
	return ok != 0 && state[0]&255 == 1
}
func inhibitSleep(_ context.Context, _ time.Time) (func(), bool) {
	// The execution state belongs to the calling thread. Leave the display alone.
	runtime.LockOSThread()
	change := kernel32.NewProc("SetThreadExecutionState")
	ok, _, _ := change.Call(0x80000001)
	if ok == 0 {
		runtime.UnlockOSThread()
		return nil, false
	}
	return func() { change.Call(0x80000000); runtime.UnlockOSThread() }, true
}
