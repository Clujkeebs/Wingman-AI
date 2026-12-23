# Wingman: what the owner still does

Everything below needs your hands, your accounts or your devices. The rest is done or automatic.

## 1. Put the real app on the iPad (Windows PC once, then never again)
- [ ] PC: install Apple's driver (`winget install -e --id Apple.AppleMobileDeviceSupport`) and iloader from iloader.app.
- [ ] iPad: WireGuard with Loopback on. Then plug in, and in iloader choose Install SideStore and export the pairing file.
- [ ] iPad: trust your Apple Account, turn on Developer Mode, add the Wingman source in SideStore, install Wingman and iCTRL Runner, connect.
- No PC around? `docs/SETUP.md` has the route that runs on the iPad alone.
- Check: Wingman opens, the dot under the greeting is green, "What needs my attention today?" gets an answer.

## 2. Let Wingman use your other apps
- [ ] In Wingman: Settings > Use my apps. Two setup steps once, then one button after each restart.
- [ ] Open iCTRL Runner, then Settings > Pair this device and tap Allow.
- Check: say "Open Notes" and Notes opens.

## 3. Connect your accounts (in the app or the web app, one tap each)
- [ ] Settings > Context and Tact > Connect Tact MCP (fixes the one failing live check).
- [ ] Web app Settings > Connections > Connect Railway, so Wingman can see and fix your deployments.
- [ ] Optional: Settings > Connect ChatGPT if you want ChatGPT answers.

## 4. Secrets only you can create
- [ ] GitHub fine-grained token for Clujkeebs/Wingman-AI (Contents and Pull requests: read and write). Add it on Railway as `GITHUB_TOKEN` so nightly self-fixes open pull requests.

## 5. Decisions
- [ ] Autopilot is paused. Say "resume autopilot" when you want background projects running again.
- [ ] Platen has no deployment and Vibemas's service is deleted on Railway: redeploy or drop them.
- [ ] Good Boy Walks and the bass site use made-up prices and contact details: give real ones or take them down.
- [ ] 15+ old "Needs you" items: tick off the ones that no longer matter.

## Caveats
- Nobody has run the whole chain on your iPad yet. siboot says it was tested on an iPhone with iOS 27.2.1. If a step fails, send Wingman the exact error.
- A free Apple Account signs apps for 7 days. Open SideStore once a week with Loopback on, or tap Refresh All.
