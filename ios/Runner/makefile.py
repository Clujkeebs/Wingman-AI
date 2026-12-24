#!/usr/bin/env python3
"""Adjust iCTRL's Makefile before `make ipa`. Usage: makefile.py <Makefile> [<version file> <patch>]

1. The compatibility shim for iOS 16 fails on an Xcode whose runner stub no longer hard-binds the class
   it patches. Then the shim is not needed: skip it, keep the rest.
2. With a version file ("<version> <build>"), write that version into the helper before it is signed, so
   SideStore offers it as an update, and a short hash of the patch, so a release can tell a changed helper.
"""
import hashlib
import sys


def replace(text, old, new):
    if text.count(old) != 1:
        sys.exit(f"The Makefile changed upstream, not found once: {old.strip()[:80]}")
    return text.replace(old, new)


path = sys.argv[1]
s = open(path, encoding="utf-8").read()
bind = "python3 Scripts/retarget-bind-ordinal.py \"$$TMP\" \\\n\t\t'_OBJC_CLASS_$$_XCTCommandLineToolHelper' \"$$ORD\""
s = replace(s, bind + "; \\", bind + " || { echo '   shim not needed on this Xcode, skipped'; "
            "rm -f \"$$APP/Frameworks/libXCTCompatShim.dylib\"; rmdir \"$$APP/Frameworks\" 2>/dev/null || true; exit 0; }; \\")
if len(sys.argv) > 2:
    version, build = open(sys.argv[2]).read().split()
    patch = hashlib.sha256(open(sys.argv[3], "rb").read()).hexdigest()[:12]
    aligned = "\techo \"   .xctest: $$OLD_ID -> $$RUNNER_ID\"\n"
    s = replace(s, aligned, aligned.rstrip("\n") + "; \\\n"
                f"\tpython3 -c \"import plistlib, sys; p = sys.argv[1]; d = plistlib.load(open(p, 'rb')); "
                f"d.update(CFBundleShortVersionString='{version}', CFBundleVersion='{build}', WingmanPatch='{patch}'); "
                "plistlib.dump(d, open(p, 'wb'))\" \"$$RUNNER_PLIST\"\n")
open(path, "w", encoding="utf-8").write(s)
