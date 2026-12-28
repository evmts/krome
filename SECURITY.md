# Security

## Reporting a vulnerability

Do not open a public issue. Use GitHub's private vulnerability reporting on
this repository ("Security" tab, "Report a vulnerability").

## Audit guide

This section maps the attack surface so a reviewer can start in the right place.

### Trust boundaries

| Boundary | Code | Notes |
| --- | --- | --- |
| WebView → Rust IPC | `src-tauri/src/lib.rs`, `src-tauri/src/helios.rs` | Two commands: `start_helios`, `get_latest_block`. Arguments are user-controlled strings and a `u64`. |
| Tauri permissions | `src-tauri/capabilities/default.json` | `core:default`, `opener:default` for the `main` window only. |
| Rust → network | `helios.rs` | Execution RPC is untrusted; Helios verifies its data against the consensus light client. `start_helios` first asks it for its chain ID, which shows that it answers, not that its data is right. The consensus RPC and the initial checkpoint are trusted. |
| Rust → disk | `helios.rs` `data_dir` | Checkpoints in `<app data dir>/helios/<network>`. |
| WebView → network | RainbowKit / WalletConnect, RPC transports in `+page.svelte` | Third-party JS with network access. |

### Known risks and recommendations

1. **No Content Security Policy.** `tauri.conf.json` sets `"csp": null`. Any XSS
   in the WebView can call the IPC commands. Set a CSP before shipping, allowing
   only the RPC, WalletConnect, and font origins you use.
2. **Shared WalletConnect project ID.** `+page.svelte` ships a demo project ID.
   Replace it with your own; the demo ID can be rate-limited or revoked.
3. **Default RPC endpoints.** The defaults (`ethereum-rpc.publicnode.com`, `lightclientdata.org`)
   are public third-party services. The consensus RPC is a trust anchor for
   Helios; choose one you trust or run your own.
4. **Unbounded RPC hosts.** Both the frontend (`validateHeliosParams`) and the
   Rust IPC handler (`validate_rpc_url` in `helios.rs`) enforce `http(s)` URLs
   with a host, but any `http(s)` host is permitted. Restricting RPC URLs to an
   allowlist of trusted hosts is recommended for production.
5. **Helios is pinned by git revision.** `Cargo.toml` tracks the `master` branch;
   `Cargo.lock` pins the revision. Review the diff before `cargo update -p helios`.
6. **`contracts/BankV1.s.sol` is intentionally insecure.** It stores passwords
   in public storage. `contracts/BankV1.spec.ts` and
   `contracts/test/BankV1.t.sol` demonstrate the exploit. Do not deploy it.
7. **Dev keys.** Deploy scripts default to Anvil's well-known first key. Never
   use it outside a local node.

8. **Helios exits the process when its first sync fails.** An unreachable
   consensus RPC, or one that no longer serves the starting checkpoint, makes the
   pinned Helios revision call `process::exit(1)`, which closes the app instead of
   returning an error from `start_helios`. This needs a fix in Helios.

### Dependency hygiene

- `pnpm-workspace.yaml` allows install scripts only for `esbuild`.
- Run `pnpm audit` and `cargo audit` (in `src-tauri/`) before releases.
- `viem` is pinned to 2.46.0 through a pnpm override: published tevm
  (<= 1.0.0-next.149) imports a chain viem 2.46.1 removed. Remove the override
  once a tevm release built from current tevm `main` is published.
- As of 2026-12-06, `pnpm audit` reports 2 critical and 3 high advisories (down
  from 3 critical and 22 high after safe same-major overrides in
  `pnpm-workspace.yaml` for `browserslist`, `cross-spawn`, `effect`, `fast-uri`,
  `serialize-javascript`, `tmp`, and `ws`). The remaining criticals are
  `tinypool`, reached through `vitest`, which published `@tevm/memory-client`
  lists as a runtime dependency (fixed on tevm `main`, not yet released); the
  3 highs on that date were major/breaking jumps (`@sveltejs/kit` v3, `zod` v4,
  and ESM-only `decode-uri-component` 0.5). Test-runner code is not part of the app
  bundle, and the SvelteKit advisory covers server features (remote functions,
  form actions) that a static Tauri SPA does not run.
- `@sveltejs/kit` has since moved to v3: `package.json` declares `^3.5.3` and
  `pnpm-lock.yaml` resolves 3.5.3. The counts above predate that change; rerun
  `pnpm audit` for current ones.
