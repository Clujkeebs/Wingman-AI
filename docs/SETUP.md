# Setup

## Native Wingman on iPhone and iPad

For a private native install without keeping a Mac, use
[internal TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/add-internal-testers)
with a signed build uploaded by the Apple Developer team. An unsigned CI artifact is a build for
testing and packaging, not an install link. No public App Store listing is needed for internal beta
testing. If you do not have Apple signing set up, use the browser option below while that is arranged.

1. Open the installed Wingman app. Keep the prefilled Railway server, enter your Wingman owner key
   from Railway and tap **Save and connect**. Do not send the key to anyone. Check for **Live**.
2. In **Ask**, tap **Connect ChatGPT**. If required, turn on device-code login in ChatGPT's Security
   settings. Enter the short code only on OpenAI’s sign-in page. Return to Wingman and check that
   it says **ChatGPT connected**.
3. Tap **Try a planning question**, edit the prompt if you like and send it. Check for an answer
   in Wingman and an entry in **History**. Then tap the microphone and allow Speech Recognition
   and Microphone if you want to test a spoken question. Neither step needs a device runner.
4. **New chat** leaves previous answers in History. **Setup → Disconnect ChatGPT** signs your
   server out. **Setup → Listening** lets you explicitly opt in to the wake phrase. iPadOS can
   interrupt or suspend audio; do not rely on the microphone for unattended tasks.

The native app uses [Codex device login](https://developers.openai.com/codex/auth/) and your plan’s Codex allowance. The official CLI keeps its sign-in in the private Wingman storage volume.

**Command** uses ChatGPT for reasoning, multi-step screen control, Autopilot and optional dictation polish when connected. Simple commands such as opening Notes take a direct path. Voice recognition and the runner stay separate. Ask uses up to five earlier exchanges and can accept a photo. Temporary photos are removed after processing. The server keeps History. ChatGPT usage is subject to Codex plan limits. **Setup → Assistant** controls model choice, screenshots and unattended device access. Both device options default off. The normal numbered display text is sent to Codex for device tasks.

**Context and Tact** shows personal facts and lessons. Swipe a row to forget it locally. Start fresh clears the recent conversation across devices. Tact learns locally without a login. Connecting Tact MCP also sends redacted requests, corrections and summaries to Tact. Return to Wingman after browser authorization.

Try “Autopilot: prepare a three-part checklist for tomorrow and save a draft.” Open **Runs**, resume if paused, and open **Drafts**. Use **Runs → +** to send a task to a specific device or repeat it daily, on weekdays, or on Mondays in your current time zone. Swipe a schedule to end it. Jobs already queued have their own stop buttons. For a device test, pair the runner and use “Open Calculator and tap 7.” Verify the screen changed. On an iPad keep the relay active while the runner is in use. Requests involving sensitive buttons require your confirmation. Autopilot cannot grant that confirmation itself.

## Optional browser access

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
  in Setup (Pair this device, then Allow on the device). Say "on my phone" or "on the iPad" to pick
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
