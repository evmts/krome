#!/usr/bin/env bash
set -euo pipefail
python3 scripts/check-safety-audit.py
python3 verify/smt/run_smt_suite.py
# Exercise drift detection on a disposable copy.
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/verify" "$scratch/src" "$scratch/src-tauri"
cp -R verify/smt "$scratch/verify/"
cp -R src/lib "$scratch/src/"
cp -R src-tauri/src "$scratch/src-tauri/"
python3 "$scratch/verify/smt/run_smt_suite.py" --check
echo '// mutation' >> "$scratch/src/lib/block-poller.ts"
if python3 "$scratch/verify/smt/run_smt_suite.py" --check; then
  echo "source drift escaped detection" >&2
  exit 1
fi
cd verify/lean
lake build
lake build pollOracle configOracle
cd ../..
node --experimental-strip-types verify/poll-oracle.mjs
node --experimental-strip-types verify/config-oracle.mjs
