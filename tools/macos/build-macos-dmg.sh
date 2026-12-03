#!/bin/bash
set -euo pipefail

fail() { echo "$*" >&2; exit 1; }

check_release_credentials() {
  local key
  for key in MACOS_CERT_P12_B64 MACOS_CERT_PASSWORD APPLE_TEAM_ID; do
    [[ -n ${!key:-} ]] || fail "Release signing requires $key"
  done
  [[ $APPLE_TEAM_ID =~ ^[A-Z0-9]{10}$ ]] || fail "Invalid APPLE_TEAM_ID (expected 10 letters/digits)"
  if [[ -n ${ASC_KEY_P8_B64:-} && -n ${ASC_KEY_ID:-} && -n ${ASC_ISSUER_ID:-} ]]; then return; fi
  [[ -n ${APPLE_ID:-} && -n ${APPLE_APP_SPECIFIC_PASSWORD:-} ]] ||
    fail "Release notarization requires ASC_KEY_P8_B64, ASC_KEY_ID and ASC_ISSUER_ID, or APPLE_ID and APPLE_APP_SPECIFIC_PASSWORD"
}

if [[ $# == 1 && $1 == --check-release-credentials ]]; then
  check_release_credentials
  exit 0
fi
[[ $(uname -s) == Darwin ]] || { echo "Requires macOS hdiutil" >&2; exit 1; }
root=$(cd "$(dirname "$0")/../.." && pwd -P)
name='材料脱敏助手'
app="$root/build/macos/$name.app"
mode=${SIGNING_MODE:-adhoc}
while (( $# )); do
  case "$1" in
    --app) app=${2:?Missing app path} ;;
    --mode) mode=${2:?Missing signing mode} ;;
    *) fail "Usage: bash $0 [--app <bundle.app>] [--mode adhoc|release]" ;;
  esac
  shift 2
done
case "$mode" in adhoc) ;; release) check_release_credentials ;; *) fail "Unknown signing mode: $mode" ;; esac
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
keychain=
mounted=
cleanup() {
  if [[ -n $keychain ]]; then /usr/bin/security delete-keychain "$keychain" >/dev/null 2>&1 || true; fi
  if [[ -n $mounted ]]; then /usr/bin/hdiutil detach "$mounted" || return 1; fi
  rm -rf "$stage"
}
trap cleanup EXIT
identity=-
if [[ $mode == release ]]; then
  # The private key and the notary credentials never enter the volume directory.
  keychain="$stage/signing.keychain-db"
  keychain_password=$(/usr/bin/openssl rand -hex 32)
  /usr/bin/security create-keychain -p "$keychain_password" "$keychain"
  /usr/bin/security set-keychain-settings -lut 7200 "$keychain"
  /usr/bin/security unlock-keychain -p "$keychain_password" "$keychain"
  printf %s "$MACOS_CERT_P12_B64" | /usr/bin/base64 -D > "$stage/certificate.p12"
  /usr/bin/security import "$stage/certificate.p12" -k "$keychain" -P "$MACOS_CERT_PASSWORD" -T /usr/bin/codesign
  /bin/rm "$stage/certificate.p12"
  /usr/bin/security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
  identity=$(/usr/bin/security find-identity -v -p codesigning "$keychain" |
    awk -v team="$APPLE_TEAM_ID" '/"Developer ID Application: / && index($0, " (" team ")\"") {print $2}')
  [[ $identity =~ ^[0-9A-Fa-f]{40}$ ]] || fail "Expected one valid Developer ID Application identity for APPLE_TEAM_ID in the supplied P12"
  export MACOS_SIGNING_KEYCHAIN="$keychain"
  if [[ -n ${ASC_KEY_P8_B64:-} && -n ${ASC_KEY_ID:-} && -n ${ASC_ISSUER_ID:-} ]]; then
    printf %s "$ASC_KEY_P8_B64" | /usr/bin/base64 -D > "$stage/AuthKey.p8"
    notary_auth=(--key "$stage/AuthKey.p8" --key-id "$ASC_KEY_ID" --issuer "$ASC_ISSUER_ID")
  else
    notary_auth=(--apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID")
  fi
  # Validate the credentials here. The build and signing children need no Apple account password.
  /usr/bin/xcrun notarytool store-credentials macos-dmg --keychain "$keychain" "${notary_auth[@]}"
  unset notary_auth
  /bin/rm -f "$stage/AuthKey.p8"
  unset keychain_password MACOS_CERT_P12_B64 MACOS_CERT_PASSWORD ASC_KEY_P8_B64 APPLE_APP_SPECIFIC_PASSWORD
fi
mkdir "$stage/volume"
/usr/bin/ditto "$app" "$stage/volume/$name.app"
bash "$root/tools/macos/sign-macos-app.sh" --app "$stage/volume/$name.app" --mode "$mode" --identity "$identity"
ln -s /Applications "$stage/volume/Applications"
/usr/bin/hdiutil create -volname "$name" -format UDZO \
  -fs HFS+ -srcfolder "$stage/volume" "$stage/image.dmg"
if [[ $mode == release ]]; then
  /usr/bin/codesign --force --sign "$identity" --keychain "$keychain" --timestamp "$stage/image.dmg"
  /usr/bin/codesign --verify --strict "$stage/image.dmg"
  if ! /usr/bin/xcrun notarytool submit "$stage/image.dmg" --wait --output-format json \
      --keychain "$keychain" --keychain-profile macos-dmg > "$stage/notary.json"; then
    cat "$stage/notary.json" >&2
    fail "Apple notarytool submission failed"
  fi
  status=$(/usr/bin/plutil -extract status raw -o - "$stage/notary.json")
  submission=$(/usr/bin/plutil -extract id raw -o - "$stage/notary.json")
  [[ $status == Accepted ]] || fail "Apple notarization $submission: $status"
  /usr/bin/xcrun stapler staple "$stage/image.dmg"
  /usr/bin/xcrun stapler validate "$stage/image.dmg"
fi
/usr/bin/hdiutil verify "$stage/image.dmg"
mkdir "$stage/mounted"
/usr/bin/hdiutil attach -readonly -nobrowse -mountpoint "$stage/mounted" "$stage/image.dmg" >/dev/null
mounted="$stage/mounted"
bash "$root/tools/macos/sign-macos-app.sh" --app "$mounted/$name.app" --mode "$mode" --verify-only
if [[ $mode == release ]]; then
  /usr/sbin/spctl --assess --type open --context context:primary-signature --verbose=4 "$stage/image.dmg"
  /usr/sbin/spctl --assess --type execute --verbose=4 "$mounted/$name.app"
fi
/usr/bin/hdiutil detach "$mounted"
mounted=
digest=$(/usr/bin/shasum -a 256 "$stage/image.dmg")
digest=${digest%% *}
# Hard-link creation is exclusive, including against a concurrent packager.
/bin/ln "$stage/image.dmg" "$dmg"
printf '%s  %s\n' "$digest" "$dmg"
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'sha256=%s\nname=%s\n' "$digest" "${dmg##*/}" >> "$GITHUB_OUTPUT"
fi
