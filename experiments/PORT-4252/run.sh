#!/usr/bin/env bash
# Proofs, model-versus-code checks and the poller comparison. Needs lake on PATH and Node 22.18+.
set -euo pipefail
cd "$(dirname "$0")"
(cd lean && lake build && lake env lean Axioms.lean && lake env leanchecker Live.Model Live.Proofs)
export NODE_NO_WARNINGS=1
node --experimental-strip-types test/conformance.mjs
node --experimental-strip-types test/compare.mjs
# Optional, slower:
#   python3 test/model-controls.py EMPTY_DIR
#   In a copy of the repo with dependencies installed:
#     node experiments/PORT-4252/test/make-pages.mjs . && pnpm build
#     pnpm exec vite preview --port 4252 --strictPort &
#     node experiments/PORT-4252/test/page.mjs
