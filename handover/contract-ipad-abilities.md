# What the app can do for the brain without the screen (added to DeviceTools.can and run(_:_:))

"alarm"    { do: "set", title, at: ISO time, repeat?: ["mon","tue",...] } -> { id }         real alarms with Apple's AlarmKit, iOS 26 and later; the word is
           { do: "list" } -> [{ id, title, at, repeat }]    { do: "cancel", id } -> "ok"     only in `can` where AlarmKit is there
"music"    { do: "play", what: "words", kind?: "song"|"album"|"artist"|"playlist", shuffle?: bool } -> { playing, by, from: "library"|"Apple Music" }
           { do: "now" } -> { title, by } | {}     { do: "next" } | { do: "back" } -> "ok"
"shortcut" { name, input?: text } -> { how: "ran", result?: text } | { how: "waits" }       a shortcut of theirs, by its name
"screen"   { do: "look" } -> { image: base64 JPEG (long side at most 1400, at most 350 KB), w, h, at: ms }      only while they share their screen
           { do: "state" } -> { on: bool }     { do: "ask" } -> "shown" (the button to start sharing is in front of them)
The app also says { type: "sharing", on: bool } over its socket when sharing starts or ends (next to "hello").
