#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:-beta}
case "$mode" in
  beta) ;;
  distribution) : "${NOTARY_PROFILE:?Set NOTARY_PROFILE to the notarytool keychain profile}" ;;
  *) echo "Expected beta or distribution." >&2; exit 2 ;;
esac
version=$(plutil -extract CFBundleShortVersionString raw packaging/Info.plist)
name="Songestra-$version-$mode-arm64"
dir="target/$mode"
mkdir -p "$dir"
stage=$(mktemp -d "$dir/dmg.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
tests/check.sh
packaging/build.sh "$mode"
app="$PWD/$dir/Songestra.app"
SONGESTRA_TEST_APP="$app" tests/desktop.sh
mkdir "$stage/volume"
ditto "$app" "$stage/volume/Songestra.app"
ln -s /Applications "$stage/volume/Applications"
cp packaging/{ReadMe,Privacy}.txt "$stage/volume"
if [[ "$mode" == beta ]]; then
  echo 'Local test build only. Ad hoc signature, no Apple notarization. Gatekeeper may block downloaded copies.' > "$stage/volume/Beta.txt"
fi
dmg="$stage/$name.dmg"
hdiutil create -quiet -volname "Songestra $version" -srcfolder "$stage/volume" -format UDZO -fs HFS+ "$dmg"
if [[ "$mode" == distribution ]]; then
  codesign --timestamp --sign "$SIGN_IDENTITY" "$dmg"
  xcrun notarytool submit "$dmg" --keychain-profile "$NOTARY_PROFILE" --wait
  xcrun stapler staple "$dmg"
  xcrun stapler validate "$dmg"
  spctl --assess --type open --context context:primary-signature "$dmg"
fi
hdiutil verify -quiet "$dmg"
mount="$stage/check"
mkdir "$mount"
hdiutil attach -quiet -readonly -nobrowse -mountpoint "$mount" "$dmg"
trap 'hdiutil detach -quiet "$mount" && rm -rf "$stage"' EXIT
codesign --verify --strict "$mount/Songestra.app"
test -s "$mount/Songestra.app/Contents/Resources/Notices/Rust notices.txt"
test -s "$mount/Privacy.txt"
test -L "$mount/Applications"
hdiutil detach -quiet "$mount"
trap 'rm -rf "$stage"' EXIT
mv "$dmg" "$dir/"
(cd "$dir"; shasum -a 256 "$name.dmg" > "$name.dmg.sha256"; shasum -a 256 -c "$name.dmg.sha256")
echo "$dir/$name.dmg"
