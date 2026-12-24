# Setup

## Native Wingman on iPhone and iPad

### Install on iPadOS or iOS 27, no computer

1. Install [a-Shell mini](https://apps.apple.com/app/id1543537943) and [WireGuard](https://apps.apple.com/app/id1441195209) from the App Store.
2. Open [sideinstaller.net/loopback](https://sideinstaller.net/loopback) and save `Loopback.conf`. In WireGuard tap **+**, **Create from file or archive**, choose it and turn it on. Stay on Wi-Fi.
3. In a-Shell mini run [siboot](https://github.com/FrizzleM/siboot)'s official command, and allow Local Network:
   `curl -fsSL https://raw.githubusercontent.com/FrizzleM/siboot/main/ashell/install.sh | sh`
4. Choose **SideStore**, **Install**, **Start pairing**. In Settings, Privacy & Security, Developer Mode, turn it on (the device restarts; run `siboot` again), then tap **Pair with siboot** at the bottom and enter the code.
5. Sign in with your Apple Account in siboot. Then trust it in Settings, General, VPN & Device Management.
6. In SideStore's settings turn on **EMProxy (WireGuard) Server**, then continue below.

With a Windows, Mac or Linux computer, skip steps 1 and 3 to 5 (WireGuard and Loopback are still needed): install [iloader](https://iloader.app)
(on Windows also [iTunes](https://www.apple.com/itunes/download/win64)), plug in the iPad, sign in, choose **Install SideStore (Stable)**, and export
the pairing file under **Manage Pairing File** for Wingman's Using my screen page. Then trust the account and turn on Developer Mode.

siboot is a separate open-source project. Never use a copy from another site: it asks for your Apple Account.
Install the runner with SideStore, not siboot: the runner's nested test bundle needs SideStore's signing.

To update the runner, tap **Update** next to **iCTRL Runner** in SideStore. Do not delete the old one first: that would
lose the pairing. The update stops the runner, so afterwards open Wingman, go to **Settings → Using my screen** and tap
**Start**, or give a command. iOS may ask for your passcode. You should not have to pair again.

### Wingman

1. In SideStore, open **Sources**, tap **+** and add `https://github.com/Clujkeebs/Wingman-AI/releases/download/ios-latest/source.json`. Install **Wingman** (and **iCTRL Runner** if you want Wingman to use your other apps). Every push that changes the app publishes a new build there. SideStore lists it under updates, and Wingman shows a banner with an **Open** button. One tap on Update installs it and keeps your setup.
2. Open your Wingman key page and tap **Open in the Wingman app**, then confirm. Or tap **Paste my Wingman link** on the welcome screen. The green dot under the greeting means it is connected.
3. In ChatGPT, open **Settings → Security** and enable device code login if needed. In Wingman, open **Settings → Brain → Connect ChatGPT** and tap **Open OpenAI sign-in**. Enter the one-time code only on OpenAI's page. Return to Wingman and check for the connected plan.
4. Just talk or type on the home screen. **Settings → Brain → Ask ChatGPT about photos** switches to read-only ChatGPT answers (the photo button then attaches a picture); tap the ChatGPT chip for a new conversation. **Settings → Brain → Disconnect ChatGPT** signs the server out.
5. For control of other apps, install the iCTRL runner, start it, follow **Settings → Using my screen**, then tap **Pair with your brain** there and approve the prompt. Apple's developer files (about 100 MB) download once, in the background: you can leave the app, and a stopped download carries on where it was. Say “Open Notes” and check the app that opens. **Activity** (top left) shows queued work and individual stop controls.

The native app uses [Codex device login](https://developers.openai.com/codex/auth/) and your plan’s Codex allowance. The official CLI keeps its sign-in in the private Wingman storage volume.

**Command** can use ChatGPT for reasoning, multi-step screen control and dictation polish when connected. Simple commands such as opening Notes take a direct path. Voice recognition and the runner stay separate. Ask uses up to five earlier exchanges and can accept a photo. Temporary photos are removed after processing. The server keeps History. ChatGPT usage is subject to Codex plan limits. **Settings → Brain** controls model choice, screenshots and unattended device access. Both device options default off. The normal numbered display text is sent to Codex for device tasks.

**Context and Tact** shows personal facts and lessons. Swipe a row to forget it locally. Start fresh clears the recent conversation across devices. Tact learns locally without a login. Connecting Tact MCP also sends redacted requests, corrections and summaries to Tact. Return to Wingman after browser authorization.

Try “make an agent that checks the weather every morning at 7 and tells me what to wear”. It appears in the list on the left; tap it to talk to it and see its browser. **Activity** holds history, drafts, schedules and what Wingman improved about itself. For a device test, pair the runner and say “Open Calculator and tap 7.”

## Optional browser access

Open `https://wingman-brain-production.up.railway.app/app` in Safari on the iPad, paste the owner token
(Railway: service wingman-brain, then Variables, then `WINGMAN_TOKEN`), then Share and Add to Home Screen.
Tap the dot and talk, or type. "Always listening" works while the page is open on screen; Safari stops the
mic when it goes to the background. That needs the native app below. Screen control (tapping other apps)
needs the iCTRL runner; everything else (answers, agents, memory, rules) works from the page.

## Your iPad: iPad Air (5th generation), iPadOS 27.2.1

- Use the `Wingman-ddi` IPA and the iCTRL runner IPA. The runner is built for iPadOS 17 and later.
- No paid Apple Developer account is needed. SideStore signs with any free Apple ID (the one you use for
  the App Store works, or make a free one). Apps last 7 days, and SideStore refreshes them on the iPad.
- LocalDevVPN left the App Store in December 2026. Wingman answers the WireGuard app's Loopback tunnel itself
  (`Loopback.swift`, checked against a real WireGuard client by `tools/loopback-test`).
- The whole chain has not been run on this iPad yet. If the mount fails, use dock mode (`tools/dock`).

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
  in Settings → Using my screen (Pair with your brain, then Allow on the device). Say "on my phone" or "on the iPad" to pick
  one; otherwise the default (web dot → Devices → Make default) or whichever is connected.
- Second screen: on iPad, Settings → Open the second window, then drag it to the external monitor (Stage
  Manager). On iPhone, plug into a display and the HUD shows there instead of a mirror. On the web, open
  `/app` on the second screen too: both dots stay live.

## Brain (Railway service `wingman-brain`, variables)

| Variable | Needed | What |
|---|---|---|
| `WINGMAN_TOKEN` | set | Owner token for the app and API (already generated) |
| `CLAUDE_CODE_OAUTH_TOKEN` | yes | Output of `claude setup-token`: your Claude plan, personal use only |
| `OPENROUTER_API_KEY` | optional | Another model for the screen loop. Without it the small model of the Claude plan does it |
| `ANTHROPIC_API_KEY` | optional | Overflow when the plan's daily cap (`WINGMAN_CLAUDE_DAILY_TOKENS`) is reached |
| `WINGMAN_CODEX`, `OPENAI_API_KEY` | optional | Codex CLI failover |
| `TACT_MCP_URL`, `TACT_MCP_TOKEN` | optional | Tact start/finish on every task |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | optional | Commands, confirms and briefs in Telegram |
| `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `SLACK_OWNER_ID` | optional | The same in Slack (`/slack/events`) |
| `GITHUB_TOKEN` | optional | Instead of connecting GitHub in Settings, which is the usual way |
| `WINGMAN_TZ` | optional | Your time zone for briefs (07:00 and 21:00) and the nightly run (03:00) |

## Shortcuts the brain can call

Timers, alarms and reminders are Wingman's own and need nothing. Any shortcut you name, Wingman can run.

## Tact

Wingman runs on the owner's [Tact](https://www.tactmcp.com) account and starts nothing without it. The first thing the
app asks for is that sign-in (a page, no key). From then on:

- **Memory** is Tact's. What you tell Wingman reaches every AI you use, and what they learned about you is here. Forgetting
  something forgets it in both. A copy on the brain keeps it instant, and there when Tact is not.
- **Jobs** are opened and closed in Tact. Your rules, past mistakes and proven ways of working go in front of every agent
  and coding session; the result goes back with its proof.
- **Hand-offs** go both ways. What Claude Code, Cursor or ChatGPT left open shows in Wingman with "Go on"; a coding session
  here leaves a note that they can continue from (`wm-<name>`), under the same project name as the repository.
- Quick requests are written to Tact's log only on a plan with room for it. Things that run every hour use the copy.

`src/brain/core.ts` is all of it. `WINGMAN_TACT=optional` lets you try Wingman without an account.

## Connections

**Settings, Apps and accounts** lists about 85 accounts by the name you know them by, each with its real state. **Connect**
opens that service's own sign-in page. No keys. Most register Wingman themselves; Gmail, Google Calendar, Slack and others
that only let approved partners in go through Composio, which asks you to sign in once and then goes straight on to the
app you wanted. GitHub shows a one-time code to type on github.com. The list is `src/brain/catalog.ts`.

You don't have to go there first: ask for something that needs an account ("what did Anna mail me?") and the sign-in
comes up; the request goes on by itself afterwards. An agent in the background sends one notification and starts again
when you have signed in. `npx tsx src/evals/signins.ts` checks that every offered service still opens its sign-in page.

## Things you didn't start

Requests, reminders, projects, runs, memories and pages carry who started them. **Settings → Not started by you** lists
what Wingman or a test run made, ticks the obvious leftovers, and clears them in one go. Undo works for 30 days.
Live acceptance runs (`src/evals/live.ts`) are labelled, never reach your devices, and remove their own traces.

## Connectors

- Wingman as a remote MCP connector in Claude: call `GET /v1/connector` with your token and add the URL it
  returns. The URL has a secret path segment, so keep it private.
- The iPad hands in Claude Code:
  `claude mcp add --transport http wingman-hands <brain>/mcp/hands --header "Authorization: Bearer <token>"`
- Extra MCP servers for the brain go in `WINGMAN_EXTRA_MCP` (JSON, in the SDK's `mcpServers` shape).
