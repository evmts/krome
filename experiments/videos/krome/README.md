# Krome videos

Three silent 1280x720, 24 fps videos about [evmts/krome](https://github.com/evmts/krome) at
`50e6a1b4fa163474fb68e8fdb20d05450c40379e`. Captions are drawn into the picture and also written to `captions/*.vtt`.

| Video | Length | Story |
| --- | --- | --- |
| `krome-state.mp4` | 89.8 s | What public evidence says about activity, adoption and alternatives on 25 December 2026 |
| `krome-product.mp4` | 77.3 s | Tutorial: copy the template, trigger an error, start it, confirm new blocks |
| `krome-engineering.mp4` | 84.2 s | One press of Start through seven components |

## Render

Needs Python 3.10 or later, Pillow 13.0.0, and ffmpeg and ffprobe with libx264 (made with Python 3.13 and
ffmpeg 6.1.1). Fonts come from `/usr/share/fonts/truetype`: Carlito in `crosextra/` and JetBrains Mono in
`jetbrains-mono/`. Change `FONT_DIR` and `FONTS` in `kit.py` if yours are elsewhere.

```bash
pip install -r requirements.txt
python3 render.py all --out out            # or: state, product, engineering
python3 render.py product --frame 30 --out out   # one PNG preview
python3 checks/audit.py --videos out       # add --checkout DIR to compare code excerpts
```

`audit.py` checks text bounds and overlaps twice per second, caption timing and reading speed, the sidecar files,
spoken figures against `data/`, and each MP4's stream count, size, frame count and decoding.

## Files

- `kit.py`: drawing, easing, captions and timeline. `state.py`, `product.py`, `engineering.py`: scenes.
- `data/state.json`: git history, refs and npm registry facts. Rebuild with `tools/collect_state.py`.
- `data/excerpts.json`: code shown on screen. Rebuild with `tools/extract_excerpts.py`.
- `data/run.json`: recorded page behavior. Rebuild with `tools/capture.mjs`.
- `data/bench.json`, `data/project_checks.json`: results typed in from the runs listed there.

To rebuild the data:

```bash
git clone --bare --filter=blob:none https://github.com/evmts/krome krome.git
git -C krome.git fetch origin 'refs/pull/*/head:refs/pull/*/head'
python3 tools/collect_state.py krome.git data/state.json
# In a krome checkout: pnpm install --frozen-lockfile && pnpm build
PW_CHANNEL=chrome node tools/capture.mjs KROME_DIR data/run.json
python3 tools/extract_excerpts.py KROME_DIR data/excerpts.json
```

New data can change figures that captions state in words. `audit.py` fails when they disagree.

## Sources

Read on 25 December 2026.

- Repository at the commit above: `README.md`, `SECURITY.md`, `docs/architecture.md`, `docs/getting-started.md`,
  `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/src/helios.rs`, `src/routes/+page.svelte`,
  `src/components/BlockTable.svelte`, `src/lib/*.ts`, `e2e/`, `bench/columns.mjs`
- Git history of `main` and `refs/pull/*/head`
- `https://registry.npmjs.org/` entries for `krome`, `create-tauri-app`, `create-eth`, `create-wagmi` and `tevm`

## Limits

- Stars, forks, issues, download counts and hosted CI status were not readable, so the state video marks them unavailable.
- Author counts are author names in git, not verified people.
- The recorded run uses the real frontend build with a stand-in for the Rust commands. Block values are synthetic.
- The Rust code was read, not compiled. No native window was opened and no live Helios sync was made.
- The product video redraws the page from recorded text. It leaves out the wallet button and shortens hashes.
- Ethereum's 12-second slot time is general protocol knowledge, not taken from the repository.
