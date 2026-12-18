#!/usr/bin/env bash
# Dock mode: keep the iCTRL runner alive from any always-on computer (Linux box, Raspberry Pi, old
# laptop, Windows WSL, or a Mac) that the iPad is plugged into or shares Wi-Fi with.
# On every iPad reboot it re-mounts the Developer Disk Image and relaunches the XCUITest runner, then
# supervises it: if the runner exits, it starts again. Uses pymobiledevice3 (GPL-3.0, installed
# separately: pipx install pymobiledevice3). Commands checked against pymobiledevice3 11.78:
# usbmux list, mounter auto-mount, apps list --userspace, developer dvt xcuitest <bundle> --userspace.
#   ./dock.sh        # no root: uses pymobiledevice3's userspace iOS 17+ tunnel
set -uo pipefail
PMD=${PMD:-pymobiledevice3}
RUNNER_BUNDLE=${RUNNER_BUNDLE:-}            # auto-detected (…xctrunner) when empty
CHECK_EVERY=${CHECK_EVERY:-20}
log() { echo "[dock $(date +%H:%M:%S)] $*"; }


find_runner() {
  [ -n "$RUNNER_BUNDLE" ] && { echo "$RUNNER_BUNDLE"; return; }
  $PMD apps list --userspace 2>/dev/null | grep -oE '"[A-Za-z0-9.\-]*xctrunner[A-Za-z0-9.\-]*"' | tr -d '"' | grep -i ictrl | head -1
}

runner_pid=""
while true; do
  if [ -z "$($PMD usbmux list --simple 2>/dev/null)" ]; then
    log "no iPad visible; waiting"; sleep "$CHECK_EVERY"; continue
  fi
  if [ -z "$runner_pid" ] || ! kill -0 "$runner_pid" 2>/dev/null; then
    log "mounting Developer Disk Image (no-op if mounted)"
    $PMD mounter auto-mount >/tmp/wingman-mount.log 2>&1 || log "mount failed: see /tmp/wingman-mount.log"
    b=$(find_runner)
    if [ -z "$b" ]; then log "iCTRL runner not installed (install iCTRLUITests-Runner.ipa)"; sleep 60; continue; fi
    log "launching runner $b"
    $PMD developer dvt xcuitest "$b" --userspace >/tmp/wingman-runner.log 2>&1 &
    runner_pid=$!
  fi
  sleep "$CHECK_EVERY"
done
