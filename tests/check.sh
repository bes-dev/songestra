#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
cargo fmt --check
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
for suite in tests/*.mjs; do
  echo "Testing $suite"
  node "$suite"
done
