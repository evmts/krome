import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { http } from "viem";
import { expect, test } from "vitest";
import { previewClaim } from "../claim/claim-preview.js";
import { createDemoChain, GRANT } from "../claim/demo-chain.js";
import { RustBridge } from "./rust-bridge.js";
import { previewAtHead, RpcOutOfSyncError, type ExecutionRpc } from "./verified-preview.js";

/** A demo chain, plus the current head as Helios reports it. */
async function setup() {
  const chain = await createDemoChain();
  const bridge = new RustBridge(chain.invoke);
  return { chain, head: () => bridge.getBlock(), call: chain.claimCall, from: GRANT.contributor };
}

/** Passes requests through and records them. `edit` can change an answer. */
function spy(rpc: ExecutionRpc, edit: (method: string, result: any) => any = (_, result) => result) {
  const requests: { method: string; params?: any }[] = [];
  const request = async (args: { method: string; params?: any }) => {
    requests.push(args);
    return edit(args.method, await rpc.transport.request(args));
  };
  return { requests, rpc: { name: rpc.name, transport: { request } } };
}

test("reports the revert, then the payout once the head passes the cliff", async () => {
  const { chain, head, call, from } = await setup();
  const rpc = chain.rpc("rpc-a.example");

  expect(await previewAtHead({ head: await head(), rpc, from, call })).toEqual({
    ok: false,
    error: "CliffNotReached",
    args: [BigInt(Date.parse("2026-03-02T09:00:20Z") / 1000)],
  });
  await chain.mineBlock();
  expect(await previewAtHead({ head: await head(), rpc, from, call })).toMatchObject({
    ok: true,
    result: 12n * 10n ** 18n,
  });
});

test("an RPC behind the head is refused, though its own latest block would answer", async () => {
  const { chain, head, call, from } = await setup();
  await chain.mineBlock();
  const before = await head();
  let stuckAt: bigint | undefined = BigInt(before.number);
  const stuck = chain.rpc("rpc-a.example", () => stuckAt);
  await chain.sendClaim();
  await chain.mineBlock();

  // What a preview against the RPC's latest block says: 12 ETH, already paid out.
  const stale = await previewClaim({ head: before, rpc: stuck, from, call });
  expect(stale).toEqual({ canClaim: true, text: "Claiming now pays 12 ETH." });

  await expect(previewClaim({ head: await head(), rpc: stuck, from, call })).rejects.toThrow(
    "rpc-a.example does not have block 4, which Helios has verified. " +
      "It is probably behind. Retry in a few seconds or switch to another RPC.",
  );

  // Both ways out: another RPC, or the same one after it catches up.
  const claimed = {
    canClaim: false,
    text: "Nothing left to claim. The next month unlocks 2026-04-01 09:00:20 UTC.",
  };
  expect(await previewClaim({ head: await head(), rpc: chain.rpc("rpc-b.example"), from, call })).toEqual(claimed);
  stuckAt = undefined;
  expect(await previewClaim({ head: await head(), rpc: stuck, from, call })).toEqual(claimed);
});

test("a different block at the same height is refused before any state is read", async () => {
  const { chain, head, call, from } = await setup();
  const { requests, rpc } = spy(chain.rpc("rpc-a.example"), (method, result) =>
    method === "eth_getBlockByNumber" ? { ...result, hash: `0x${"11".repeat(32)}` } : result,
  );
  const error = await previewAtHead({ head: await head(), rpc, from, call }).catch((e) => e);
  expect(error).toBeInstanceOf(RpcOutOfSyncError);
  expect(error.message).toMatch(/^rpc-a\.example serves a different block 2 than the one Helios verified\./);
  expect(requests.map((r) => r.method)).toEqual(["eth_getBlockByNumber"]);
});

test.each(["payout", "revert"])("refuses a %s if the RPC changes blocks during state reads", async (result) => {
  const { chain, head, call, from } = await setup();
  if (result === "payout") await chain.mineBlock();
  const verified = await head();
  let readState = false;
  const { rpc } = spy(chain.rpc("rpc-a.example"), (method, value) => {
    if (method === "eth_getStorageAt") readState = true;
    if (readState && method === "eth_getBlockByNumber") return { ...value, hash: `0x${"22".repeat(32)}` };
    return value;
  });

  await expect(previewAtHead({ head: verified, rpc, from, call })).rejects.toBeInstanceOf(RpcOutOfSyncError);
});

test("an RPC ahead of the head still answers for the verified block", async () => {
  const { chain, head, call, from } = await setup();
  const { requests, rpc } = spy(chain.rpc("rpc-a.example"));
  const verified = await head();
  await chain.mineBlock(); // the cliff passes here, but Helios has not verified it yet

  expect(await previewAtHead({ head: verified, rpc, from, call })).toMatchObject({ error: "CliffNotReached" });

  const reads = requests.filter((r) => /^eth_get(Proof|Code|StorageAt)$/.test(r.method));
  expect(new Set(reads.map((r) => r.method))).toEqual(new Set(["eth_getProof", "eth_getCode", "eth_getStorageAt"]));
  expect(new Set(reads.map((r) => r.params.at(-1)))).toEqual(new Set([verified.number]));
});

test("an RPC that fails mid-preview is an error, not a revert", async () => {
  const { chain, head, call, from } = await setup();
  const { rpc } = spy(chain.rpc("rpc-a.example"), (method, result) => {
    if (method === "eth_getStorageAt") throw new Error("socket closed");
    return result;
  });
  await expect(previewAtHead({ head: await head(), rpc, from, call })).rejects.toThrow(/socket closed/);
});

test("works over viem's http() transport", async () => {
  const { chain, head, call, from } = await setup();
  await chain.mineBlock();
  const { transport } = chain.rpc("local");
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const { id, method, params } = JSON.parse(body);
    const result = await transport.request({ method, params });
    res.setHeader("content-type", "application/json").end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const rpc = { name: url, transport: http(url)({}) };
    expect(await previewClaim({ head: await head(), rpc, from, call })).toMatchObject({ canClaim: true });
  } finally {
    server.close();
  }
});
