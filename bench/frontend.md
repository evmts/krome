# Frontend budget

The `build` script in `package.json` checks the production output.
To repeat the measurement from the project root with the assets in place, run
`node --experimental-vm-modules bench/frontend.mjs` on Node 24 or newer.

| Metric | Baseline (v26.15.1) | Limit |
| --- | ---: | ---: |
| Raw bytes | 2,633,150 | 2,844,160 |
| Gzip bytes | 545,552 | 589,312 |
| Median JS compile CPU (ms) | 99.312 | 348 |

The byte totals cover JS, MJS, CSS, HTML and WebAssembly under `build`,
including lazy chunks. Each file is compressed separately at gzip level 6.
This measures the whole local build. It excludes external requests, images, fonts
and source maps. The JSON output lists the five largest compressed assets.

V8 constructs unlinked modules for the JavaScript. One
warmup precedes five timed rounds with distinct source strings. The median uses
process CPU time and excludes file reads and gzip. This measures parsing and
compilation only. Measure page load, execution and interaction in a browser separately.

Byte limits allow 8% growth rounded up to 512 raw or 256 compressed bytes.
The CPU ceiling allows 3.5 times the baseline rounded up to whole milliseconds,
with a 5 ms floor for small inputs. Check the largest files and repeat on a clean
build before proposing a limit change. Include both measurements and the reason
in review. Missing JavaScript, invalid syntax or any overage fails the check.
