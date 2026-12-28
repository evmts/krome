import { formatEther, type Address } from "viem";
import type { Block } from "../lib/block-poller.js";
import { previewAtHead, type ContractCall, type ExecutionRpc } from "../lib/verified-preview.js";

export const utc = (seconds: bigint) =>
  new Date(Number(seconds) * 1000).toISOString().replace("T", " ").replace(".000Z", " UTC");

export interface ClaimPreview {
  canClaim: boolean;
  text: string;
}

/** Turns a preview of `GrantVault.claim()` into what the user needs to know. */
export async function previewClaim(options: {
  head: Pick<Block, "number" | "hash">;
  rpc: ExecutionRpc;
  from: Address;
  call: ContractCall;
}): Promise<ClaimPreview> {
  const preview = await previewAtHead(options);
  if (preview.ok) {
    return { canClaim: true, text: `Claiming now pays ${formatEther(preview.result as bigint)} ETH.` };
  }
  const [when] = preview.args as [bigint];
  switch (preview.error) {
    case "CliffNotReached":
      return { canClaim: false, text: `Nothing to claim yet. The cliff ends ${utc(when)}.` };
    case "NothingToClaim":
      return { canClaim: false, text: `Nothing left to claim. The next month unlocks ${utc(when)}.` };
    default:
      return { canClaim: false, text: `Claiming would fail: ${preview.error}.` };
  }
}
