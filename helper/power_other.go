//go:build !darwin && !windows

package main

import (
	"context"
	"time"
)

func onAC() bool                                             { return false }
func inhibitSleep(context.Context, time.Time) (func(), bool) { return nil, false }
