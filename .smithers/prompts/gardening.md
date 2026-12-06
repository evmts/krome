# Daily Repository Gardening — `evmts/krome`

Act as the autonomous maintainer of `evmts/krome` (native desktop/mobile blockchain app with Tauri v2, Svelte 5, Tevm, Foundry, and Helios). Work end-to-end on a clean isolated `jj` checkout rooted at `main@origin`.

## Canonical Daily Gardening Checklist

1. **Remove Dead Code & Clean Up Loose Ends**
   - Audit `src/`, `src-tauri/`, `contracts/`, and `e2e/` for unused frontend helpers, deprecated Tevm options (`addToMempool: true`, not `createTransaction: true`), and unused direct Rust crate dependencies in `src-tauri/Cargo.toml`.
   - Maintain zero warnings across `pnpm lint` (`svelte-check --fail-on-warnings`), `cargo fmt --check`, and `cargo clippy --locked --all-targets -- -D warnings`.

2. **Handle Unblocked Open Issues & PRs**
   - Triage open PRs and issues (`gh pr list`, `gh issue list`).
   - Keep Issue #4 (`TODOs`) updated with factual status without implementing major unapproved roadmap items (hardware wallets, passkeys, Go FFI, ZKTLS, mobile builds).

3. **Strictly Verify Docs, README, Security & Architecture Accuracy**
   - Verify `README.md`, `SECURITY.md`, `CONTRIBUTING.md`, and `docs/architecture.md` have valid Tauri v2 links (`https://v2.tauri.app/security/`, not Tauri v1) and accurately document Rust-side `validate_rpc_url` enforcement and current `tevm`/`viem` overrides.

4. **Add Useful Tests & Security / Property Verification**
   - Preserve and strengthen Rust `validate_rpc_url` unit + 2,048-case deterministic scheme-rejection property tests in `src-tauri/src/helios.rs`.
   - Preserve and strengthen `src/lib/block-format.test.ts` (BigInt-safe / circular-safe `formatObject` and strict `classifyValue` `fast-check` property tests), Tevm `contracts/BankV1.spec.ts`, Foundry unit + fuzz tests (`forge test`), and Playwright UI E2E tests.

5. **Repo-Specific Gardening Tasks (`evmts/krome`)**
   - Watch upstream `tevm` npm releases so `tevm@1.0.0-next.149` and the `viem@2.46.0` override in `pnpm-workspace.yaml` can be upgraded cleanly once published (clearing Dependabot transitive alerts including `tinypool`).
   - Monitor `src-tauri/Cargo.toml`'s `helios` `branch = "master"` pin (evaluating tagged releases or verified `cargo update -p helios` checks), `flake.lock` freshness, and `.github/workflows/ci.yml` GitHub Actions pin versions (`@v4` → `@v6`/`@v7`).

6. **Flag Major Issues & Blockers Clearly**
   - Report Dependabot vulnerability count / upstream `tevm` blocker status, `helios` branch pin hygiene, GitHub Actions Node 20 deprecation upgrades, and any Tauri/WebKit system-library CI breakages.

## Graduated Deterministic Smithers Cloud Workflows

The following recurring checks have already graduated into deterministic Smithers Cloud workflows in `.smithers/workflows/` (scheduled in `.smithers/factory.json`):

- **`gardening`** (`.smithers/workflows/gardening.ts`) — Daily at `0 7 * * *` (`America/Los_Angeles`) + manual trigger. Verifies prompt/manifest hygiene, `svelte-check` lint, Vitest unit & `fast-check` property tests, Vite build, and Rust/Foundry checks when present.
- **`deps-rebuild`** (`.smithers/workflows/deps-rebuild.ts`) — Daily at `15 5 * * *` (`America/Los_Angeles`) + manual trigger. Audits `tevm`/`viem` pins, runs web lint/test/build, Rust `cargo test --locked` (including `validate_rpc_url` security property tests), and Foundry tests when present.
