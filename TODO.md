# Wingman: what the owner still does

Everything below needs your hands, your accounts or your devices. The rest is done or automatic.

## 1. Get the app on the iPad (once, about 30 minutes, needs a computer once)
- [ ] On a Mac, Windows or Linux computer, install iloader (github.com/nab138/iloader). Plug in the iPad with a cable, tap Trust on the iPad.
- [ ] In iloader, sign in with a free Apple ID and choose Install SideStore. It also puts the pairing file on the iPad.
- [ ] On the iPad: Settings > General > VPN & Device Management, trust your Apple ID. Settings > Privacy & Security > Developer Mode on, restart.
- [ ] Install LocalDevVPN from the App Store and turn it on. SideStore needs it to install and refresh apps.
- [ ] SideStore > Sources > + > `https://github.com/Clujkeebs/Wingman-AI/releases/download/ios-latest/source.json`
- [ ] Get Wingman. Get iCTRL Runner if Wingman should use your other apps.
- [ ] Open the "Open Wingman" page and tap Open in the Wingman app. Allow microphone and speech recognition.
- Check: the dot under the greeting is green and "What needs my attention today?" gets an answer.

## 2. Keep it running
- [ ] Open SideStore about once a week (free Apple IDs expire apps after 7 days; SideStore re-signs them).
- [ ] When Wingman shows "Wingman 0.4.x is ready", tap Open, then Update in SideStore.
- Free Apple ID limit: 3 sideloaded apps at once (SideStore, Wingman, iCTRL Runner). Don't add StikDebug as well.

## 3. Connect your accounts (in the app or the web app, one tap each)
- [ ] Settings > Context and Tact > Connect Tact MCP (fixes the one failing live check).
- [ ] Web app Settings > Connections > Connect Railway, so Wingman can see and fix your deployments.
- [ ] Optional: Settings > Connect ChatGPT if you want ChatGPT answers.

## 4. Secrets only you can create
- [ ] GitHub fine-grained token for Clujkeebs/Wingman-AI (Contents and Pull requests: read and write). Add it on Railway as `GITHUB_TOKEN` so nightly self-fixes open pull requests.

## 5. Let Wingman use your other apps (optional)
- [ ] Settings > Pair this device, tap Allow in the runner.
- [ ] After every iPad restart: LocalDevVPN on, mount the developer image (Settings > Developer image), open iCTRL Runner.
- Check: say "Open Notes" and Notes opens.

## 6. Decisions
- [ ] Autopilot is paused. Say "resume autopilot" when you want background projects running again.
- [ ] Platen has no deployment and Vibemas's service is deleted on Railway: redeploy or drop them.
- [ ] Good Boy Walks and the bass site use made-up prices and contact details: give real ones or take them down.
- [ ] 15+ old "Needs you" items: tick off the ones that no longer matter.

## Caveat
- Your iPad runs iPadOS 27.2. SideStore's pairing has been confirmed up to iOS 26; if iloader or SideStore fails on 27, tell Wingman the exact error.
