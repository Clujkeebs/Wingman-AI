# Wingman: what the owner still does

Everything below needs your hands, your accounts or your devices. The rest is done or automatic.

## 1. Get Wingman on the iPad (2 minutes, nothing to install)
- [ ] On the iPad, open the "Open Wingman" page and tap Open Wingman (Safari signs you in).
- [ ] Share > Add to Home Screen. Use that icon from now on. Updates arrive by themselves.
- Check: "What needs my attention today?" gets an answer.

## 2. Optional, only if you want Wingman to tap through your other iPad apps
- Needs the sideloaded app: a computer once, iloader, SideStore, LocalDevVPN, then the source
  `https://github.com/Clujkeebs/Wingman-AI/releases/download/ios-latest/source.json`. Updates are one tap in SideStore.

## 3. Connect your accounts (in the app or the web app, one tap each)
- [ ] Settings > Context and Tact > Connect Tact MCP (fixes the one failing live check).
- [ ] Web app Settings > Connections > Connect Railway, so Wingman can see and fix your deployments.
- [ ] Optional: Settings > Connect ChatGPT if you want ChatGPT answers.

## 4. Secrets only you can create
- [ ] GitHub fine-grained token for Clujkeebs/Wingman-AI (Contents and Pull requests: read and write). Add it on Railway as `GITHUB_TOKEN` so nightly self-fixes open pull requests.

## 5. If you did step 2: pair the device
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
