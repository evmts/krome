/**
 * Synthetic mainnet for the claim preview, so the example runs offline. One
 * Tevm client plays the chain. `invoke` answers the Tauri commands the way
 * Helios would, and `rpc` is an execution RPC that can fall behind.
 *
 * Delete this file when you connect the page to real endpoints.
 */
import { createMemoryClient, numberToHex, parseEther, type Address, type Hex } from "tevm";
import { mainnet } from "tevm/common";
import { GrantVault } from "../../contracts/GrantVault.s.sol";
import type { ContractCall, ExecutionRpc } from "../lib/verified-preview.js";

const DAY = 86_400n;
const SLOT_SECONDS = 12n;
const FIRST_HEAD = BigInt(Date.parse("2026-03-02T09:00:11Z") / 1000);

/** 48 ETH over 48 months, 12-month cliff. The cliff ends 9 seconds after the first head. */
export const GRANT = {
  contributor: "0x00000000000000000000000000000000000a11ce" as Address,
  total: parseEther("48"),
  months: 48n,
  cliffMonths: 12n,
  start: FIRST_HEAD + 9n - 12n * 30n * DAY,
};

export async function createDemoChain() {
  const chain = createMemoryClient({ common: mainnet, loggingLevel: "error" });
  let timestamp = FIRST_HEAD - SLOT_SECONDS;

  // Tevm stamps mined blocks with Date.now(), so pin it to the slot's time.
  async function mineBlock() {
    const realNow = Date.now;
    Date.now = () => Number(timestamp) * 1000;
    try {
      await chain.tevmMine();
    } finally {
      Date.now = realNow;
    }
    timestamp += SLOT_SECONDS;
  }

  await chain.tevmSetAccount({ address: GRANT.contributor, balance: parseEther("0.5") });
  const { createdAddress } = await chain.tevmDeploy({
    ...GrantVault.deploy(GRANT.contributor, GRANT.start, GRANT.months, GRANT.cliffMonths),
    value: GRANT.total,
    addToMempool: true,
  });
  await mineBlock();
  await mineBlock();

  const claimCall: ContractCall = GrantVault.withAddress(createdAddress).write.claim();
  const height = () => chain.getBlockNumber({ cacheTime: 0 });
  const getBlock = (number: bigint, full = false) =>
    chain.request({ method: "eth_getBlockByNumber", params: [numberToHex(number), full] });

  return {
    claimCall,
    mineBlock,

    /** Stands in for the user's wallet. The next mined block includes the claim. */
    async sendClaim() {
      await chain.tevmContract({ ...claimCall, from: GRANT.contributor, addToMempool: true } as any);
    },

    /** Pass to `new RustBridge(...)` in place of Tauri's `invoke`. */
    async invoke(command: string): Promise<any> {
      if (command === "start_helios") return null;
      if (command === "get_latest_block") return getBlock(await height());
      throw `unknown command ${command}`;
    },

    /** An execution RPC. `stuckAt` returns the block it has stopped at, if any. */
    rpc(name: string, stuckAt: () => bigint | undefined = () => undefined): ExecutionRpc {
      async function request({ method, params = [] }: { method: string; params?: any }): Promise<any> {
        const tip = stuckAt() ?? (await height());
        const resolve = (tag: Hex | "latest") => (tag === "latest" ? tip : BigInt(tag));

        if (method === "eth_blockNumber") return numberToHex(tip);
        if (method === "eth_getBlockByNumber") {
          const number = resolve(params[0]);
          return number > tip ? null : getBlock(number, params[1]);
        }
        if (method === "eth_chainId") return chain.request({ method });

        // Everything else a fork needs is a state read whose last param is the block.
        const block = resolve(params.at(-1));
        if (block > tip) throw Object.assign(new Error("header not found"), { code: -32000 });
        if (method === "eth_getProof") {
          // Tevm serves proofs only when it is itself a fork, so assemble the
          // account fields. The proof nodes stay empty; Tevm does not check them.
          const [address] = params;
          const account = await chain.tevmGetAccount({ address, blockTag: block, throwOnFail: false });
          return {
            address,
            accountProof: [],
            storageProof: [],
            balance: numberToHex(account.balance),
            nonce: numberToHex(account.nonce),
            codeHash: account.codeHash,
            storageHash: account.storageRoot,
          };
        }
        return chain.request({ method, params: [...params.slice(0, -1), numberToHex(block)] } as any);
      }
      return { name, transport: { request } };
    },
  };
}
