#!/bin/bash
# Keep the host checkout read-only. Only binaries and Cargo caches leave the container.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  linux-x64) arch=amd64; target=x86_64-unknown-linux-gnu; binary=songestra ;;
  linux-arm64) arch=arm64; target=aarch64-unknown-linux-gnu; binary=songestra ;;
  windows-x64) arch=amd64; target=x86_64-pc-windows-gnu; binary=songestra.exe ;;
  *) echo 'Use linux-x64, linux-arm64 or windows-x64.' >&2; exit 2 ;;
esac
image="songestra-build-$arch"
mkdir -p "target/portable/$1"
docker build --platform "linux/$arch" -t "$image" - < packaging/desktop.Dockerfile
docker run --rm --platform "linux/$arch" \
  -v "$PWD/src:/app/src:ro" -v "$PWD/static:/app/static:ro" -v "$PWD/packaging:/app/packaging:ro" \
  -v "$PWD/Cargo.toml:/app/Cargo.toml:ro" -v "$PWD/Cargo.lock:/app/Cargo.lock:ro" \
  -v "$PWD/tests:/app/tests:ro" -v "$PWD/target/portable/$1:/out" \
  -v "songestra-cargo-$arch:/usr/local/cargo/registry" -v "songestra-build-$arch:/app/target" \
  -e TARGET="$target" -e BIN="$binary" "$image" bash -ec '
   cargo build --locked --release --target "$TARGET"
   cp "target/$TARGET/release/$BIN" /out/
   if [[ "$BIN" == songestra ]]; then
     tmp=$(mktemp -d)
     cp /out/songestra "$tmp/Songestra"
     ln -s /app/static "$tmp/static"
     chown nobody "$tmp"
     runuser -u nobody -- env HOME="$tmp" SONGESTRA_TEST_APP="$tmp" dbus-run-session xvfb-run -a /app/tests/desktop.sh
   fi'
cargo fetch --locked --target "$target"
python3 packaging/portable.py "$target" "target/portable/$1/$binary"
