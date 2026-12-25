//go:build !darwin

package main

import "time"

func script(time.Duration, string, ...string) (string, error) { return "", nil }

func diagnose() string { return "" }
