# Setup

## Use it today, no install: the web dot

Open `https://wingman-brain-production.up.railway.app/app` in Safari on the iPad, paste the owner token
(Railway: service wingman-brain, then Variables, then `WINGMAN_TOKEN`), then Share and Add to Home Screen.
Tap the dot and talk, or type. "Always listening" works while the page is open on screen; Safari stops the
mic when it goes to the background. That needs the native app below. Screen control (tapping other apps)
needs the iCTRL runner; everything else (answers, memory, rules, Autopilot, reports) works from the page.

## Your iPad: iPad Air (5th generation), iPadOS 27.2.1

- Use the `Wingman-ddi` IPA and the iCTRL runner IPA. The runner is built for iPadOS 17 and later.
- No paid Apple Developer account is needed. SideStore signs with any free Apple ID (the one you use for
  the App Store works, or make a free one). Apps last 7 days, and SideStore refreshes them on the iPad.
- iPadOS 27 on a real device has not been tested with LocalDevVPN and the DDI mount yet. If the mount
  fails, use dock mode from any computer (`tools/dock`) or keep using the web dot.

## Flow: dictation that types for you

Switch the dot (app or web) to **Flow**, or say "type ...", "write this: ...", "dictate ...". Wingman removes
ums and repeats, applies "no wait / actually / scratch that" corrections, handles "new line", "new
paragraph", "bullet", "comma", "question mark", fixes capitalization, and matches the app: casual in
Messages and WhatsApp, formal in Mail and Notes. Say "and send" to press return after typing (your rules
still apply to sending).
- "add Kestrel to my dictionary" teaches it how a word is written.
- "when I say my address, type 12 Oak Street" makes a snippet.
- It types into the focused field through the runner. Without the runner, use the **Wingman keyboard**:
  add it in Settings → General → Keyboard → Keyboards, allow Full Access, and switch to it in any field.
  Anything you dictate in Flow mode is inserted at the cursor while it is up.
- The web dot copies the result to the clipboard when no device typed it.

## Two devices and a second screen

- Install Wingman on the iPad and the iPhone. Each connects as `ipad` or `iphone`. Pair each runner once
  from the web dot (Devices → Pair, then Allow on the device). Say "on my phone" or "on the iPad" to pick
  one; otherwise the default (web dot → Devices → Make default) or whichever is connected.
- Second screen: on iPad, Setup → Open the HUD window, then drag it to the external monitor (Stage
  Manager). On iPhone, plug into a display and the HUD shows there instead of a mirror. On the web, open
  `/app` on the second screen too: both dots stay live.

## Brain (Railway service `wingman-brain`, variables)

| Variable | Needed | What |
|---|---|---|
| `WINGMAN_TOKEN` | set | Owner token for the app and API (already generated) |
| `CLAUDE_CODE_OAUTH_TOKEN` | yes | Output of `claude setup-token`: your Claude plan, personal use only |
| `OPENROUTER_API_KEY` | yes | Cheap model for the screen loop (`WINGMAN_FAST_MODEL` picks it) |
| `ANTHROPIC_API_KEY` | optional | Overflow when the plan's daily cap (`WINGMAN_CLAUDE_DAILY_TOKENS`) is reached |
| `WINGMAN_CODEX`, `OPENAI_API_KEY` | optional | Codex CLI failover |
| `TACT_MCP_URL`, `TACT_MCP_TOKEN` | optional | Tact start/finish on every task |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | optional | Commands, confirms and briefs in Telegram |
| `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_OWNER_ID` | optional | The same in Slack (`/slack/events`) |
| `GITHUB_TOKEN` | optional | Lets the nightly job open self-improvement PRs, which land only after the eval gate passes |
| `WINGMAN_TZ` | optional | Your time zone for briefs (07:00 and 21:00) and the nightly run (03:00) |

## Shortcuts the brain can call

Create these in the Shortcuts app, each taking text input: **Wingman Timer**, **Wingman Alarm**,
**Wingman Reminder** and **Wingman Focus**. Anything else you name, the brain can run with `run_shortcut`.

## Connectors

- Wingman as a remote MCP connector in Claude: call `GET /v1/connector` with your token and add the URL it
  returns. The URL has a secret path segment, so keep it private.
- The iPad hands in Claude Code:
  `claude mcp add --transport http wingman-hands <brain>/mcp/hands --header "Authorization: Bearer <token>"`
- Extra MCP servers for the brain go in `WINGMAN_EXTRA_MCP` (JSON, in the SDK's `mcpServers` shape).

## Projects

Nothing is seeded. A project exists only when the owner creates it: say "new project Name: what it should
achieve", or `POST /v1/projects`. Start one now with "work on Name now". Pause one with `POST /v1/projects`
and `"active": false`. Until a model key is set, Autopilot keeps its work queued
and shows one Needs-you line instead of failing.
