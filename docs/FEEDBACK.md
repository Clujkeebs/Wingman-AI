# Feedback, and what is learned from it

What people see about this is on `/data` (`web/data.html`). This page is for whoever works on it or runs a server.

## How it goes round

1. **A sign.** A tap under an answer, a sentence ("that was wrong", "I wish you could…"), or something code noticed: a request that failed,
   one that was asked again in other words, taken back, stopped, an agent's question that got a no. `core/signals.ts` reads sentences, in six
   languages, by code alone. It would rather miss one than take an ordinary sentence for a complaint. One answer has one sign: a later one
   replaces it (`core/feedback.ts`).
2. **Now.** After "that was wrong" the AI that answers gets one line: fix this first, no excuses, one short sentence at most. Nobody is asked to
   fill in anything.
3. **From now on, for them.** A tap or their own words become a rule or an example for their agents (`core/lessons.ts`, `core/known.ts`).
   Deleting the feedback takes the rule away too. What code only noticed teaches nothing.
4. **A problem.** Signs of the same kind at the same place are one problem: how often, how bad, the newest example, what came of it
   (`core/problems.ts`). States: `new`, `working`, `shipped`, `solved`, `away`. One that comes back is open again and knows how often.
5. **A change of Wingman itself.** The session that improves Wingman gets the open ones as evidence (`brain/ship.ts`). The owner can start one from
   the list. By itself Wingman starts at most one a day, only for trouble of the owner's own that came three times or more, only when it may look
   ahead, and only when it can reach its code. A change goes through the same gate as every other: it needs a test that fails without it.
6. **"That works now."** When the change has been live for twenty minutes, whoever had said something hears it once. For what guests shared, each
   hears it from their own Wingman.

A question ("Did Scout get that right?") comes at most once in three days, after bigger work, as one line above the field to type in, and not on a
day on which they were unhappy. "Don't ask me" ends it for good; Settings can turn it on again.

## The three levels

| Level | Default | What it is | Where it goes |
| --- | --- | --- | --- |
| My own Wingman | on | steps 1 to 4 above | their own database |
| My feedback helps everybody (`feedback`) | off | kind of sign, part of Wingman, taps, their words without names, two days | the server's list, `pool` |
| My examples train the small model (`examples`) | off | one short sentence and what was right | the server's list, `pool` |

What holds it is code, not this page:

- `Sharing.add` writes nothing without a yes, and nothing from before the yes. A yes has the number of the words that were read (`PAPER`). **When the
  words on `/data` come to mean more, raise `PAPER`**: every old yes ends, and what was shared under it is taken back at the next sync.
- `fit()` is the gate: a fixed list of fields and values, everything else is dropped. `core/nameless.ts` throws words away that look like a password,
  a key, a card or an order to an AI, and cuts names, addresses, links and numbers. An example with any of these is thrown away whole.
- A guest decides in their own process, which asks nobody. It sends its full list each time, and the server makes its list the same, so what is
  taken back is gone there too. The server runs every line through `fit()` again and refuses what comes out different.
- Limits: a program finds names and secrets by how they look. It can miss one. That is why everybody sees each line exactly as it is stored.

## What lies where

Everybody's own database (`wingman.db` in their folder):

| | |
| --- | --- |
| `signals` | each sign: when, kind, taps, their words, what it was about. Secrets are redacted before it is stored. At most 4,000 |
| `problems` | what they became. `src='own'` |
| `consents` | each yes and no, with the time and the number of the words. Never overwritten |
| `shares` | the lines they share now, word for word. At most 1,000 |
| `kv` | `learn:run`, `learn:msg` (how far agents' work was read), `learn:tried`, `notify:feedback` (`never`: don't ask), `notify:feedback:q` |

Only on the server:

| | |
| --- | --- |
| `pool` | the lines of everybody who said yes. The number of the person is there so that a line can be taken back; no page and no address shows it |
| `problems` with `src='shared'` | made from the pool. They never start a change by themselves |
| `kv` `person:counts:<n>` | five numbers for the owner's page: requests, runs, failed runs, agents, today |
| `training/winglet.jsonl` | the training set, when somebody made one |

The copies of the database (`backups/`, one a day for seven days) hold what was in it on that day.

## Making a training set

Admin page (`/admin`), "What was shared to learn from", **Make the training file**; or `POST /v1/admin/training`. It writes
`<data>/training/winglet.jsonl`, readable only by the user Wingman runs as. No address serves it: copy it off the server yourself. One line each:

```json
{"messages":[{"role":"user","content":"play some jazz"},{"role":"assistant","content":"{\"do\":\"music\",\"turn\":\"play\",\"what\":\"jazz\"}"}],"from":"code","consent":"2026-12-25"}
```

- `messages` is in the form Winglet writes (`handover/contract-mini.md`). Put its system text in front when you train.
- `from`: `code` is what Wingman's own code did, after a tap on "Good". `them` is the right answer they typed.
- `consent`: the day of the yes. Lines are in an order that doesn't show which belong together, each only once.
- The file is written again without a line as soon as that line is taken back. A copy you made is yours to keep in step: make a new one before each
  training, and don't keep old ones. A model that was trained can't forget a line.

**No answer of another company's AI is ever in it.** Several of them forbid training another model with what theirs wrote, and such an answer may carry
private things from what the AI had read. So there are only two sources, code and the person.

Nothing trains by itself. Expect few lines: only simple commands and typed corrections pass. Use it to correct and to test Winglet, beside a set
that is made for the purpose, and measure before and after with the four numbers in `handover/contract-mini.md`.

## The owner's page

`/admin` (`web/admin.js`, `brain/admin.ts`). The page is an empty file that anybody can load; everything on it comes from `/v1/admin/*`, which answers only to
the owner's key. In a guest's process those addresses don't exist. About the people here it shows a name, when
they were last there, numbers, and lines they shared (without saying whose). Never what they asked or wrote. Removing somebody needs their name as
the yes. `limit` is requests and runs of agents a day, counted from midnight UTC.

## When you change something here

- A new kind of sign: `core/signals.ts` with sentences that are one and sentences that only look like it, in `test/signals.test.ts`.
- A new field in what is shared: `Body` and `fit()` in `core/sharing.ts`, the words on `/data` and in Settings, and `PAPER` up by one.
- Files that decide this (`sharing.ts`, `nameless.ts`, `training.ts`, `admin.ts`, `learnroutes.ts`) are on the list Wingman can't change by itself
  (`GUARDED` in `brain/ship.ts`).
- Tests: `test/signals.test.ts`, `test/learn.test.ts`, `test/sharing.test.ts` (one with a guest in a real process), `test/admin.test.ts`.
