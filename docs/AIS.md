# AIs, voices, teaching and locking in

## Who answers

Wingman has a usual model. The owner can put another AI in its place, for three jobs separately (`core/ais.ts`):

| Job | What it needs | When it fails |
| --- | --- | --- |
| Answers questions | any service with an OpenAI-style chat endpoint | the usual model answers, and the owner is told once |
| Works in apps (the screen loop) | the same, and it should be quick | the usual model takes the step over |
| Runs agents | a service that also speaks Anthropic's message format: Claude, OpenRouter, Grok, DeepSeek, Kimi, GLM, MiniMax | the agent stops and says why |

One agent can have its own AI ("run Scout on DeepSeek"). It starts a new session there, because another service cannot read
the old one, and gets its last messages as text.

- A key goes in through the app and never comes out: lists show its last four characters, errors are written in our own words
  and redacted. An agent that runs on that AI does not get it either: it holds a word that works for one run and only on this
  machine, and the server puts the key in its place on the way out (`Relay` in `brain/apart.ts`).
- A typed address must be https and public. The server refuses addresses inside its own network.
- `brain/own.ts` gives such a model a small set of Wingman's tools (memory, reminders, agents, the iPad). Every call passes
  `gateTool`, the same gate as for every other model, so changing the AI never changes what is allowed.
- What a tool shows such a model is scanned for orders from strangers too. After a find, that request asks before it acts and
  nothing can be taught.
- When Wingman has no model of its own at all, the first working AI of the owner is used, for agents as well. That is how someone
  without a plan sign-in runs Wingman.

### Who can read a key on the server

Keys are in the database, which is closed to every system user but the one Wingman runs as. The owner's agents have a user each
(docs/AGENTS.md), so their shells can't read it. An agent on the owner's plan, or on a key set on the server, doesn't get that
either: it goes through the same `Relay`, with a word that works for one run. `WINGMAN_PLAN_RELAY=off` hands it the sign-in again,
for the case that the service ever refuses to be reached this way. One thing is not covered:

- A Wingman of someone who was invited is one ordinary user, and a server only root can run agents under others. Its agents
  can read that person's own database, with that person's own keys in it. They reach nobody else's: not the owner's, not
  another guest's. Whoever adds a key there should know that an agent of theirs could be tricked into reading it.

The sign-ins of linked accounts are in the memory of the Claude Code that runs an agent. The image lets agents start that program
but not read it, and Linux then keeps its memory from their shells. Outside the image nothing does.

## At home

`ios/Wingman/Local` runs open models on the iPad itself (llama.cpp, Metal), and can use a model on the owner's own computer
(Ollama, LM Studio, llama.cpp's server) over the home network. The app asks them directly; the brain is not involved.

- "Keep everything private" sends nothing that is asked to the server until it is turned off. If no model is there yet it says
  so and does not fall back to the server.
- Without that switch, a model at home answers by itself when the server can't be reached.
- It can talk, write and explain. It has no tools, so it says that it can't open apps or look things up.

## Voices (`brain/speech.ts`)

Kokoro runs on the server at no cost. A voice is a point in a space, so two of them can be mixed:
`mix:am_puck+af_heart:30:105` is 30 percent Heart at 105 percent speed. Measured on one sentence, the middle pitch goes
118, 132, 167 and 198 Hz at 0, 30, 70 and 100 percent. `own:<ai>:<voice>` uses the owner's OpenAI or ElevenLabs account,
cloned voices too; when that fails, Wingman's own voice says the sentence.

## Teaching (`core/lessons.ts`)

Touch and hold an answer, then Teach. Two things are kept for each agent, and for Wingman itself: rules ("price first"), which
go in front of the model on every run, and questions with the right answer, of which the few closest to the new question go
along. Said out loud it works too. "Make a training file" writes them as JSONL chat examples, the format fine-tuning services
take. Wingman does not start a paid training by itself.

## Locking in (`core/lockin.ts`)

"Lock in for 45 minutes on my essay." No model is needed for it.

- Small news waits until the end. Reminders, timers and what is urgent still ring.
- Every ten seconds Wingman asks the helper which app is in front, and nothing else about the screen. An app that eats time is
  named out loud the first time; whoever stays 25 seconds, or opens one a third time, is taken to the Home Screen. An app that
  the goal names is never in the way, "let me" allows one for the session, and Settings has the owner's own lists.
- "Take a break", "ten more minutes", "how long left" and "I'm done" work while it runs. The end rings on the device itself.
- Without the helper it is still a timer that holds back news, and the screen does not claim to watch.
