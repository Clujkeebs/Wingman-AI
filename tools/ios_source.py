#!/usr/bin/env python3
"""Write a SideStore/AltStore source (source.json) for the IPAs in a folder.

Usage: ios_source.py <folder with Wingman-<n>.ipa, iCTRL-Runner.ipa, icon.png> <base download URL>
Versions, bundle IDs and privacy strings come from each IPA's own Info.plist.
"""
import datetime
import json
import os
import plistlib
import re
import sys
import zipfile

folder, base = sys.argv[1], sys.argv[2].rstrip("/")


def info(path):
    with zipfile.ZipFile(path) as z:
        name = next(n for n in z.namelist() if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", n))
        return plistlib.loads(z.read(name))


def app(file, name, subtitle, description):
    plist = info(os.path.join(folder, file))
    privacy = {k: v for k, v in plist.items() if k.startswith("NS") and k.endswith("UsageDescription")}
    return {
        "name": name,
        "bundleIdentifier": plist["CFBundleIdentifier"],
        "developerName": "Wingman",
        "subtitle": subtitle,
        "localizedDescription": description,
        "iconURL": f"{base}/icon.png",
        "tintColor": "F76B38",
        "versions": [{
            "version": plist.get("CFBundleShortVersionString", "1.0"),
            "buildVersion": plist.get("CFBundleVersion", "1"),
            "date": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "size": os.path.getsize(os.path.join(folder, file)),
            "downloadURL": f"{base}/{file}",
            "minOSVersion": plist.get("MinimumOSVersion", "17.0"),
        }],
        "appPermissions": {"entitlements": ["com.apple.security.application-groups"] if name == "Wingman" else [], "privacy": privacy},
    }


wingman = sorted((f for f in os.listdir(folder) if re.fullmatch(r"Wingman-\d+\.ipa", f)), key=lambda f: int(f[8:-4]))[-1]
apps = [app(wingman, "Wingman", "Your personal AI agent",
            "Talk to Wingman. It does the work on your brain server, shows proof and asks before anything risky.")]
if os.path.exists(os.path.join(folder, "iCTRL-Runner.ipa")):
    apps.append(app("iCTRL-Runner.ipa", "iCTRL Runner", "Lets Wingman use your other apps",
                    "The helper that lets Wingman tap and type in other apps on this device after you pair it."))

print(json.dumps({
    "name": "Wingman",
    "identifier": "ai.wingman.source",
    "subtitle": "Updates for your Wingman app",
    "iconURL": f"{base}/icon.png",
    "tintColor": "F76B38",
    "apps": apps,
    "news": [],
}, indent=2))
