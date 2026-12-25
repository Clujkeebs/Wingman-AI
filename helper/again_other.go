//go:build !windows

package main

import (
	"os"
	"syscall"
)

// again turns this process into the new version. Its lock and its connection end with the old one.
func again(exe string) { _ = syscall.Exec(exe, []string{exe, "run"}, os.Environ()) }
