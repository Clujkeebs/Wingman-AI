# What waits in your room

Beside the talk is a room. It shows your day, and under it only what there is: mail, small apps, what your other AIs left
open, and files. Each opens in the same place; the arrow leads back.

## Mail that is already answered

With Gmail connected, new mail is read every ten minutes. What needs you gets one line on what they want and a finished reply
in your own way of writing. **Send** waits eight seconds, so it can be taken back. Change a reply by typing in it, by saying
what should be different, or by voice ("make it warmer"). When a fact is missing, Wingman asks for it instead of guessing.
Nothing goes out without your tap, or your clear word for that one mail.

What was promised in a mail, by you or to you, is offered with the sentence it came from. "Remind me" puts it on your list.

A mail is data. One that tries to give Wingman orders gets no reply written. `src/brain/mail.ts`.

## Small apps

"Make me an app that tracks my card sales, with the profit after fees." Half a minute later it is on the first screen with its
numbers. Fill it in by saying what happened ("sold the Charizard for 80") or by hand, change how it works by saying so, undo a
change, remove it. It is a description that the app draws (`src/core/minis.ts`): fields, sums in a small formula language, and
how to list it. No code is made or run.

A widget shows one of them on the Home Screen or Lock Screen, and entries can be ticked off there. The idea is from Kestrel's
App Forge.

"Send this app to someone" makes a `.wingman` file of it, without your entries. Whoever opens it in their Wingman is asked, and
has the same app. It is only the description, checked again on arrival, so it can't do anything or see anything.

## Cards

An answer can bring things to pick, a checklist, a table, numbers, a chart, a file, a mail or a small app. The brain sends a
short description, the app draws it. Pictures are fetched by the brain, so a page never learns about your device. A helper's
question comes with its answers as buttons, on the notification too. `src/brain/shelf.ts`, `ios/Wingman/App/Cards.swift`.

## Giving and getting files

Drag a file, picture, link or text from any app onto Wingman or onto a helper; open it with Wingman from the share sheet; paste
it or pick it with +. It waits above the Talk button for your words. What helpers make for you lies under Files, to open and
send on. Up to 40 MB each.

## The brief

In the morning, at most three things: what is fixed today, what waits for you, and what can go wrong. In the evening, what got
done. `src/brain/brief.ts`.

## When this happens, do that

"When my landlord writes, tell me right away." "Ten minutes before a meeting, tell me who they are." "When my card sales pass
500, make me a poster." It waits for a mail that fits your words, an entry in your calendar, a number in a small app, or an
agent that is done, and then tells you or gives it to a helper. All of them are in Settings, When something happens, to pause
or remove. One that goes off twenty times in a day pauses itself. `src/brain/whens.ts`.

## One yes for many

"Delete all of these" asks once, for the first one and "the others the same way", and then does the rest of that request. Only
for small things of one kind: mails, events, notes, photos. What goes to people, projects, databases, accounts, anything
"forever", and anything after suspicious text was read are still asked about one by one.

## What may ring

Reminders, questions and trouble always ring. Small news rings too, until you put four in a row from the same helper away
unread: then it only waits in the app, and one line says so. "Ring for Scout" brings it back, "don't ring for my mail" does it
at once. What you decided is never changed again by itself. `src/core/notices.ts`.
