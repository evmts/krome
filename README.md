[![CI](https://github.com/evmts/krome/actions/workflows/ci.yml/badge.svg)](https://github.com/evmts/krome/actions/workflows/ci.yml)

# Krome - Native Blockchain Apps Made Simple

Build blazingly fast, tiny blockchain applications that run natively on all major desktop and mobile platforms.

## What is Krome?

Krome is a framework for building blockchain applications that compile to tiny, native binaries for all major platforms. By leveraging Rust and advanced optimizations, Krome apps are typically under 10MB in size while delivering unmatched performance. It combines the best of modern development tools and frameworks:

- **[Tauri](https://tauri.app)** for secure native cross-platform applications
- **[Svelte 5](https://svelte.dev)** for performant, intuitive UI development
- **[TEVM](https://tevm.sh)** for Ethereum Virtual Machine integration
- **[Helios](https://github.com/a16z/helios)** for trustless light client capabilities
- **[Foundry](https://getfoundry.sh)** for Solidity testing and deployment

What sets Krome apart is its uncompromising focus on both user experience and developer productivity. Through its opinionated framework, it delivers a polished, native feel for users while maximizing development speed and maintainability for developers.

## ✨ Features

- 🖥️ **True Native Performance**: Build once, run anywhere with [Tauri](https://tauri.app)'s native capabilities
- 🔗 **Blockchain-Ready**: Pre-configured with [TEVM](https://tevm.sh) for seamless blockchain integration
- 🔄 **Multi-Language Support**:
  - [JavaScript](https://developer.mozilla.org/en-US/docs/Web/JavaScript)/[TypeScript](https://www.typescriptlang.org)
  - [Rust](https://www.rust-lang.org)
  - [Solidity](https://soliditylang.org)
- 🎨 **Performant UI**:
  - Faster than React-based alternatives
  - Intuitive for blockchain and systems developers
  - Simple, declarative syntax
- 📱 **Mobile First**: First-class mobile support out of the box
- 🔒 **Security First**:
  - [Tauri](https://v2.tauri.app/security/)'s security-focused architecture
  - Audited dependencies and minimal attack surface
- ⚡ **Optimistic Updates**: Built-in support for snappy UIs with optimistic operations
- 👛 **Wallet Integration**:
  - Wallet connection via [RainbowKit](https://rainbowkit.com) and [wagmi](https://wagmi.sh)
- 🧪 **Testing Ready**: Comprehensive testing setup for all supported languages

![image](https://github.com/user-attachments/assets/01666351-a2e6-4a09-879e-533a1f8ea06b)

## Requirements

- [Node.js](https://nodejs.org) 22.17 or later and [pnpm](https://pnpm.io) 12 (`corepack enable` picks the pinned version)
- [Rust](https://www.rust-lang.org/tools/install) stable and the [Tauri system dependencies](https://v2.tauri.app/start/prerequisites/)
- [Foundry](https://getfoundry.sh) for `contracts/` (optional)
- For iOS development: [Xcode](https://developer.apple.com/xcode/) 15+ ([guide](./ios.md))
- For Android development: [Android Studio](https://developer.android.com/studio) Hedgehog+ ([guide](./android.md))

With [Nix](https://nixos.org), `nix develop` provides Node, pnpm, rustup, and Foundry.

## Quick Start

Start a new app from this template:

```bash
npx degit evmts/krome my-app   # or click "Fork" on GitHub
cd my-app
pnpm install
pnpm tauri dev                 # native window with hot reload
```

Mobile projects are not committed. Generate them once, then run on a simulator, emulator, or device:

```bash
pnpm tauri ios init && pnpm tauri ios dev           # macOS + Xcode, see ios.md
pnpm tauri android init && pnpm tauri android dev   # Android SDK + NDK, see android.md
```

See [docs/getting-started.md](./docs/getting-started.md) for details and the [tauri 2.0](https://v2.tauri.app/) docs for Tauri specifics.

## Scripts

| Command | What it does |
| --- | --- |
| `pnpm tauri dev` / `pnpm tauri build` | Run or bundle the native app |
| `pnpm dev` / `pnpm build` | Run or build only the web frontend |
| `pnpm lint` | `svelte-check` type check, warnings fail |
| `pnpm test` | Unit and property (fast-check) tests, plus Tevm contract tests |
| `pnpm bench` | Vitest benchmarks |
| `pnpm test:e2e` | Playwright UI tests against the production build (Tauri IPC mocked) |
| `pnpm test:e2e:contracts` | Deploys to a real Anvil node with viem and `forge script` |
| `pnpm contracts:test` | Foundry unit and fuzz tests |
| `pnpm contracts:deploy` | Deploy `BankV1` with viem (`RPC_URL`, `PRIVATE_KEY`) |
| `cd src-tauri && cargo test` | Rust unit and property tests |

See [docs/testing.md](./docs/testing.md) for what each layer covers.

## File structure

App logic

- [src/](./src/) contains the Svelte app; routes live in [src/routes](./src/routes/)
- [src/lib/](./src/lib/) holds framework-free TypeScript: the typed Rust bridge, block polling, and input validation
- [src/react/](./src/react/) mounts React components (RainbowKit) inside Svelte
- Context to help your LLM write Svelte is in [src/svelte.llm.txt](./src/svelte.llm.txt)
- [src-tauri/](./src-tauri) contains the Rust code; commands are registered in [src-tauri/src/lib.rs](./src-tauri/src/lib.rs) and implemented in [src-tauri/src/helios.rs](./src-tauri/src/helios.rs)
- The shared native entry point is `run()` in [src-tauri/src/lib.rs](./src-tauri/src/lib.rs), marked `tauri::mobile_entry_point` for iOS and Android; the desktop binary [src-tauri/src/main.rs](./src-tauri/src/main.rs) calls it
- `pnpm tauri ios init` and `pnpm tauri android init` generate `src-tauri/gen/apple` and `src-tauri/gen/android`
- [contracts/](./contracts/) contains Solidity, Tevm tests, Foundry tests, and deploy scripts
- [e2e/](./e2e/) contains Playwright and Anvil end-to-end tests

Tauri specific files

- [src-tauri/tauri.conf.json](./src-tauri/tauri.conf.json) contains the [tauri config](https://v2.tauri.app/reference/config/)
- Additional configuration is in the capabilities file [src-tauri/capabilities](./src-tauri/capabilities/)

## Verification and safety

| Check | Reproduce | Cloudflare measurement |
|---|---|---|
| Polling and startup decision models | `cd verify/lean && lake build` | 2 proof modules built with warnings treated as errors |
| Pinned SMT models | `python3 verify/smt/run_smt_suite.py` | 3 satisfiable witness queries and 3 unsatisfiable counterexample queries |
| Unit and property tests | `KROME_FUZZ_RUNS=20000 pnpm test` | 54 tests passed in an earlier run, including 20,000 generated RPC vectors; the suite has grown since |
| Differential polling | `bash scripts/verify-formal.sh` | 3,280 successful-fetch traces and 13,120 retry traces across four failure budgets checked against Lean |
| Native safety inventory | `python3 scripts/check-safety-audit.py` | 7 reviewed files, zero digest drift |
| Column extraction | `node bench/columns.mjs` (Node 26) | 1,000 warm samples per implementation, exact column-order parity. Production median 6.61 µs, p95 38.64 µs, p99 176.36 µs, IQR 5.43 µs in one 4-vCPU run. |

The SMT models describe decisions after URL parsing, the polling failure threshold, and classification of dense JSON arrays. The [safety audit](SAFETY.md) records native boundary assumptions. Run `bash scripts/verify-formal.sh` for mutation detection and the executable Lean polling oracle.

## Documentation

- [Getting started](./docs/getting-started.md)
- [Architecture](./docs/architecture.md)
- [Testing](./docs/testing.md)
- [Security](./SECURITY.md)
- [Contracts](./contracts/README.md)
- [iOS](./ios.md) and [Android](./android.md)

## Community

Join our community to get help, share your projects, and contribute:

- [Join Telegram](https://t.me/+ANThR9bHDLAwMjUx)

## Contributing

We welcome contributions! Please see our [Contributing Guide](CONTRIBUTING.md) for details.

## License

[MIT](LICENSE)

## Tested behavior

The block poller tolerates ten consecutive failures by default. The eleventh ends polling with the last Rust error as its cause. A successful poll resets the budget even when the head is unchanged. The [boundary tests](src/lib/block-poller.boundary.test.ts) check all three cases.

Run the linked tests from the repository root after installing dependencies.

```sh
./node_modules/.bin/vitest run --maxWorkers=1 src/lib/block-details.test.ts src/lib/block-format.test.ts src/lib/block-poller.test.ts src/lib/block-poller.boundary.test.ts src/lib/helios-config.test.ts src/lib/configuration-inputs.test.ts
```

If you change a linked test, update this page in the same change. [How Smithers checks the links](https://github.com/smithersai/action/blob/2c1ef951d3fdb397325333f7c3a26429e5a315af/docs/impact.md)
