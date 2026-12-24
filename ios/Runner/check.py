#!/usr/bin/env python3
"""Check a built helper. Usage: check.py <new.ipa> [<released.ipa>]

The bundle ids must stay those of the released helper, or SideStore installs a second one next to it and
the pairing is lost. A helper with another patch needs a higher version, or SideStore never offers it.
"""
import plistlib
import re
import sys
import zipfile

ID = "com.openminis.ictrl.uitests.xctrunner"


def info(path):
    """The Info.plists of the app and of the test bundle inside it."""
    with zipfile.ZipFile(path) as z:
        def one(pattern):
            found = [n for n in z.namelist() if re.fullmatch(pattern, n)]
            if len(found) != 1:
                sys.exit(f"::error::{path}: expected one {pattern}, found {found}")
            return plistlib.loads(z.read(found[0]))
        return one(r"Payload/[^/]+\.app/Info\.plist"), one(r"Payload/[^/]+\.app/PlugIns/[^/]+\.xctest/Info\.plist")


def version(plist):
    return [int(n) for n in f"{plist['CFBundleShortVersionString']}.0.0".split(".")[:3]] + [int(plist["CFBundleVersion"])]


app, tests = info(sys.argv[1])
for name, plist in (("app", app), ("test bundle", tests)):
    if plist["CFBundleIdentifier"] != ID:
        sys.exit(f"::error::The {name}'s bundle id is {plist['CFBundleIdentifier']}, not {ID}")
if len(sys.argv) > 2:
    old, _ = info(sys.argv[2])
    if old["CFBundleIdentifier"] != app["CFBundleIdentifier"]:
        sys.exit("::error::The bundle id differs from the released helper's")
    if version(app) < version(old) or (app.get("WingmanPatch") != old.get("WingmanPatch") and version(app) == version(old)):
        sys.exit(f"::error::The helper changed but its version did not go up. Raise ios/Runner/version ({version(old)} is out)")
print(f"Helper ok: {ID} {app['CFBundleShortVersionString']} ({app['CFBundleVersion']}), patch {app.get('WingmanPatch', 'none')}")
