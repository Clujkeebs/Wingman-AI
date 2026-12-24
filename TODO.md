# Wingman: what the owner still does

Everything below needs your hands, your accounts or your devices. The rest is done or automatic.

## 1. Put the real app on the iPad (Windows PC once, then never again)
- [ ] PC: install Apple's driver (`winget install -e --id Apple.AppleMobileDeviceSupport`) and iloader from iloader.app.
- [ ] iPad: WireGuard with Loopback on. Then plug in, and in iloader choose Install SideStore and export the pairing file.
- [ ] iPad: trust your Apple Account, turn on Developer Mode, add the Wingman source in SideStore, install Wingman and iCTRL Runner, connect.
- No PC around? `docs/SETUP.md` has the route that runs on the iPad alone.
- Check: Wingman opens and "What needs my attention today?" gets an answer.

## 2. Let Wingman use your other apps
- [ ] In Wingman: Settings > Use my apps. Two setup steps once (the pairing file from iloader is in Files > Downloads), then one button after each restart.
- [ ] Open iCTRL Runner, then Settings > Use my apps > Pair with your brain, and tap Allow.
- Check: say "Open Notes" and Notes opens.

## 3. Connect your accounts (one sign-in each, no keys)
- [ ] On Home, tap Connect for Tact (your memory), Gmail, Slack and more, and GitHub. GitHub is what lets Wingman improve itself.
- Check: the card on Home is gone.

## Caveats
- Nobody has run the whole chain on your iPad yet. siboot says it was tested on an iPhone with iOS 27.2.1. If a step fails, send Wingman the exact error.
- A free Apple Account signs apps for 7 days. Open SideStore once a week with Loopback on, or tap Refresh All.
