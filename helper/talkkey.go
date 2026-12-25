package main

import (
	"context"
	"time"
)

// The key that is held to talk, in whatever app they are: the right Command key on a Mac, the right Ctrl key on a PC. Only this one key is
// looked at. Of all others nothing is known but that one was pressed, because then it was a shortcut and nobody wants to talk.

type keyed interface {
	TalkKey() bool   // is it down
	OtherKeys() bool // was any other key or mouse button pressed since this was last asked
}

const (
	held4 = 350 * time.Millisecond // shorter than that is a slip
	most4 = 2 * time.Minute
)

// watchKey says "down", "up", or "cancel" when another key came in between.
func watchKey(ctx context.Context, k keyed, tick time.Duration, say func(string)) {
	t := time.NewTicker(tick)
	defer t.Stop()
	var since time.Time
	talking, spoiled := false, false
	for {
		select {
		case <-ctx.Done():
			if talking {
				say("cancel")
			}
			return
		case <-t.C:
		}
		down := k.TalkKey()
		if !down {
			if talking {
				say("up")
			}
			since, talking, spoiled = time.Time{}, false, false
			continue
		}
		if spoiled {
			continue
		}
		if since.IsZero() {
			since = time.Now()
			k.OtherKeys() // what was pressed before doesn't count
			continue
		}
		switch held := time.Since(since); {
		case k.OtherKeys():
			if talking {
				say("cancel")
			}
			talking, spoiled = false, true
		case talking && held > most4:
			say("up")
			talking, spoiled = false, true
		case !talking && held >= held4:
			talking = true
			say("down")
		}
	}
}
