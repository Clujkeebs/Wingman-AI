#!/bin/sh
# Checks the patched helper's own logic, without a device: ios/Runner/test.sh <patched iCTRL folder>
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$1
tmp=$(mktemp -d "${TMPDIR:-/tmp}/wingman-runner.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
cp "$here/tests.swift" "$tmp/main.swift"
"${SWIFTC:-swiftc}" -module-cache-path "$tmp/cache" "$root/iCTRLUITests/WingmanSafe.swift" "$tmp/main.swift" -o "$tmp/tests"
"$tmp/tests" "$tmp"

# The calls sit in XCTest code that can't be compiled here. One that got lost would still build.
wired() {
    grep -qF -- "$2" "$root/$1" || { echo "not wired: $1 lacks $2" >&2; exit 1; }
}
a=iCTRLUITests/ActionHandler.swift
wired $a 'if method == "tap_points" { return tapPoints(params) }'
wired $a 'PointerGlide.shared.glide(to: CGPoint(x: x, y: y), screen: pointSize)'
wired $a 'if Self.freshSizeReads.contains(method) { refreshPointSize() }'
wired $a '"last_exit": .string('
wired $a 'out["foreground_unknown"] = .bool(true)'
wired iCTRLUITests/iCTRLUITests.swift 'PointerGlide.shared.turn(on)'
wired iCTRLUITests/iCTRLUITests.swift '(SIGTRAP, "SIGTRAP")'
wired iCTRLUITests/iCTRLUITests.swift 'self.idleStop.request()'
wired iCTRLUITests/iCTRLUITests.swift 'self?.stopIfIdle()'
wired iCTRLUITests/iCTRLUITests.swift 'if let seconds = params?["idle_stop"]?.intValue { idleStop.set(seconds) }'
wired iCTRLUITests/iCTRLUITests.swift 'postStatusNotification(detail: L10n.t(.localOnlyBody), silent: true)'
wired iCTRLUITests/XCTestPrivate-Bridging-Header.h '#import "WingmanPointer.h"'
wired $a 'cmd.lean == true ? knownForegroundBundleId() : resolveForegroundBundleId()'
wired $a 'ForegroundApp.frontSnapshot(maxDepth: levels, maxChildren: children)'
wired $a 'result["front_unnamed"] = .bool(true)'
wired iCTRLUITests/ForegroundApp.m 'return [self boundedSnapshotOfElement:axElement maxDepth:maxDepth maxChildren:maxChildren];'
for tag in tap_points wingman-lean wingman-pointer wingman-front; do wired iCTRLKit/RPCMethod.swift "\"$tag\","; done
# A frame straight into Int(…) is the crash this patch fixes.
if grep -nE '[^a-zA-Z]Int\([a-zA-Z$][a-zA-Z0-9_.$]*\.(minX|minY|midX|midY|width|height)( \* 2|\.rounded\(\))?\)' "$root/$a"; then
    echo "a frame still goes into Int(…) unchecked" >&2; exit 1
fi
# The glide has to come before the captures and the alert checks, and there must be no press in the pointer code.
awk '/PointerGlide.shared.glide\(to: CGPoint/{g=NR} /pageCheck = blind/{b=NR} /result = dispatchInner\(method/{d=NR} END{exit !(g&&g<b&&b<d)}' "$root/$a"
awk '/private func tapPoints/{t=NR} t&&/shared.glide/{g=NR} g&&/systemAlertUp\(\)/{s=NR} s&&/tapSequence\(/{ok=1; exit} END{exit !ok}' "$root/$a"
if grep -niE 'pressButton|pressDown|liftUp|clickAt|\.tap\(' "$root"/iCTRLUITests/WingmanPointer.m "$root"/iCTRLUITests/PointerGlide.swift; then
    echo "the pointer must never press" >&2; exit 1
fi
echo "Wingman's helper patch: checks passed"
