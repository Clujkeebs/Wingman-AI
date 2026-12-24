#!/usr/bin/env bash
# Builds the helper (OpenMinis' iCTRL runner) for sideloading, on a Mac with Xcode and xcodegen.
#   ios/Runner/build.sh <new folder>             with Wingman's patch
#   ios/Runner/build.sh <new folder> --unpatched exactly as iCTRL published it
# The IPAs end up in <new folder>/release.
set -euo pipefail
COMMIT=bd053710b614963fe9dfd50862b596ec791bc7f6   # the commit Stardive vendors too
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$1"
# A build machine can lose the internet for a moment.
for try in 1 2 3 4; do git clone "${ICTRL_REPO:-https://github.com/OpenMinis/iCTRL}" "$OUT" && break; [ "$try" = 4 ] && exit 1; sleep $((try * 15)); done
cd "$OUT"
git checkout -q "$COMMIT"
[ "$(git rev-parse HEAD)" = "$COMMIT" ]
if [ "${2:-}" = --unpatched ]; then
  python3 "$HERE/makefile.py" Makefile
else
  git apply --check "$HERE/ictrl-wingman.patch"
  git apply "$HERE/ictrl-wingman.patch"
  "$HERE/test.sh" .
  python3 "$HERE/makefile.py" Makefile "$HERE/version" "$HERE/ictrl-wingman.patch"
fi
[ "${WINGMAN_NO_BUILD:-}" = 1 ] && exit 0   # everything up to here also runs on Linux
./Scripts/fetch-idevice.sh
make ipa UNSIGNED=1
python3 "$HERE/check.py" release/iCTRLUITests-Runner.ipa
