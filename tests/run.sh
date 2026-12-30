#!/bin/sh
# Runs the browser tests against a temporary Jellyfin server with the plugin from dist/publish/. Needs Docker, Node and Chrome.
# Usage: tests/run.sh <Jellyfin version>
set -eu
version="${1:?Give the Jellyfin version to test on, such as 12.0}"
cd "$(dirname "$0")"
export JELLYFIN_URL=http://localhost:18096
work="$(mktemp -d)"
server=profile-switcher-test
trap 'docker rm -fv "$server" >/dev/null 2>&1; rm -rf "$work"' EXIT

npm ci --silent
git clone -q -c advice.detachedHead=false --depth 1 -b v1.2.2 https://github.com/jellyfin/jellyfin-webos.git "$work/webos"
export WEBOS_FRONTEND="$work/webos/frontend"
export SHOTS="${SHOTS:-$work}"

mkdir -p "$work/plugins/ProfileSwitcher"
cp ../dist/publish/Jellyfin.Plugin.ProfileSwitcher.dll "$work/plugins/ProfileSwitcher/"
docker create --name "$server" -p 127.0.0.1:18096:8096 "jellyfin/jellyfin:$version" >/dev/null
docker cp -q "$work/plugins" "$server:/config/"
docker start "$server" >/dev/null

tries=0
until curl -sfo /dev/null "$JELLYFIN_URL/Startup/User"; do
    tries=$((tries + 1))
    [ "$tries" -lt 60 ] || { docker logs "$server"; exit 1; }
    sleep 1
done
node setup.mjs

node e2e.mjs desktop & desktop=$!
node e2e.mjs webos & webos=$!
node header.mjs & header=$!
node xbox.mjs & xbox=$!
status=0
wait "$desktop" || status=1
wait "$webos" || status=1
wait "$header" || status=1
wait "$xbox" || status=1
# Changes the settings of the server, so it runs after the others.
node settings.mjs || status=1
exit "$status"
