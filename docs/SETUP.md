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
(on Windows also [iTunes](https://www.apple.com/itunes/download/win64)), plug in the iPad, sign in, choose **Install SideStore (Stable)**.
Then trust the account and turn on Developer Mode.

siboot is a separate open-source project. Never use a copy from another site: it asks for your Apple Account.

### Wingman

1. In SideStore, open **Sources**, tap **+** and add `https://github.com/Clujkeebs/Wingman-AI/releases/download/ios-latest/source.json`. Install **Wingman**.
2. Open your Wingman key page and tap **Open in the Wingman app**, then confirm. Or tap **Paste my Wingman link** on the welcome screen. The green dot under the greeting means it is connected.
3. In ChatGPT, open **Settings → Security** and enable device code login if needed. In Wingman, open **Settings → Your AIs → Sign in with ChatGPT**. Paste the temporary code only at auth.openai.com. Return to Wingman and choose **Use ChatGPT as default assistant**. If you use local answers, choose **Switch from local answers to ChatGPT** instead.
4. Just talk or type on the home screen. **Settings → Your AIs → Default assistant and photo settings → Ask ChatGPT about photos** switches to read-only ChatGPT answers (the photo button then attaches a picture); tap the ChatGPT chip for a new conversation. **Settings → Your AIs → Disconnect ChatGPT** signs the server out.
5. Talk through your choices. Change them later in **Settings → What it may do alone**. You can delete an old iCTRL Runner. Wingman opens apps, runs Shortcuts and uses its browser and connected accounts. iPadOS does not allow it to tap inside other apps.

You can also start without a sign-in. **Settings → Your AIs** lets you pair a server later or choose Qwen. To reuse a model from another app, export a supported single GGUF file to Files, then choose **Import GGUF from Files** and **Use here**. If export is unavailable, download a listed model. iOS keeps other apps’ downloads private.

**Settings → Notifications** shows delivery settings. Schedule a test and lock the device. iOS can delay alerts in Focus or Scheduled Summary. See [Calls and meetings](CALLS.md) for voice setup.

The native app uses [Codex device login](https://developers.openai.com/codex/auth/) and your plan’s Codex allowance. The official CLI keeps its sign-in in the private Wingman storage volume.

**Command** can use ChatGPT for reasoning, web tasks and dictation polish when connected. Simple commands such as opening Notes take a direct path. Ask uses up to five earlier exchanges and can accept a photo. Temporary photos are removed after processing. The server keeps History. ChatGPT usage is subject to Codex plan limits. **Settings → Your AIs → Default assistant and photo settings** controls model choice, screenshots and unattended device access. Both device options default off. The normal numbered display text is sent to Codex for device tasks.

**Context and Tact** shows personal facts and lessons. Swipe a row to forget it locally. Start fresh clears the recent conversation across devices. Tact learns locally without a login. Connecting Tact MCP also sends redacted requests, corrections and summaries to Tact. Return to Wingman after browser authorization.

Try “make an agent that checks the weather every morning at 7 and tells me what to wear”. It appears in the list on the left; tap it to talk to it and see its browser. **Activity** holds history, drafts, schedules and what Wingman improved about itself. For a device test, say “Open Calculator.”

## On a computer

Open `https://wingman-brain-production.up.railway.app/app` in a browser on the Mac or PC. It shows six digits. Say "connect my
computer" and the digits to Wingman on the iPad or iPhone, and it is in. More in [EVERYDAY](EVERYDAY.md#on-your-computer). In Chrome
and Edge, "Install" in the address bar gives it a window and an icon of its own.

## Your iPad: iPad Air (5th generation), iPadOS 27.2.1

- Install the Wingman IPA.
- No paid Apple Developer account is needed. SideStore signs with any free Apple ID (the one you use for
  the App Store works, or make a free one). Apps last 7 days, and SideStore refreshes them on the iPad.

## Flow: dictation that types for you

Switch the dot (app or web) to **Flow**, or say "type ...", "write this: ...", "dictate ...". Wingman removes
ums and repeats, applies "no wait / actually / scratch that" corrections, handles "new line", "new
paragraph", "bullet", "comma", "question mark", fixes capitalization, and matches the app: casual in
Messages and WhatsApp, formal in Mail and Notes. Say "and send" to press return after typing (your rules
still apply to sending).
- "add Kestrel to my dictionary" teaches it how a word is written.
- "when I say my address, type 12 Oak Street" makes a snippet.
- Use the **Wingman keyboard**:
  add it in Settings → General → Keyboard → Keyboards, allow Full Access, and switch to it in any field.
  Anything you dictate in Flow mode is inserted at the cursor while it is up.
- The web dot copies the result to the clipboard when no device typed it.

## Two devices and a second screen

- Install Wingman on the iPad and the iPhone. Say “on my phone” or “on the iPad” to pick one.
- Second screen: on iPad, Settings → Open the second window, then drag it to the external monitor (Stage
  Manager). On iPhone, plug into a display and the HUD shows there instead of a mirror. On a computer, open `/app`.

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
| `WINGMAN_CONTACT` | optional | The mail address on the privacy and terms pages |
| `WINGMAN_SEARCH_GOOGLE`, `WINGMAN_SEARCH_BING` | optional | The words that show Google Search Console and Bing whose site it is ([the website](SITE.md)) |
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

## Update the app and keep your models

Update the existing entry in SideStore with the same Apple account and bundle identifier. Leave Wingman installed. Deleting it can delete its local files. The app and its downloaded models are separate. An update to the app can include new skills and local rules without changing the weights.

In **Settings → Your AIs**, let Wingman check the installed version. If it says **Winglet Beta 2**, you already have the current task model. Quick Beta 1 is current too. If it says **Winglet Beta 1**, use **Update to Beta 2 · 140 MB** on Wi-Fi. Keep the app open and allow about 1.8 GB of temporary space. Wingman verifies the changes and the resulting file before replacing the old one. If an update fails you can retry. Leave an unrecognized model in place. This patch only applies to the original Winglet Beta 1 download.

### If you are installing a model for the first time

Under **Settings → Your AIs**, use **Get** for a background download. If that fails, open **Download options → Download in parts on Wi-Fi**. Leave Wingman on screen. Each 32 MiB section is saved separately from the background session. After a pause, choose **Resume**. The app checks the completed model against the published SHA-256 before installing it.

If you already saved a release file in Safari, go to **Your AIs → Qwen, import a model or use my computer → Import GGUF from Files**. An exact Winglet or Quick release file is recognized automatically. Importing a file requires enough space for a separate copy.

## Choose who answers

Tap the AI name by the message field. Device choices stay on the device. The computer option uses your configured model server. Server choices change the default for Wingman and agents using that default. To keep a different AI on an agent, open its name and choose its AI. Background agents need a server model. Check the label on an individual reply to see which source actually answered. A usage percentage is the provider's allowance for the period.

Use **Skills** beside the attachment controls to preview a template and put it in a draft for editing. Press ⌘K for actions, ⌘L to write, ⌘[ to return to an agent or group and ⇧⌘S to start the screen sharing prompt. Closing a question leaves it unanswered. Open it again to respond before it expires.

## Give an agent files on a virtual machine

On an existing Windows VM, open your server's `/app` in a browser. Tell Wingman on your paired iPad “connect my computer” with the six digits. In the VM's browser open **Settings → Computers** and follow the PC helper setup. On iPad, tap the agent's name, open **Details → Computer files** and select that computer. When it is disconnected, file requests wait for that machine to be available or fail. Automatic selection can use another computer.

This selects where the agent's computer file tools run. Its server process and browser still run on the server. Use a dedicated VM account and limit shared folders to files you want accessible.
