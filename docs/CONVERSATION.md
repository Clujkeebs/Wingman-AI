# How a spoken request becomes something on the iPad

One rule shapes everything: a sentence only means something together with what is on the screen and what was just said
and done. So nothing decides from the words alone, except where the words cannot be misread.

## The way through

1. **Hearing (iPad).** Speech is recognised on the device. Partial words go to the brain while he talks, and the brain
   already reads the screen. A sentence ends after 0.85 s of quiet, 1.6 s when it clearly goes on ("go to", "tell him").
   Words that follow within 2 s are taken as the rest. After an answer it listens 6 s without "Hey Wingman", after a
   question 10 s. The recogniser's other guesses travel along.
2. **Reflexes (`core/router.ts`, no model).** Only what cannot be wrong: stop, back, scroll, home, an app that is certainly
   an app, a yes or no while a question is open.
3. **The screen model (`brain/fast.ts`, `core/screenloop.ts`).** Everything else about the iPad. A small Claude model on the
   owner's plan, already running, gets the conversation, what was done, and the numbered elements, and answers one action
   line. It is wiped after every step, so text on one screen cannot speak up on the next. It names the words on a control
   beside its number; when they disagree, nothing is tapped.
4. **The large model (`brain/agent.ts`).** When the screen model says `brain`: the web, code, connected accounts, long work.
   It can hand back with `screen_task`.

A step that does not fit goes to the next one and never ends the request: a name that is no app is looked for in the app in
front, a missing Back button becomes a job for the screen model. One request has the device at a time; "no, …" ends the one
before, and so does anything new while a question is open.

## When it asks

The moment before the tap, from the control itself and the screen around it (`core/effects.ts`). Opening, searching, sorting,
scrolling and reading never ask. Neither does a message, a like or a single deletion that the owner asked for in their own
words, when the person they named is the one on the screen. Buying, giving access, posting in public, deleting a lot or for
good, and anything after a suspicious page always ask; typing a password is blocked. "Ask me before everything" in Settings
brings back a question for every send and delete.

- The model marks a tap it believes to be final. That can add a question, never remove one.
- A tap that would delete, when nobody spoke of deleting, is turned back to the model once as a slip. If it insists, he is asked.
- After content that tried to give orders, only controls he named himself are free.
- He can answer by voice from any app, on the notification, or in Wingman.

## Alternatives that were weighed

| Idea | Why not |
|---|---|
| The large model does everything | 10 to 40 s for a two-tap request, measured. |
| One tool call per tap | A round trip and a growing history for each tap. An action line is one short reply. |
| A phrase list for every wording | That is what failed: "my orders" became an app name. |
| Screenshots instead of the element list | Slower, costs more, and a picture cannot say what a control is called. Kept as a last resort. |
| Speech to speech model | Needs a key and sends his voice to a third party. |

## Learned ways

A path that worked is kept with the app it starts in and used again without a model, unless the words depend on the moment
("the first one", "back", "his"). Each step is judged again when it is used.

## Measuring it

`npx tsx src/evals/converse.ts --set=all` talks to a simulated iPad with whole apps (`evals/world.ts`), with real models and
nothing but the Claude plan. What counts is what the iPad shows afterwards. The test agents are cut off from every real account
(`evals/seal.ts`). `heldout*.ts` were written by someone who had not seen this code.

## The "Automation Running" label

Apple shows it while an XCTest helper has control, and Wingman does not hide it. So most things are done without the helper: the
app opens apps and pages by their own address (`hands/links.ts`, `Opener.swift`), texts and calls start from their number, and
calendar, mail, the web and the linked accounts never touched the screen anyway. While the helper is off, a sentence that is not
about the page in front of you (`onThisScreen` in `core/router.ts`) goes to the model that knows these ways; it asks for the screen
itself (`screen_task`) when nothing else gets there. A way that was found once is kept, so the same sentence is instant next time.

When the helper is needed, the brain asks the app over the relay (`{type: "start"}`), the app opens it, and the request goes on by
itself. A minute after the last thing it did, or a few seconds after you are back in Wingman, the brain ends it (`Wingman.rest`,
`config {stop_server}`) and the label goes. The pairing stays. Opening Wingman never starts it.

iOS lets Wingman open other apps, and the helper, only from its own window. When you ask from another app, one notification opens
the thing itself, or starts the helper; the app you came from is opened again for what is about it. "Keep control on" (or Settings,
Screen control, Stay ready all the time) skips that tap, and the label stays. "Turn off control", "let go of my iPad" or "hide the
watermark" end it at once, with every job that works on the screen or waits to. Looks that nobody asked for never start the helper
and never keep it running (`quietly` in `hands/relay.ts`).

A job that waited takes its turn like any other request: one at a time has the screen. "Stop" ends it too, also while the helper
is still starting. One that is about the app you were in waits until you are back there. After two minutes it is dropped, a job an
agent was allowed to do after fifteen. A lesson ("watch me …") ends with "stop", and by itself after ten minutes without anything new.

When Wingman is closed, or the server is out of reach, nobody could end the helper. So it ends by itself after three minutes without
a request (`config {idle_stop}`, helper 1.3), unless you keep control on. While a longer job is under way the brain gives it a sign
once a minute.

Without the helper these still work: answers, the web, connected accounts, helpers, dictation through the Wingman keyboard.
Not known until it is seen on a real iPad: whether iPadOS asks for the passcode each time the helper starts.

## A monitor

The app reports whether one is connected, its size, and whether it mirrors or extends. The brain tells the models. Wingman reads
and taps the app that is in front as the helper reports it; `hands.window` in the log shows its size against the iPad's screen.
Not known until it is seen on a real iPad: whether an app shown on the monitor can be tapped there. Moving a window between
screens is not something iPadOS lets an app do.
