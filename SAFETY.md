# Native safety audit

Digests bind each review to the full file. Review changes to generated Tauri interfaces and dependency behavior separately. Evidence tiers are formal verification [FV], randomized tests [FUZZ], regression tests [TEST], and code review [ARG].

| Source | SHA-256 | Boundary and evidence |
|---|---|---|
| `src-tauri/src/main.rs` | `73f1c3f3d427101520a58916b8acd07f5417e1444a5cf791f2492663d612315f` | [ARG] Desktop entry calls the managed Tauri runtime. No raw pointer or external ABI. |
| `src-tauri/build.rs` | `6aeeab41bc35efde4e3c2b644a6248f7fc06d24ae30b75c0d33491cbb0c1fa31` | [ARG] Build-time context generation is delegated to tauri-build. |
| `src-tauri/src/lib.rs` | `87a95ea5a4daf69d99274adc755289dd958a1fed48bc08891466cf631b9ba70d` | [ARG] Mobile entry and desktop runtime register HeliosState, opener and two commands. Startup failure terminates the process. |
| `src-tauri/src/helios.rs` | `5a0e2a32cdd9368753e83d53bd22f3cb8ae0a61e23f3344516487983455de5c1` | [TEST] get_network and validate_rpc_url gate both RPCs before network I/O. FileDB writes under app data. start and wait_synced precede publication. Mutex protects replacement, and Arc keeps the old client allocated during shutdown. Network availability and successful concurrent reads during shutdown are outside this guarantee. Latest-block RPC and JSON serialization propagate errors. Native tests cover URL, chain, path and empty-state cases. |
| `src-tauri/capabilities/default.json` | `50e6561a0c5480e8f19379bb0f745c4ac48b8114a7127e614ecec24640cd74c0` | [ARG] Core and opener defaults apply to the main window. Review plugin permissions on dependency upgrades. |
| `src-tauri/tauri.conf.json` | `a35a71f9a0df2db76f6d29c0579516bdeee0f30edfda42a06db322d209ccd3db` | [ARG] Runtime context supplies WebView content, security policy and bundle configuration. |
| `src/lib/rust-bridge.ts` | `d7c76fff6ebecc8b45f4ab97358b85a9d754dca624046580ba9bac56dcb352f0` | [TEST] RustBridge forwards startup parameters and invokes the head command. rust-bridge.test.ts checks the IPC contract with an injected invoke function. |
