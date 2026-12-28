/** Plays the whole scenario in a terminal: pnpm exec vite-node -c claim-demo.config.ts src/claim/transcript.ts */
import { RustBridge } from "../lib/rust-bridge.js";
import { validateHeliosParams } from "../lib/helios-config.js";
import { RpcOutOfSyncError } from "../lib/verified-preview.js";
import { previewClaim, utc } from "./claim-preview.js";
import { createDemoChain, GRANT } from "./demo-chain.js";

const LAST_BLOCK = 4n;

const chain = await createDemoChain();
let stuckAt: bigint | undefined;
const primary = chain.rpc("rpc-a.example", () => stuckAt);
const backup = chain.rpc("rpc-b.example");
let rpc = primary;

const validation = validateHeliosParams({ rpcUrl: "https://rpc-a.example/eth", chainId: 1 });
if (!validation.ok) throw new Error(validation.errors.join(". "));
const bridge = new RustBridge(chain.invoke);
await bridge.start(validation.params);
console.log(`Helios started on chain ${validation.params.chainId}`);

const preview = (head: { number: string; hash: string }) =>
  previewClaim({ head, rpc, from: GRANT.contributor, call: chain.claimCall });

// Polls every second in a real app. Here each wait mines the next block, so the
// run takes no time and always prints the same thing.
const heads = bridge.getLatestBlock({ sleep: () => chain.mineBlock() });

for await (const head of heads) {
  const height = BigInt(head.number);
  console.log(`\nVerified block ${height}, ${utc(BigInt(head.timestamp))}`);
  try {
    const { canClaim, text } = await preview(head);
    console.log(`  ${rpc.name}: ${text}`);
    if (canClaim) {
      stuckAt = height;
      await chain.sendClaim();
      console.log(`  The wallet sends claim(). ${primary.name} stops at block ${height}.`);
    }
  } catch (error) {
    if (!(error instanceof RpcOutOfSyncError)) throw error;
    console.log(`  Preview refused: ${error.message}`);
    rpc = backup;
    console.log(`  Switched to ${rpc.name}.`);
    console.log(`  ${rpc.name}: ${(await preview(head)).text}`);
  }
  if (height === LAST_BLOCK) break;
}
