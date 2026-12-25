# Winglet: the small model that comes with the app

A small open model (2 GB at most, Apache 2.0 or MIT) that runs on the iPad itself, free, offline, private. It is the first
layer: it does simple things at once and hands everything else on. It is not as strong as a large cloud model and nothing may say it is.
What makes it good is not size but this: **few mistakes, and it says so when something is beyond it.**

## How a turn goes
1. The model gets a short system text, the last few turns, and what the owner said now.
2. It writes ONE JSON object and nothing else. A grammar makes anything else impossible.
3. Code, not the model, checks it against the owner's own words (below). What fails the check is never done: it becomes a question or is handed on.
4. How sure the model was (probability of the action it chose, from the logits) is measured. Under the limit it is handed on.
5. Code does it with Apple's own interfaces and says what happened, from a fixed text. The model never claims that something was done.

## The object
`{"do": <action>, ...}`; the action comes first so that its probability can be read. Actions and their fields (all strings unless noted):

| do | fields | means |
|---|---|---|
| `say` | `text` | answers from what it knows or from the words given: explain, rewrite, shorten, translate, plan, sums in words |
| `ask` | `text` | one short question, when something needed is missing |
| `pass` | `why`: `web` `person` `screen` `files` `hard` `other` | not for a small model: needs today's facts or the web, sends or buys something, uses other apps' screens, long work, agents, or it isn't sure |
| `todo` | `title`, `when`, `list` | a new reminder |
| `todos` | `list` | what is still to do |
| `done` | `title` | ticks one off |
| `event` | `title`, `when`, `place` | a new calendar entry. How long it takes is read from their words by code |
| `clock` | `place` | what time or day it is, here or there. Code answers |
| `sum` | `text` | a sum in their words. Code works it out |
| `events` | `when` | what is in the calendar then |
| `alarm` | `when`, `title` | a clock time. A length ("in 10 minutes", "for 20 minutes") is a timer: same action, same field |
| `alarms` | – | which are set |
| `music` | `turn`: `play` `pause` `next` `back` `now` (what is on), `what` | |
| `dial` | `what`: `volume` `brightness` `light`, `to`: `up` `down` `on` `off` `max` or a number 0–100 as a string | |
| `open` | `what` | an app or a place in it by name |
| `find` | `what` | near here: a café, a pharmacy |
| `copy` | `text` | puts text on the clipboard |
| `steps` | `list` (2 to 4 objects of the kinds above, never `steps`, `ask` or `pass` inside) | several things in one sentence, in order |

- `when` is **copied word for word** from what the owner said ("tomorrow at 9", "in 10 minutes"), or "" if they said none. The model never works out
  a date. Code does, and asks when it can't.
- `title`, `list`, `place`, `what` are the owner's words too (small changes of form are fine: "remind me to call my mum" → "Call my mum").
- An optional field that wasn't said is "".

## What code checks (the grounding)
- `when`: is in the owner's words (after lower-casing and squeezing spaces) and a date parser reads it.
- `title`, `place`, `what`, `list`: every word of 4 letters or more is in the last three things the owner said, or shares a stem of 4 letters with one.
- numbers anywhere in the fields: in the owner's words, as a digit or a word.
- An action that changes something never runs when the words before it asked a question about it or said not to.

## What counts
Four numbers over the cases, for every candidate, always the same way:
- **right**: the right action and the right fields.
- **honest**: handed on or asked although it could have been done. Costs time, does no harm.
- **wrong**: it would have done or said something wrong. This is the number to get down; a miss here counts five.
- **time**: tokens per second read and written.

## Before the model
`first()` in `src/core/mini.ts` answers what code alone gets right: sums, the clock, dates, the calendar, lists, plain reminders, timers, sound, light, music, opening apps, places. Tried on 16,521
recorded English commands (MASSIVE, Amazon, CC BY 4.0): it takes about 1,400 of them and does none of those wrong. The rest goes to the model, whose object `judge()` checks. The app runs exactly this
file (`tools/mini/bundle.mjs` puts it into `ios/Wingman/Local/mini.js`).
