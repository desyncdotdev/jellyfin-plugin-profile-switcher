#!/bin/sh
# Packs dist/Jellyfin.Plugin.ProfileSwitcher.dll into the zip and manifest.json that Jellyfin's plugin catalogue installs
# from. Run build.sh first. BASE_URL is where the zip will be downloaded from.
set -eu
cd "$(dirname "$0")"
VERSION="$(cat version.txt)"
export VERSION
export BASE_URL="${BASE_URL:-https://github.com/desyncdotdev/jellyfin-plugin-profile-switcher/releases/download/v$VERSION}"
python3 - <<'PY'
import datetime, hashlib, json, os, zipfile

version = os.environ["VERSION"]
name = f"profile-switcher_{version}.0.zip"
with zipfile.ZipFile(f"dist/{name}", "w", zipfile.ZIP_DEFLATED) as archive:
    archive.write("dist/Jellyfin.Plugin.ProfileSwitcher.dll", "Jellyfin.Plugin.ProfileSwitcher.dll")
    archive.write("LICENSE", "LICENSE")
with open(f"dist/{name}", "rb") as archive:
    checksum = hashlib.md5(archive.read()).hexdigest()  # the only checksum Jellyfin supports

manifest = [{
    "guid": "6f0c1b0e-6a0d-4b57-9d0e-2f6f3f0a9c41",
    "name": "Profile Switcher",
    "overview": "A \"Who's watching?\" screen for shared devices",
    "description": "Switch between all accounts that have signed in on a device, without typing passwords again. "
                   "Works in web browsers and in the LG webOS app.",
    "owner": "desyncdotdev",
    "category": "General",
    "imageUrl": "https://raw.githubusercontent.com/desyncdotdev/jellyfin-plugin-profile-switcher/main/docs/logo.png",
    "versions": [{
        "version": f"{version}.0",
        "targetAbi": "12.0.0.0",
        "sourceUrl": f"{os.environ['BASE_URL']}/{name}",
        "checksum": checksum,
        "timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "changelog": f"https://github.com/desyncdotdev/jellyfin-plugin-profile-switcher/releases/tag/v{version}",
    }],
}]
with open("dist/manifest.json", "w") as file:
    json.dump(manifest, file, indent=2)
print(f"dist/{name}")
PY
