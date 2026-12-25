#!/usr/bin/env bash
# Builds one chain, serves it, runs the benchmark on it, then stops the node.
#   run.sh <work dir> <krome checkout> <name> <port> "<devchain flags>" "<bench flags>"
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$1 krome=$2 name=$3 port=$4 chain=$5 bench=$6
dir=$work/$name-$port; mkdir -p "$dir"; : > "$dir/node.log"
start=$SECONDS
"$work/devchain" $chain -port "$port" -datadir "$dir/data" -truth "$dir/truth.json" > "$dir/node.log" 2>&1 &
node=$!
trap 'kill $node 2>/dev/null || true' EXIT
until grep -q READY "$dir/node.log"; do
  kill -0 $node 2>/dev/null || { tail -5 "$dir/node.log"; exit 1; }
  sleep 1
done
echo "chain built in $((SECONDS - start)) s"
node "$here/bench.ts" --port "$port" --truth "$dir/truth.json" --krome "$krome" $bench
address=$(node -p "JSON.parse(require('fs').readFileSync('$dir/truth.json')).wallets.typical.address")
node "$here/demo.ts" --port "$port" --address "$address" --journal "$dir/journal.json"
