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
   go to Settings, Using my screen and tap Start. The first time needs a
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

## Our version of the runner

CI builds iCTRL at a fixed commit with `ios/Runner/ictrl-wingman.patch`. Pairing, approvals and the checks for iOS
alerts are iCTRL's own and are not changed. The patch adds:

- No more crash on an element whose frame is infinite or not a number.
- The screen size is read again on every read of the screen, so turning the iPad no longer makes valid taps fail.
- `lean:true` on `tap` (with x, y and `settle:false`) and `page_source`, `settle:false` on `launch_app` and
  `open_url`, and `tap_points` for several taps in one call.
- `foreground_unknown:true` when the app in front could not be named. The tree in that reply is not the app's.
- `device_info` also returns `helper_version`, `started_at`, `last_exit` and `pointer`.
- `config {idle_stop: seconds}` ends the helper by itself after that long without a request. Off until it is set, and forgotten
  when the helper ends. `/whoami` does not count as a request.
- The notice that the helper is ready goes into the list without a banner or a sound, because it starts for each stretch of work.

`capabilities` lists `tap_points`, `wingman-lean` and `wingman-pointer`, so a caller can tell it from the plain runner.

`last_exit` says how the run before this one ended:

| Value | Meaning |
| --- | --- |
| `signal:SIGTRAP`, `signal:SIGABRT`, ... | It crashed. The log on the iPad has the last calls before it. |
| `stopped` | It was switched off, from the notice, by a command, or because nobody used it (`idle_stop`). |
| `exit` | It ended by itself, usually because the test session was closed. |
| `none` | No trace: iOS ended it, the iPad restarted, or the volume buttons were held. It can't tell these apart. |

### The pointer

Off by default. It moves the iPad's own pointer to each coordinate tap just before the tap, and never presses.

1. Look at the iPad and send `pointer_test`. The pointer should visit four places. A reply of `ok:true` only means
   that iPadOS took the moves, so what you see decides. If nothing shows, try `pointer_test {mode:"hover"}`.
2. If you saw it in the default mode, send `config {pointer:true}`. It stays on after a restart. `config {pointer:false}` ends it.

It adds about 0.2 to 0.6 seconds to each tap. It is refused when a move takes more than 0.45 seconds here, and stops
by itself after three refused moves in a row. `device_info` shows the state.

### Building it

- `ios/Runner/build.sh <new folder>` on a Mac does what CI does. Add `--unpatched` for iCTRL exactly as published.
  In CI, run the **ipad** workflow by hand and tick the box; such a run can't be released.
- To change the patch: apply it to a clone at the commit in `build.sh`, edit, run `git add -N .`, then
  `git diff --binary > ios/Runner/ictrl-wingman.patch`. Raise `ios/Runner/version`: the release stops if the helper changed and
  its version did not go up, or if its bundle id differs from the one that is out.

### Still to test on the iPad

- Ask for something on the screen, then swipe Wingman out of the app switcher. The "Automation Running" label must go within about
  three minutes. With "Stay ready all the time" on it stays.
- `device_info` before and after the update: `device_id` must be the same, and no new pairing request may appear.
- Taps on a grid of known targets, for example Calculator, in portrait, both landscapes and a moved Stage Manager window.
  If only landscape misses, iCTRL's commit 540308a has the fix to bring over.
- `pointer_test`, as above.
