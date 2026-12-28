import { createMemoryClient } from "tevm";
import { decodeErrorResult, type Abi, type Address, type Hex } from "viem";
import type { Block } from "./block-poller.js";

/** An execution RPC. Its answers are not verified; `name` is shown in errors. */
export interface ExecutionRpc {
  name: string;
  transport: { request: (args: { method: string; params?: any }) => Promise<any> };
}

/** What `contract.write.fn(...args)` returns for a Tevm `.sol` import. */
export interface ContractCall {
  abi: Abi;
  address: Address;
  functionName: string;
  args?: readonly unknown[];
}

export type Preview =
  | { ok: true; result: unknown; gasUsed: bigint }
  | { ok: false; error: string; args: readonly unknown[] };

/** The execution RPC does not serve the block that Helios verified. */
export class RpcOutOfSyncError extends Error {
  override name = "RpcOutOfSyncError";

  constructor(
    readonly rpcName: string,
    readonly head: Pick<Block, "number" | "hash">,
    readonly servedHash: Hex | undefined,
  ) {
    const height = BigInt(head.number);
    super(
      servedHash === undefined
        ? `${rpcName} does not have block ${height}, which Helios has verified. ` +
            "It is probably behind. Retry in a few seconds or switch to another RPC."
        : `${rpcName} serves a different block ${height} than the one Helios verified. ` +
            "Check that it is on the same network, or switch to another RPC.",
    );
  }
}

/**
 * Runs a contract write locally, against the state at a block Helios verified,
 * and reports what it would do. Nothing is signed or sent.
 *
 * Throws `RpcOutOfSyncError` instead of answering when the RPC does not serve
 * that exact block. Every read is pinned to the block's number: a fork of
 * `latest` would silently use whatever block the RPC happens to be on.
 */
export async function previewAtHead(options: {
  head: Pick<Block, "number" | "hash">;
  rpc: ExecutionRpc;
  from: Address;
  call: ContractCall;
}): Promise<Preview> {
  const { head, rpc, from, call } = options;

  async function checkHead() {
    const served = await rpc.transport.request({
      method: "eth_getBlockByNumber",
      params: [head.number, false],
    });
    if (served?.hash !== head.hash) throw new RpcOutOfSyncError(rpc.name, head, served?.hash);
  }

  await checkHead();

  const fork = createMemoryClient({
    fork: { transport: rpc.transport, blockTag: BigInt(head.number) },
  });
  const outcome = await fork.tevmContract({ ...call, from, throwOnFail: false } as any);

  // Number-pinned reads can cross a reorg. Check again before reporting a payout or a revert.
  const failure = outcome.errors?.[0];
  if (failure !== undefined && failure.name !== "Revert") throw failure;
  await checkHead();
  if (failure === undefined) {
    return { ok: true, result: outcome.data, gasUsed: outcome.executionGasUsed };
  }
  const { errorName, args } = decodeErrorResult({ abi: call.abi, data: outcome.rawData });
  return { ok: false, error: errorName, args: args ?? [] };
}
