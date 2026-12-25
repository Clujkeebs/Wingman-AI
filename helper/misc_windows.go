package main

import (
	"encoding/base64"
	"runtime"
)

func b64(s string) string { return base64.StdEncoding.EncodeToString([]byte(s)) }
func lockThread()         { runtime.LockOSThread() }
