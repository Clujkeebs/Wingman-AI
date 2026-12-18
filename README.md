# Wingman

A personal AI that lives as a dot on an iPad and a brain on Railway. You talk; it does the task on the
iPad's screen, on the web, or through an API, and reports back in one line. It is for its owner only.

- **Brain** (`src/`, TypeScript, Node 22): Claude Agent SDK, a router with an instant lane, a screen loop,
  replayable recipes, Autopilot projects, memory (SQLite FTS5 + embeddings), firewall, rules, audit log,
  kill switch, teach mode, nightly evals. Runs on Railway (`Dockerfile`, `railway.toml`).
- **Web dot** (`/app` on the brain): the dot in any browser. Add it to the iPad Home Screen; no install.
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
npm ci && npm test            # 16 tests
npx tsx src/evals/run.ts      # 250 eval cases; --gate fails on a regression
npm run build && node dist/brain/main.js
```

Docs: [setup](docs/SETUP.md), [numbers](docs/NUMBERS.md), [runner relaunch](docs/RUNNER_RELAUNCH.md),
[Mac checklist](docs/MAC_CHECKLIST.md). Licenses and attributions: [LICENSE](LICENSE), [NOTICE](NOTICE).

Claude plan sign-in (`CLAUDE_CODE_OAUTH_TOKEN`) is used for the owner's personal use only. Do not offer it
to other users; anyone else runs Wingman with their own API key.
