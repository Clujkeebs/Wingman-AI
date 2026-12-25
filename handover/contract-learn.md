# Feedback, what is learned from it, and the owner's page: what the brain tells the apps

Everything is additive. A brain that doesn't know an address answers 404: leave that part out. A guest's key works for `/v1/feedback*` and
`/v1/learning*` as for everything else and reaches only their own. Errors are `{ error }` in words to show. How it all goes together: `docs/FEEDBACK.md`.

## Under an answer: "Good" and "Not good"
Small, among Copy and Read aloud, under the newest answer of Wingman and under the last thing an agent said when it isn't working. Never a pop-up. Not
under answers with `lane: "memory"`.

POST /v1/feedback { which, good, … } -> { id, say, redo? }        404: that answer is gone
  which is one of
    { task: 812 }                                  an answer of Wingman: `id` in /v1/turns, `task` in the events
    { agent: "scout", msg: 4410 }                  what an agent said: `id` in its messages
    { said: "turn the volume up", did: {"do":"dial","what":"volume","to":"up"} }        an answer of Winglet that never went to the server
  good: true | false | null                        null takes it back
  with good: false, all of it optional
    why: ["wrong"|"long"|"undone"|"other"|"slow"]        "It's wrong", "Too long", "Didn't do it", "Not what I asked", "Slow"
    words: "only the best one"                     one line, at most 500
    right: "It opens at 10"                        what would have been right. When "It's wrong" is tapped the line asks for this ("What would have been right?")
    fix: true                                      do it again. An agent begins at once. For an answer of Wingman `redo` comes back:
                                                   send exactly that as what they say, with POST /v1/say, so that it stands in the talk
`say` is one short sentence for the place where such notes appear. The same answer has one mark: sending again changes it.

  POST {"task":812,"good":false,"why":["long"],"words":"only the best one","fix":true}
  ->   {"id":31,"say":"Noted. Shorter from now on.","redo":"That’s too long. Make it shorter. only the best one"}

GET /v1/feedback?tasks=812,813&msgs=4410 -> { tasks: { "812": { good: false, why: ["long"], words } }, msgs: {} }        what was tapped, also elsewhere
DELETE /v1/feedback/31 -> { ok: true }             gone, with the rule it became

## A question, seldom
GET /v1/feedback/ask -> { ask: null } or { ask: { id, text: "Did Scout get that right?", agent: "scout", name: "Scout", msg: 4410|null } }
Look when the talk comes into sight, at most once a minute. One line above the field to type in, never a notification, never spoken. The brain decides how
seldom. Three words beside it: "Yes", "Not quite" (opens the taps for { agent, msg }; leave it out when `msg` is null), "Don't ask me".
POST /v1/feedback/ask { answer: "good"|"later"|"never" } -> { say }        say can be ""
POST /v1/feedback/ask { on: true|false } -> { on }                         the switch in Settings, "Ask me how it was"

## I wish it would…
In the plus menu and in Settings: one field.
POST /v1/feedback/wish { words: "read my recipes aloud while I cook" } -> { id, say }        3 to 500 characters
By voice nothing is needed: "I wish you could…" is heard in what they say. When a wish is done, a notice comes once: title "That works now".

## Settings, "What it learns from"
GET /v1/learning -> { paper: 1, feedback: ms|null, examples: ms|null, asks: true, guest: false,
    lines: [{ id: "9f0c…", level: "feedback"|"examples", day: "2026-12-25", there: true, what: "Not good: an answer, too long", words: "only the best one" }],
    said:  [{ id, ts, sign: "good"|"wrong"|"upset"|"wish", whys: [], words, right, about }],
    counts: { good, bad, wishes, whys: { long: 2, … } } }
Three rows. "My own Wingman learns from me": always, no switch. "My feedback helps everybody" (`feedback`) and "My examples train the small model"
(`examples`): off until yes, `ms` is when they said it. Show every line, exactly as `what` and `words` say it, each with a cross, and "Take all of it back".
`there: false` means on its way. `said` stays in their own Wingman; a cross there is DELETE /v1/feedback/:id.

POST /v1/learning { level: "feedback"|"examples", on: true, paper: 1 } -> the same as GET
POST /v1/learning { level, on: false } -> the same. Everything shared under it is taken back
POST /v1/learning/back { ids: ["9f0c…"] } or { ids: "all" } -> the same

**A yes is a yes only to words they saw.** Turning one on first opens the text; a button under it ("Yes, use that") sends the yes with the `paper` that
came with GET. The app must carry the text for that number. 409 `{ error: "What this means has changed. …" }`: the app has older words than the server; don't
send a yes, open `/data` on their server instead. Never turn one on during set-up, never have it ticked, never ask for it. The text for paper 1:

  feedback  What goes out: good, not good, or that something failed, was asked twice or taken back; which part of Wingman it was about; your taps; and
            your words about it, with names, addresses, links and long numbers cut out. Not what you had asked, and not what it answered.
  examples  What goes out: short sentences like “play some jazz” with what was right, when you tapped good or wrote the right answer yourself. A sentence
            with a name in it, or about people, mail, health or money, is left out whole.
  both      Never, whatever you choose: passwords, codes, keys, cards, mails, notes, contacts, calendar, files, or what others wrote.
  guest     It goes to the server your Wingman runs on, and nowhere else. Whoever runs that server can read the lines. You see each one here and can take it back.
  owner     It stays on this server. You see each line here and can take it back.
Under it a link to `/data` on their server: "What Wingman learns from, and what it doesn't".

For the App Store form on privacy: with a yes, how they use it and words they typed reach the server and are kept under the number of their account. Whoever
fills the form in decides under which names that belongs.

## Winglet on the device
- An answer that never went to the server gets the same two words. Send { said, did, good }: `did` is the object the model wrote. A `did` with `do: "say"` is
  not used as an example, only what they type as `right`.
- Nothing is sent about answers they didn't tap.

## Only the owner: the page "This server"
`/admin` in a browser is enough: a row in Settings, only when `GET /v1/admin/here` answers 200 (a guest gets 404). In a web view inside the app it needs the
sign-in of a computer (`/door`); open it in the browser instead.
For a page of the app's own:
GET /v1/admin -> { at, well: { ok, version, since, items: [{ id: "db"|"backup"|"disk"|"ais"|"builds"|"jobs", title, ok: true|false|null, say }], ais, limits: [{ name, what, used: 38, resets }],
      failing: [{ name, slug, why, at, times }] }, people: { most, list: [Person] }|null, early: { count, week }, problems: { open, list }, feedback, shared }
Person { id, name, made, joined, last, state: "in"|"paused"|"invited"|"over", awake, limit: 0, week: { asks, runs, failed, agents }|null, today, mb|null }
POST /v1/admin/people { name } -> { id, link, people }                 the link works once
POST /v1/admin/people/:id { paused?: bool, limit?: 0–10000 } -> { most, list }        limit: requests and runs a day, 0 is none
DELETE /v1/admin/people/:id?yes=<their name>                           everything of theirs, for good. 409 without the name. Ask first
GET /v1/admin/early, DELETE /v1/admin/early/:id -> { list, count }
GET /v1/admin/problems -> { list: [Problem], counts }
Problem { id, title, kind: "trouble"|"wish", from: "you"|"people", state: "new"|"working"|"shipped"|"solved"|"away", bad: "little"|"annoying"|"bad", times, people|null, last, made, solved, back, ask, words, got, came }
POST /v1/admin/problems/:id { do: "fix"|"solved"|"away"|"open", came? } -> { say, list }        409: why it can't be fixed right now
GET /v1/admin/shared -> { feedback, examples, people, set: { lines, file }|null, lines: [{ level, day, what, words }] }
POST /v1/admin/training, DELETE /v1/admin/training -> { feedback, examples, people, set }        makes or deletes the file on the server's disk
GET /v1/admin/audit?q=&who=you|wingman|agents&before=&n= -> { rows: [{ id, at, who, did, action, what, came }], more }        next page: before = the last id
GET /v1/admin/audit/whole -> { ok, rows, say }
Titles, words and names here are what people wrote: show them as text.
