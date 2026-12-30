#!/bin/bash
# A clean, isolated Mac only. Never uses an existing simulator as the test device.
set -euo pipefail
test "$#" = 1 || { echo "Usage: bash validate.sh /clean/source-export"; exit 64; }
test "$(uname -s)" = Darwin || { echo "Requires macOS with Xcode and iPad Simulator"; exit 69; }
here="$(cd "$(dirname "$0")" && pwd)"
for cmd in python3 xcrun xcodebuild xcodegen shasum; do command -v "$cmd" >/dev/null; done
work="$(mktemp -d)"
echo "Validation scratch: $work"
python3 "$here/stage.py" "$1" "$work/input"
test -f "${WINGLET_QUICK_TEST_FILE:?supply the already published Quick fixture before starting}"
echo "7eff8b9aba57fc45700851a9228f4bc95108d8a4d8363248723a77902b3e1ead  $WINGLET_QUICK_TEST_FILE" | shasum -a 256 -c - >/dev/null
export WINGLET_QUICK_TEST_FILE="$(cd "$(dirname "$WINGLET_QUICK_TEST_FILE")" && pwd)/$(basename "$WINGLET_QUICK_TEST_FILE")"
test "$(xcrun --sdk iphonesimulator --show-sdk-version | cut -d. -f1)" -ge 18
cd "$work/input/ios"
xcodebuild -version
xcodegen generate
xcodebuild -project Wingman.xcodeproj -scheme Wingman -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath "$work/derived" \
  ARCHS='arm64 x86_64' ONLY_ACTIVE_ARCH=NO CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  build-for-testing >"$work/build.log" 2>&1 || { echo "Build failed. Inspect build.log locally."; exit 1; }
runner=( "$work"/derived/Build/Products/*.xctestrun )
test "${#runner[@]}" -eq 1 && test -f "${runner[0]}" || exit 1
pair="$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
devices=json.load(sys.stdin)["devices"]
choices=[(tuple(map(int,k.split("iOS-")[-1].split("-"))),k,x["deviceTypeIdentifier"])
         for k,v in devices.items() if re.search(r"\.iOS-[0-9-]+$",k)
         for x in v if x.get("deviceTypeIdentifier","").split(".")[-1].startswith("iPad")]
if not choices or max(choices)[0][0]<18:sys.exit("No eligible iPad simulator")
print(*max(choices)[1:])')"
read -r runtime type <<<"$pair"
UDID="$(xcrun simctl create "Wingman-89-$$" "$type" "$runtime")"
[[ "$UDID" =~ ^[0-9a-fA-F-]{36}$ ]] || exit 1
server=""
cleanup(){
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
  xcrun simctl delete "$UDID"
}
trap cleanup EXIT
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b
python3 ../tools/slow_files.py >"$work/loopback.log" 2>&1 &
server=$!
sleep 1
kill -0 "$server" || { echo "Loopback fixture failed, aborting"; exit 1; }
xcodebuild test-without-building -xctestrun "${runner[0]}" -destination "id=$UDID" \
  -parallel-testing-enabled NO -test-timeouts-enabled YES -maximum-test-execution-time-allowance 420 \
  >"$work/tests.log" 2>&1 || { echo "XCTest failed. Inspect tests.log locally."; exit 1; }
python3 "$here/check-log.py" "$work/tests.log"
