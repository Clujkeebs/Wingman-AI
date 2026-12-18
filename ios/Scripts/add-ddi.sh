#!/bin/bash
# Adds iCTRL's on-device Developer Disk Image mount (Apache-2.0, OpenMinis) to the Wingman app, so a
# free Apple ID needs only 3 apps: SideStore, the iCTRL runner, and Wingman (no separate iCTRL app or
# StikDebug). Copies the DDI sources at a pinned commit, wraps them in #if WINGMAN_DDI, fetches the
# idevice xcframework (MIT), and enables the flag + framework in project.yml.
set -euo pipefail
cd "$(dirname "$0")/.."
REPO=${ICTRL_REPO:-https://github.com/OpenMinis/iCTRL}
COMMIT=${ICTRL_COMMIT:-bd053710b614963fe9dfd50862b596ec791bc7f6}
TMP=$(mktemp -d); git clone -q "$REPO" "$TMP/ictrl"; git -C "$TMP/ictrl" checkout -q "$COMMIT"
mkdir -p Vendor/iCTRL-DDI
for f in "$TMP"/ictrl/iCTRLApp/DDI/*.swift "$TMP/ictrl/iCTRLUITests/Localized.swift" "$TMP/ictrl/iCTRLKit/NetworkTypeMonitor.swift"; do
  out="Vendor/iCTRL-DDI/$(basename "$f")"
  { echo "// Modified by Wingman (2026): wrapped in #if WINGMAN_DDI. Original: OpenMinis/iCTRL @ $COMMIT, Apache-2.0."; echo "#if WINGMAN_DDI"; cat "$f"; echo; echo "#endif"; } > "$out"
done
cp "$TMP/ictrl/LICENSE" Vendor/iCTRL-DDI/LICENSE
# iCTRL's app logger is not copied; route its log calls to the system log.
cat > Vendor/iCTRL-DDI/WingmanShim.swift <<'SWIFT'
#if WINGMAN_DDI
import os
private let ddiLog = Logger(subsystem: "wingman", category: "ddi")
func ictrlLog(_ message: String) { ddiLog.log("\(message, privacy: .public)") }
#endif
SWIFT
(cd "$TMP/ictrl" && ./Scripts/fetch-idevice.sh) && rm -rf Vendor/IDevice.xcframework && cp -R "$TMP/ictrl/Frameworks/IDevice.xcframework" Vendor/
sed -i '' 's/^WINGMAN_DDI_FLAG =.*/WINGMAN_DDI_FLAG = WINGMAN_DDI/' Config/Base.xcconfig
python3 - <<'PY'
import re
s = open("project.yml").read()
s = s.replace("      - path: Wingman\n    dependencies:\n      - target: WingmanWidgets\n",
              "      - path: Wingman\n      - path: Vendor/iCTRL-DDI\n        excludes: [LICENSE]\n    dependencies:\n      - target: WingmanWidgets\n      - framework: Vendor/IDevice.xcframework\n        embed: false\n", 1)
open("project.yml", "w").write(s)
PY
echo "DDI mount added"
