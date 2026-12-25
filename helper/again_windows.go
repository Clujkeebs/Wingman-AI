package main

import (
	"os"
	"os/exec"
)

func again(exe string) {
	c := exec.Command(exe, "run", "after")
	hide(c)
	c.SysProcAttr.CreationFlags = 0x8 | 0x200
	_ = c.Start()
	os.Exit(0)
}

func host()                   { run() }
func home0(exe string) string { return exe }
