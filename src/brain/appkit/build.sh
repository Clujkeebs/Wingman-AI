#!/bin/bash
# Runs on a Mac at GitHub. Builds the iPhone and iPad project that lies here into an app file without a signature. SideStore puts the owner's
# own signature on it when they install it.
set -euo pipefail
OUT="${OUT:-$PWD/out}"; mkdir -p "$OUT"
if [ -f project.yml ]; then command -v xcodegen >/dev/null || HOMEBREW_NO_AUTO_UPDATE=1 brew install -q xcodegen >/dev/null; xcodegen generate --quiet || { echo "error: project.yml can't be read by xcodegen"; exit 1; }; fi
WS=$(ls -d ./*.xcworkspace 2>/dev/null | head -1 || true); PR=$(ls -d ./*.xcodeproj 2>/dev/null | head -1 || true)
if [ -n "$WS" ]; then IN=(-workspace "$WS"); elif [ -n "$PR" ]; then IN=(-project "$PR"); else echo "error: there is no project.yml and no .xcodeproj at the top of this folder"; exit 1; fi
SCHEME="${SCHEME:-$(xcodebuild -list -json "${IN[@]}" 2>/dev/null | python3 -c 'import json,sys; d=json.load(sys.stdin); d=d.get("workspace") or d["project"]; print((d.get("schemes") or [""])[0])')}"
[ -n "$SCHEME" ] || { echo "error: the project has no scheme"; exit 1; }
echo "Building $SCHEME"
make_it() { # sdk, destination, log
  xcodebuild "${IN[@]}" -scheme "$SCHEME" -configuration Release -sdk "$1" -destination "$2" -derivedDataPath build CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY= build > "$3" 2>&1 && return 0
  echo "== what failed =="; grep -E "error: |fatal error" "$3" | sed "s|$PWD/||g" | sort -u | head -40; [ -n "$(grep -E 'error: |fatal error' "$3" || true)" ] || tail -40 "$3"; return 1
}
make_it iphoneos "generic/platform=iOS" build.log
APP=$(ls -d build/Build/Products/Release-iphoneos/*.app 2>/dev/null | head -1 || true); [ -n "$APP" ] || { echo "error: the build made no app"; exit 1; }
rm -rf Payload; mkdir Payload; cp -R "$APP" Payload/; zip -qry "$OUT/app.ipa" Payload; echo "Made $(basename "$APP"), $(du -h "$OUT/app.ipa" | cut -f1)"

# A look at it, when that was asked for. It never spoils a build that worked.
if [ -f .look ]; then (
  set +e; make_it iphonesimulator "generic/platform=iOS Simulator" look.log || exit 0
  SIM=$(ls -d build/Build/Products/Release-iphonesimulator/*.app | head -1); ID=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$SIM/Info.plist")
  for KIND in iPad iPhone; do
    DEV=$(xcrun simctl list devices available -j | python3 -c "import json,sys; d=json.load(sys.stdin)['devices']; a=[x['udid'] for k in sorted(d, reverse=True) if 'iOS' in k for x in d[k] if x['name'].startswith('$KIND')]; print(a[0] if a else '')"); [ -n "$DEV" ] || continue
    xcrun simctl boot "$DEV"; xcrun simctl bootstatus "$DEV" -b >/dev/null 2>&1; xcrun simctl install "$DEV" "$SIM" && xcrun simctl launch "$DEV" "$ID" >/dev/null; sleep 12
    xcrun simctl io "$DEV" screenshot "$OUT/$KIND.png" >/dev/null 2>&1; xcrun simctl shutdown "$DEV"
  done ) || true; fi
