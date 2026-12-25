# Mom's Mac checklist

On iPadOS 27 none of this needs a Mac: follow SETUP.md. This page is the fallback.

Most of this needs no Mac. CI builds unsigned IPAs and SideStore signs them on the iPad. Use the Mac for
these short sessions only.

## Session 1 (about 20 minutes, once)

1. Plug in the iPad and tap Trust.
2. Install SideStore with iLoader (or AltServer), signed in with your Apple ID.
3. In the same tool, export the pairing file (`*.mobiledevicepairing`). AirDrop it to the iPad, then
   import it in SideStore and in Wingman (Settings, More, Screen control).
4. Unplug. You are done with the Mac.

## On the iPad, not the Mac

1. From the GitHub Actions run of the `ipad` workflow, download `Wingman-ddi.ipa` and
   `iCTRL-Runner.ipa`. Open each with SideStore.
2. In Wingman Setup, enter the brain URL `https://wingman-brain-production.up.railway.app` and the token
   from Railway (service wingman-brain, then Variables, then `WINGMAN_TOKEN`).
3. Turn on Loopback in WireGuard, tap Settings, More, Screen control, Start, then the runner's icon. The dot turns green.

## Only with a paid Apple Developer account (optional)

Make one distribution certificate and two App Store or Ad Hoc profiles (`com.clujkeebs.wingman` and
`com.clujkeebs.wingman.widgets`, with the app group `group.com.clujkeebs.wingman`). Export the
certificate as a .p12 file. Add these GitHub secrets: `BUILD_CERTIFICATE_BASE64`, `P12_PASSWORD`,
`PROVISION_PROFILE_APP_BASE64`, `PROVISION_PROFILE_WIDGETS_BASE64`, `TEAM_ID` and `BUNDLE_PREFIX`. Then run
the `ipad` workflow by hand. Signed builds last a year and do not count against the 3-app limit.
