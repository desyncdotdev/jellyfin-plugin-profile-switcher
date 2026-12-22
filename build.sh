#!/bin/sh
# Builds the plugin in a .NET container. The result is dist/Jellyfin.Plugin.ProfileSwitcher.dll.
set -eu
cd "$(dirname "$0")"
mkdir -p dist
docker run --rm -v "$PWD/src:/src:ro" -v "$PWD/dist:/dist" -v jellyfin-profile-switcher-nuget:/root/.nuget \
    mcr.microsoft.com/dotnet/sdk:10.0 sh -c '
        mkdir /build && cd /src && cp -r *.csproj *.cs Configuration Web /build && cd /build &&
        dotnet publish -c Release -o /out -v q --nologo && cp /out/Jellyfin.Plugin.ProfileSwitcher.dll /dist/'
