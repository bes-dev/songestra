#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
app="${SONGESTRA_TEST_APP:-$PWD/target/Songestra.app}"
if [[ -f "$app/Songestra" ]]; then app="$app/Songestra"; else app="$app/Contents/MacOS/Songestra"; fi
assets="$PWD/static/demo"
sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT
cd "$sandbox"
fixture=target/desktop-test/data/00000000-0000-4000-8000-00000000f001
mkdir -p "$fixture"
echo '{"stage":"Temporary failure","error":true}' > "$fixture/status.json"
take=target/desktop-test/data/00000000-0000-4000-8000-00000000f002
mkdir -p "$take"
echo '{"stage":"ready","error":false}' > "$take/status.json"
printf take > "$take/mode"
printf 'Practice fixture' > "$take/title"
cp "$assets/amber.gp" "$take/song.gp"
cp "$assets/video.mp4" "$take/video.mp4"
echo '{"projectId":"demo","title":"Amber Skies","track":"Bass","trackIndex":2,"first":2,"last":3,"speed":0.75,"click":true,"countIn":true,"backing":"backing","bars":[{"number":2,"bpm":80},{"number":3,"bpm":80}],"timeline":[[4000,2],[8000,3]]}' > "$take/reference.json"
"$app" --smoke-test
test -e "$fixture"
