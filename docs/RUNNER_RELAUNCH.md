# Relaunching the iPad runner with little or no Mac

The hands are OpenMinis' iCTRL runner, an XCUITest bundle. iOS only runs it after a Developer Disk Image
(DDI) is mounted, and the mount is lost on every reboot. Below is every way to bring it back, and what was
tested.

## What was tested and what was not

- Tested here: the protocol (Stardive's Python client against Wingman's runner client), the relay, the
  brain end to end against a fake runner, and an unsigned CI build of the Wingman app.
  `pymobiledevice3` 11.78.1 installs on Linux and offers every command `tools/dock` uses.
- Not tested: a real iPad. No device was reachable from the build machine, so the on-device steps below come
  from iCTRL's, SideStore's and pymobiledevice3's own docs and code, not from a run.

## Options, best first

1. **On the iPad, no computer (recommended).** Wingman's DDI build (`ios/Scripts/add-ddi.sh`, the `ddi` CI
   artifact) has iCTRL's mount screen. After a reboot: turn on Loopback in WireGuard, open Wingman,
   go to Settings, Use my apps, tap Turn on control, then tap the iCTRL runner's icon. The first time needs a
   pairing file, which siboot exports on iPadOS 27 without a computer (see SETUP.md).
2. **Dock mode, any computer over USB or Wi-Fi.** On a Linux, Windows or Mac machine that stays on, run
   `tools/dock/dock.sh` (or the systemd unit beside it). It runs `pymobiledevice3 mounter auto-mount`, then
   `developer dvt xcuitest <runner> --userspace`, and restarts the runner whenever it exits. On iOS 17 and
   later, `--userspace` needs no root.
3. **StikDebug or the iCTRL app.** Each does the same mount but costs one more sideloaded app slot. A free
   Apple ID only allows 3.

## Limits that do not go away

- A free Apple ID signs apps for 7 days. SideStore refreshes them on the iPad, over the same tunnel, before
  they expire.
- A free Apple ID allows 3 apps. The plan is SideStore, the iCTRL runner and Wingman (DDI build).
- The Loopback tunnel takes iOS's only VPN slot, so Tailscale cannot run at the same time. Instead, the app opens
  an outbound WebSocket to the brain (`/v1/relay`) and passes the encrypted iCTRL traffic through it.
- While the runner is down, screen steps wait in the device queue and run when the iPad comes back. API, web
  and Shortcut steps still run.
- The runner IPA from CI is built without iCTRL's iOS 16 shim, because the CI Xcode does not need it. It
  targets iPadOS 17 or later. For iPadOS 16, build it on a Mac with an Xcode that applies the shim.
