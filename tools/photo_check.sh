#!/bin/bash
# The app itself, installed and allowed to see the simulator's photos, finds and reads some and writes down what worked (PhotoCheck in
# Fixture.swift). `simctl privacy` alone doesn't always count for photos, so the simulator's own list of permissions is written too.
# Usage: photo_check.sh <simulator id> <Wingman.app>
UDID=$1; APP=$2; BID=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$APP/Info.plist")
DB="$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Library/TCC/TCC.db"
up() { xcrun simctl boot "$UDID" 2>/dev/null; xcrun simctl bootstatus "$UDID" -b > /dev/null; }
rows() { sqlite3 -header "$DB" "select * from access where service like '%Photos%'" 2>&1 | cut -c1-300; }
try() {
  xcrun simctl terminate "$UDID" "$BID" 2>/dev/null
  SAID="$(xcrun simctl get_app_container "$UDID" "$BID" data)/Documents/photo-check.txt"; rm -f "$SAID"
  xcrun simctl launch "$UDID" "$BID" -WingmanScreens photocheck
  for i in $(seq 1 120); do grep -q "^end$" "$SAID" 2>/dev/null && break; sleep 2; done
  echo "== with photos ($1)"; cat "$SAID"; echo
  grep -q "^end$" "$SAID" || stuck
  grep -q "^permission 3$" "$SAID"
}
# It never finished: is it still running, and where does it stand?
stuck() {
  local pid; pid=$(pgrep -f "Wingman.app/Wingman" | head -1); echo "still running: ${pid:-no}"
  if [ -n "$pid" ]; then ps -o %cpu,time -p "$pid"; sample "$pid" 3 -mayDie 2>/dev/null | sed -n '/Call graph/,/Total number/p' | cut -c1-200 | head -160; fi
  ls -t ~/Library/Logs/DiagnosticReports/Wingman* 2>/dev/null | head -1 | xargs -I{} head -c 6000 {}
}
good() { grep -q "^end$" "$SAID" && ! grep -q "^FAILED" "$SAID"; }
write() { # the columns differ from one iOS to the next
  local cols; cols=$(sqlite3 "$DB" "select group_concat(name) from pragma_table_info('access')"); echo "columns: $cols"
  sqlite3 "$DB" "delete from access where client='$BID' and service like '%Photos%'"
  for s in kTCCServicePhotos kTCCServicePhotosAdd; do sqlite3 "$DB" "insert into access(service,client,client_type,auth_value,auth_reason,auth_version,flags) values('$s','$BID',0,2,2,$1,0)"; done
}
# A permission belongs to a signature, and the build has none.
codesign --force --deep --sign - "$APP" 2>&1 | tail -3; codesign -dv "$APP" 2>&1 | grep -E "Identifier|Signature"
up; xcrun simctl uninstall "$UDID" "$BID" 2>/dev/null; xcrun simctl install "$UDID" "$APP"
# `simctl privacy` writes an older kind of permission, which iOS 18 doesn't count for photos.
xcrun simctl privacy "$UDID" grant photos "$BID"
echo "== what Apple's recognition sees in them, on this Mac"
swift "$(dirname "$0")/see_check.swift" "$HOME/Library/Developer/CoreSimulator/Devices/$UDID/data/Media/DCIM/100APPLE" 2>&1 | tail -20
for version in 2 1; do
  xcrun simctl shutdown "$UDID"; sleep 2; write $version; up; rows
  try "written, version $version" && { good; exit; }
done
echo "The simulator allowed no photos in any way."; exit 1
