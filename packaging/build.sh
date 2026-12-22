#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mode=${1:-local}
case "$mode" in
  local) output=target/Songestra.app ;;
  beta|distribution)
    [[ $(uname -m) == arm64 ]] || { echo "Build on Apple Silicon." >&2; exit 1; }
    export MACOSX_DEPLOYMENT_TARGET=14.4
    output="target/$mode/Songestra.app"
    if [[ $mode == distribution ]]; then
      [[ ${SIGN_IDENTITY:-} == "Developer ID Application: "* ]] || {
        echo "Set SIGN_IDENTITY to a Developer ID Application certificate." >&2; exit 1;
      }
    fi ;;
  *) echo "Use local, beta or distribution." >&2; exit 2 ;;
esac
cargo build --locked --release
mkdir -p .tools target/AppIcon.iconset "$(dirname "$output")"
stage=$(mktemp -d target/build.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
bundle="$stage/Songestra.app"
app="$bundle/Contents"
mkdir -p "$app/MacOS" "$app/Resources"
cp packaging/Info.plist "$app/"
plutil -lint "$app/Info.plist"
version=$(plutil -extract CFBundleShortVersionString raw "$app/Info.plist")
[[ "$version" == "$(awk -F '"' '/^version = /{print $2;exit}' Cargo.toml)" ]] || {
  echo "Info.plist and Cargo.toml versions differ" >&2; exit 1;
}
cp target/release/songestra "$app/MacOS/Songestra"
cp -R static "$app/Resources/"
swift packaging/Icon.swift
iconutil -c icns target/AppIcon.iconset -o "$app/Resources/AppIcon.icns"
if [[ $mode == local ]]; then
  if [[ ! -f .tools/yt-dlp ]]; then
    curl -fLsS --retry 3 https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_macos -o "$stage/yt-dlp"
    mv "$stage/yt-dlp" .tools/yt-dlp
  fi
  echo '1f5896e8d8f6a29c97ce1b9831923284cbe852d086a52b9d7286065e5bbed619  .tools/yt-dlp' | shasum -a 256 -c -
  mkdir -p "$app/Resources/bin"
  install -m 755 .tools/yt-dlp "$app/Resources/bin/yt-dlp"
  codesign --force --sign - "$bundle"
else
  lipo -verify_arch arm64 "$app/MacOS/Songestra"
  python3 packaging/notices.py "$app/Resources/Notices"
  cp packaging/Privacy.txt "$app/Resources/"
  cp LICENSE "$app/Resources/Notices/Songestra-LICENSE.txt"
  find "$app/Resources" -name .DS_Store -delete
  if otool -L "$app/MacOS/Songestra" | tail -n +2 | grep -Ev '^[[:space:]]+/(usr/lib|System/Library)/'; then
    echo "Unexpected runtime dependency" >&2; exit 1
  fi
  identity=-
  timestamp=--timestamp=none
  if [[ $mode == distribution ]]; then identity=$SIGN_IDENTITY; timestamp=--timestamp; fi
  codesign --options runtime --entitlements packaging/entitlements.plist --force --sign "$identity" "$timestamp" "$bundle"
fi
codesign --verify --strict "$bundle"
if [[ -e "$output" ]]; then mv "$output" "$stage/old.app"; fi
mv "$bundle" "$output" || { mv "$stage/old.app" "$output"; exit 1; }
echo "Built $output"
