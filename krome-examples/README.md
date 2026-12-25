# krome-examples

Recipes for apps built from the [Krome](https://github.com/evmts/krome) template.

There is one recipe so far: **show what a transaction will do, at the block Helios verified, before the user signs it.**

A contributor has a 48 ETH grant that unlocks monthly after a 12-month cliff. The app follows the chain through Krome's `RustBridge` and runs `claim()` in a local Tevm fork for each new block. The user sees the payout, or the reason there is none, before any wallet opens.

Everything runs offline on synthetic data once installed. You do not need Rust, Foundry, or an RPC key.

## Run it

You need Node.js 22.13 or later, [pnpm](https://pnpm.io) 10 or later, and `tar`.

```bash
node setup.mjs    # creates ./app from a pinned Krome commit and adds the recipe
node demo.mjs     # plays the scenario in the terminal
```

The demo prints exactly this ([expected-output.txt](./expected-output.txt)):

```text
Helios started on chain 1

Verified block 2, 2026-03-02 09:00:11 UTC
  rpc-a.example: Nothing to claim yet. The cliff ends 2026-03-02 09:00:20 UTC.

Verified block 3, 2026-03-02 09:00:23 UTC
  rpc-a.example: Claiming now pays 12 ETH.
  The wallet sends claim(). rpc-a.example stops at block 3.

Verified block 4, 2026-03-02 09:00:35 UTC
  Preview refused: rpc-a.example does not have block 4, which Helios has verified. It is probably behind. Retry in a few seconds or switch to another RPC.
  Switched to rpc-b.example.
  rpc-b.example: Nothing left to claim. The next month unlocks 2026-04-01 09:00:20 UTC.
```

To click through the same scenario, run `pnpm dev` in `app` and open <http://localhost:1420/claim>.

## Add it to your own Krome app

```bash
node setup.mjs ../my-app
```

This only adds files. If a file already exists with different content, setup lists it and copies nothing.

| File | Purpose |
| --- | --- |
| `src/lib/verified-preview.ts` | The part to keep: `previewAtHead` works with any contract write |
| `src/claim/claim-preview.ts` | Turns a result or a custom error into a sentence |
| `src/routes/claim/+page.svelte` | The page |
| `contracts/GrantVault.s.sol` | The grant contract. It is a demo and has not been audited |
| `src/claim/demo-chain.ts`, `src/claim/transcript.ts`, `claim-demo.config.ts` | Synthetic chain and terminal demo. Delete them when you go live |

## The failure: your RPC is behind Helios

> rpc-a.example does not have block 4, which Helios has verified. It is probably behind. Retry in a few seconds or switch to another RPC.

Helios verifies the head, but Tevm reads contract state from an ordinary execution RPC. In the demo that RPC stops one block early, just before the claim lands. A fork of its `latest` block would still say "Claiming now pays 12 ETH" for a grant that has already been paid.

`previewAtHead` avoids this in two steps. It compares the RPC's block hash with the verified one, and it pins every state read to that block number. If the hashes differ, it throws `RpcOutOfSyncError` instead of answering.

To recover, press **Try again** once the RPC has caught up, or pick another RPC. If the message says the RPC "serves a different block", check that it is on the same network.

**What this does not prove:** a matching hash shows that the RPC knows the verified block. It does not prove the contract storage the RPC returns, so a dishonest RPC can still give a wrong preview.

## Go live

In `src/routes/claim/+page.svelte`, replace the five demo lines with:

```ts
const RPC_URLS = ["https://your-rpc.example/key", "https://your-backup-rpc.example/key"];
const validation = validateHeliosParams({ rpcUrl: RPC_URLS[0], chainId: 1 });
if (!validation.ok) throw new Error(validation.errors.join(". "));

claimCall = GrantVault.withAddress("0xYourVaultAddress").write.claim() as ContractCall;
rpcs = RPC_URLS.map((url) => ({ name: new URL(url).host, transport: http(url)({}) }));
const bridge = RustBridge.getInstance();
await bridge.start(validation.params);
```

Add these imports:

```ts
import { http } from "viem";
import { GrantVault } from "../../../contracts/GrantVault.s.sol";
import { validateHeliosParams } from "../../lib/helios-config.js";
```

Then use the connected wallet's address as `from`, send `claimCall` with that wallet in `claim()`, and remove the demo controls with their `hr` style. Run the app with `pnpm tauri dev`, because Helios needs the native side.

## Check it

```bash
node smoke.mjs           # exact demo output and unit tests
node smoke.mjs --full    # also type-checks, builds, and clicks through /claim in Chromium
```

`--full` uses Playwright's Chromium. Install it with `pnpm exec playwright install chromium` in `app`, or set `PW_CHANNEL=chrome` to use your own Chrome. Both commands accept an app directory: `node smoke.mjs ../my-app`.

## Tested versions

`setup.mjs` pins Krome to commit `50e6a1b4fa163474fb68e8fdb20d05450c40379e`. Krome's `package.json` pins pnpm 12.30.1, and its lockfile pins every dependency, including tevm 1.0.0-next.149, viem 2.46.0, svelte 5.61.1 and vite 8.4.4.

- The install warns that `@tevm/contract` wants Node 24. The recipe was tested on Node 22.24.
- Behind a proxy, set `NODE_USE_ENV_PROXY=1` so that `setup.mjs` can download Krome.
