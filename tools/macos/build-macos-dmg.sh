#!/bin/bash
set -euo pipefail
[[ $(uname -s) == Darwin ]] || { echo "Requires macOS hdiutil" >&2; exit 1; }
root=$(cd "$(dirname "$0")/../.." && pwd -P)
name='法律文书脱敏助手'
app="$root/build/macos/$name.app"
if [[ $# == 2 && $1 == --app ]]; then app=$2; shift 2; fi
[[ $# == 0 ]] || { echo "Usage: bash $0 [--app <bundle.app>]" >&2; exit 2; }
[[ -d $app && ! -L $app ]] || { echo "Missing app bundle" >&2; exit 1; }
app=$(cd "$app" && pwd -P)
builder="$root/tools/macos/build-macos-app.mjs"
node "$builder" --verify "$app" --require-real
version=$(/usr/bin/plutil -extract CFBundleShortVersionString raw -o - "$app/Contents/Info.plist")
arch=$(/usr/bin/plutil -extract arch raw -o - "$app/Contents/Resources/macos-manifest.json")
[[ $version =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || { echo "Invalid bundle version" >&2; exit 1; }
case "$arch" in arm64|x86_64|universal) ;; *) echo "Invalid manifest arch" >&2; exit 1 ;; esac
out="$root/releases/macos"
mkdir -p "$out"
dmg="$out/$name-$version-macOS-$arch.dmg"
[[ ! -e $dmg && ! -L $dmg ]] || { echo "Image already exists: $dmg" >&2; exit 1; }
stage=$(mktemp -d "$out/.dmg.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/volume"
/usr/bin/ditto "$app" "$stage/volume/$name.app"
node "$builder" --verify "$stage/volume/$name.app" --require-real
ln -s /Applications "$stage/volume/Applications"
/usr/bin/hdiutil create -volname "法律文书脱敏助手" -format UDZO \
  -fs HFS+ -srcfolder "$stage/volume" "$stage/image.dmg"
/usr/bin/hdiutil verify "$stage/image.dmg"
# Hard-link creation is exclusive, including against a concurrent packager.
/bin/ln "$stage/image.dmg" "$dmg"
/usr/bin/shasum -a 256 "$dmg"
