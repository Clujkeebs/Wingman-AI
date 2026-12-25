# More the brain tells the apps: the board, being locked in, tables, tips, usage, Auto

Everything is additive. An app that doesn't know a field ignores it; a page that doesn't find a route leaves that part out.

## The board: who does what
GET /v1/board -> { at, rows: [Row] }     again after each "agents" or "groups" event, at most once a second
Row { slug, name, bird, state: "blocked"|"running"|"queued"|"failed"|"done"|"paused"|"idle",
      task: string            // what it is on, or was on last, in a few words
      now: string|null        // the step it does this moment
      progress: { done, all } | null      // from its own list, when it has one
      needs: string|null      // what blocks it: the question or what is missing. ask: the id of the yes/no question (a12) when there is one, as in /v1/confirms
      ask: string|null
      next: string|null       // "Every day at 8:00", "next: Book a viewing", "goes on by itself, round 3 of 12"
      last: { at, text } | null           // the last thing it said, first sentence
      files: [{ id, name }]   // the newest two it made
      waiting: number         // messages of the owner it reads when it is done with this
      locked: bool, ai: string|null, since: number|null (when this run began) }
Order: blocked first, then running, queued, failed, done, paused, idle. `idle` rows are quiet: fold them away behind "4 more, nothing to do".
Where: when Wingman itself is the open talk, the right column (wide windows) is this board; elsewhere a tap on the line under "Wingman" at the
top ("2 working, 1 needs you") opens it. Looking never disturbs an agent. A tap on a row opens that agent.

## An agent's page (GET /v1/agents/:slug has these beside routines, notes, apps)
goal: null | { what, since, until|null, runs, most, state: "on"|"done"|"stuck"|"over", said, ended|null }
items: [{ id, what, done_when, state: "open"|"done"|"dropped", proof, at }]
data: [{ name, rows, columns: [string], at, last }]
how: { days: 30, runs, done, failed, fixed, steps }          fixed: how often the owner had to put it right
POST /v1/agents/:slug/goal { what, until?: ISO, rounds?: 1-40 } -> { goal }        DELETE -> lets it go (and stops it)
GET /v1/agents/:slug/data/:name?n=200 -> { name, columns, total, rows: [{ at, cells: [string|number|bool|null] }] } (oldest first)
GET /v1/agents/:slug/data/:name.csv (a file)       DELETE /v1/agents/:slug/data/:name
Show: while `goal.state` is "on", one card on top of Details: "Locked in", the goal, "round 3 of 12, until 9 PM", its list with ticks (open ones first;
a done one shows its proof small), and "Let it go". Without a goal one quiet line: "Lock in on something" that opens a field ("Until it's done, or until a time"). Ended in
the last day: how it ended in one line. "Its tables": name, how many rows, the last one; a tap opens the table, with a small line chart when a column is
numbers and there are more than three rows, "Take as a file" and "Remove". "How it's doing": one line, "27 runs in 30 days, 25 done, you put 1 right". Nothing of this shows when there is nothing.

## Messages to an agent that is at work
In `messages` a message of the owner can have `state: "waits"`: it hasn't read it, because it is on something. Show it lighter with "Reads this when it's done with that" and two small
buttons: "Tell it now" (POST /v1/agents/:slug/now) and, on the web only on hover, "Take back" (DELETE /v1/agents/:slug/waiting/:id -> { text }, put the text back into the field).
A message can have `told: string`: how it reached the agent, when a quiet step made it clearer. Not shown by itself; in the message's menu: "What it was told".

## Learning from a post
Card kind under an answer: { kind: "tips", id, from, to: slug|null, tips: [{ n, rule, why }] }. GET /v1/learn/:id -> { ..., kept: null | [n] }. POST /v1/learn/:id { keep: "all" | [n] } -> { say }
Show: "From Kim on X" and each rule with a tick (all on), why small below, and "Keep these" / "None of it". After that: the kept ones with a tick, no buttons.
Sending one: POST /v1/learn { link?, text?, pictures?: [base64 JPEG], about?, agent?: slug } -> { offer|null, say }. In an agent's plus menu and in Wingman's: "Learn from a post" (link or screenshot).

## Usage and AIs
GET /v1/usage -> { plan: { name, day: { used: 0-100, resets: ms }|null, week: {...}|null, at }|null, today: [{ ai, requests, tokens }], agents: [{ slug, name, runs, tokens }], tact: { used, limit, unlimited }|null, limited: { ai, until }|null }
GET /v1/ais gets: auto: { on: bool, last: [{ at, what, ai, why }] }, and in `presets` one with free: true (id "kilo", name "Free AI", note: string): POST /v1/ais { preset: "kilo", key: "" } adds it without a key. In `list` such an AI has free: true.
POST /v1/ais/auto { on: bool }
Show in Settings, AIs: on top "Auto" with a switch ("Picks the AI for each thing you ask, and changes it when one is slow, busy or used up") and, when on, the last three picks in one quiet line each. "Free AI" is the first
thing to add, one tap, and its note is shown before the tap: others may keep what is written there and train with it, so Wingman never gives it mail, notes, contacts or your calendar.
Usage: two thin bars (today's window and this week) with when they start again, then who used most today. Also in Wingman's own details.

## Groups
A group with `pair: true` is two agents sorting something out between themselves. Show it as one small line under Groups ("Scout and Echo, 2 messages"), without a dot.

## Logins and cards (Settings, "Logins and cards")
Logins lie encrypted on the owner's own server. No route ever gives a password back, no model sees one: code types it into the page of exactly that site.
GET /v1/vault -> { items: [{ id, site: "ebay.com", label, user: "k…@example.com" (shortened), code: bool (has a one-time-code secret), allow: "ask"|"always", used: ms|null, by: string|null (which agent used it last) }] }
POST /v1/vault { site, user, password, label?, code?: "otpauth or base32 secret" } -> { id }   PATCH /v1/vault/:id { allow?, label?, password? }   DELETE /v1/vault/:id
Show: a list with site, shortened name, "asks each time" or "may use it by itself", "last used by Scout, today". Adding: three fields; the password field is a real password field (autofill allowed, never logged, cleared
after sending). One sentence above: "Your agents can sign in with these. They never see them: Wingman types them in, only on that site." After saving, nothing shows the password again.
Cards (iPad and iPhone only): they stay in this device's Keychain (kSecAttrAccessibleWhenUnlockedThisDeviceOnly, with a SecAccessControl of .userPresence) and are never sent to the server except for the one payment
they just said yes to. New word in `can`: "card".
"card" { do: "have" } -> [{ id, brand, last4, label }]      { do: "pay", id?, shop, host, amount: "38.90 USD", what } -> { number, month, year, code, name, zip } after a full-screen sheet that shows shop, amount and what for, and
       then Face ID; throws "You said no." or "No card is kept on this iPad." The security code (CVC) is never kept: they type it on the sheet each time (that is a rule of the card companies).
Show in the same page: "Cards stay on this iPad. Each payment asks for your face." with add (number, expiry, name, zip; checked with Luhn), and remove. The computer page says: "Cards are kept on your iPad or iPhone."

## An iOS app an agent built
A file whose name ends in .ipa has `install: string` in GET /v1/files and in file cards: a sidestore:// address. Show "Install" next to it (UIApplication.open; when it can't be opened: "SideStore isn't on this device. Its guide: sidestore.io").
On the computer page: "Open this on your iPad to install it".

## Hosted things
GET /v1/hosted -> [{ slug, name, url, at, by: agent slug|null, data: bool, people: number (accounts on it), rows: number }]. Show under My things as "Online": name, address, "12 people have an account, 340 entries", open, "Take offline" (DELETE /v1/hosted/:slug).

## Paper
Settings has at the bottom two quiet links: "Privacy" (publicUrl/privacy) and "Terms" (publicUrl/terms).
