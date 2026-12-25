# Wingman

A personal AI that lives as a dot on an iPad and a brain on Railway. You talk to one voice; it does the rest in three ways:

1. **Now.** It uses the iPad for you, tap by tap, and answers while it works.
2. **Agents.** Named workers you make by talking ("make an agent that watches the prices"). Each has its own job, memory,
   files and schedule, keeps going when the iPad is off, and can be asked, corrected or paused at any time.
3. **Coding sessions.** Long work on a repository, with its own branch and tests. "Wingman isn't good at …" starts one on
   Wingman itself: the change goes live after its own checks, and "undo that change" takes it back.

Around that: **lock in** (a stretch of time for one thing, with small news held back and distracting apps noticed), **your own
AIs** (any service with a key, for answers, for apps or for agents), **models on the iPad itself** or on your computer at home,
**voices** you mix yourself, and **teaching**: correct an answer once and it stays corrected.

It belongs to its owner, who can [invite people](docs/PEOPLE.md): each gets a separate Wingman with their own AI. How it fits together: [conversation](docs/CONVERSATION.md), [agents](docs/AGENTS.md) and
[AIs, voices and locking in](docs/AIS.md) and [mail, small apps, cards and files](docs/EVERYDAY.md).

- **Brain** (`src/`, TypeScript, Node 22): Claude Agent SDK, a router with an instant lane, a screen loop,
  replayable recipes, agents and coding sessions, memory (SQLite FTS5 + embeddings, and Tact), firewall, rules,
  audit log, kill switch, teach mode, nightly evals. Runs on Railway (`Dockerfile`, `railway.toml`).
- **On a computer** (`/app` on the brain, `web/`): the same Wingman in any browser on a Mac or PC, without installing anything.
  It shows six digits; say "connect my computer" and the digits to Wingman on the iPad, and it is in ([docs](docs/EVERYDAY.md#on-your-computer)).
- **iPad app** (`ios/`, Swift, XcodeGen): the always-listening dot, PiP bubble, Lock Screen Live Activity,
  Siri / Control Center / widget / keyboard / AirPods triggers, and a relay that lets the brain reach the
  on-device iCTRL runner (taps, typing, screen reading).
- **Flow** (`src/core/flow.ts`): dictation that types for you (fillers, spoken corrections, dictionary,
  snippets, per-app style), plus a Wingman keyboard on iOS.
- **Devices**: iPad and iPhone at once ("on my phone"), and a HUD for a second screen.
- **Hands** (`src/hands`): the `wingman-hands` MCP server (screen_read, tap, type, swipe, open_app,
  screenshot, run_shortcut) over the iCTRL v1 protocol.

## Run

```
npm ci && npm test
npx tsx src/evals/run.ts      # eval cases; --gate fails on a regression
npm run build && node dist/brain/main.js
```

Docs: [setup](docs/SETUP.md), [the website](docs/SITE.md), [numbers](docs/NUMBERS.md), [runner relaunch](docs/RUNNER_RELAUNCH.md),
[Mac checklist](docs/MAC_CHECKLIST.md). Licenses and attributions: [LICENSE](LICENSE), [NOTICE](NOTICE).

Claude plan sign-in (`CLAUDE_CODE_OAUTH_TOKEN`) is used for the owner's personal use only. Do not offer it
to other users; anyone else runs Wingman with their own API key.
