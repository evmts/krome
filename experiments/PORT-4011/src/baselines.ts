/**
 * The two incumbents. Both are given more than the shipped template does.
 *
 * ORIGINAL drives the unmodified `pollLatestBlock` from evmts/krome and adds
 * the obvious app code: look for payments in every block it yields.
 *
 * IMPROVED is the best design found on the same stack: remember the last block
 * and scan everything since, with full bodies, batched and concurrent. It also
 * compares the result with the verified head balance, so it knows when its list
 * does not add up. After Amsterdam (EIP-7708) it uses transfer logs instead.
 */
import { numberToHex, pad, type Hex } from "viem";
import type { Rpc } from "./proof.ts";

export interface Payments {
  /** block -> wei received in that block */
  incoming: Map<number, bigint>;
  /** Balance change the list cannot account for; undefined if not checked. */
  unexplained?: bigint;
}

export const TRANSFER: Hex = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export const ETH_LOG_ADDRESS: Hex = "0xfffffffffffffffffffffffffffffffffffffffe";

function scan(block: any, me: string, incoming: Map<number, bigint>) {
  let out = 0n;
  const own: Hex[] = [];
  const add = (v: bigint) => {
    const n = Number(block.number);
    if (v > 0n) incoming.set(n, (incoming.get(n) ?? 0n) + v);
  };
  for (const t of block.transactions) {
    if (t.to?.toLowerCase() === me) add(BigInt(t.value));
    if (t.from.toLowerCase() === me) {
      out += BigInt(t.value);
      own.push(t.hash);
    }
  }
  for (const w of block.withdrawals ?? []) if (w.address.toLowerCase() === me) add(BigInt(w.amount) * 1_000_000_000n);
  return { out, own };
}

/** Runs the original generator for `polls` polls. `between` scripts the world. */
export async function original(
  pollLatestBlock: (o: any) => AsyncGenerator<any>, rpc: Rpc, address: Hex, polls: number,
  between: (poll: number) => void = () => {},
): Promise<Payments & { yielded: number; error?: string }> {
  const incoming = new Map<number, bigint>();
  let yielded = 0;
  let error: string | undefined;
  let n = 0;
  let finish = () => {};
  const done = new Promise<void>((r) => { finish = r; });
  const iterator = pollLatestBlock({
    fetchBlock: async () => (await rpc([{ method: "eth_getBlockByNumber", params: ["latest", false] }]))[0],
    sleep: async () => {
      if (++n < polls) return between(n);
      finish();
      await new Promise(() => {});
    },
    onError: () => {},
  });
  const loop = (async () => {
    for await (const block of iterator) {
      yielded++;
      const [full] = await rpc([{ method: "eth_getBlockByHash", params: [block.hash, true] }]);
      scan(full, address.toLowerCase(), incoming);
    }
  })().catch((e) => { error = (e as Error).message; });
  await Promise.race([loop, done]);
  return error === undefined ? { incoming, yielded } : { incoming, yielded, error };
}

export async function improvedScan(rpc: Rpc, address: Hex, from: number, to: number): Promise<Payments> {
  const me = address.toLowerCase();
  const incoming = new Map<number, bigint>();
  let spent = 0n;
  const own: Hex[] = [];
  let next = from + 1;
  const worker = async () => {
    while (next <= to) {
      const first = next;
      next += 20;
      const numbers = Array.from({ length: Math.min(20, to - first + 1) }, (_, i) => first + i);
      for (const block of await rpc(numbers.map((n) => (
        { method: "eth_getBlockByNumber", params: [numberToHex(n), true] })))) {
        const r = scan(block, me, incoming);
        spent += r.out;
        own.push(...r.own);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const receipts = await rpc(own.map((h) => ({ method: "eth_getTransactionReceipt", params: [h] })));
  for (const r of receipts) spent += BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice);
  return { incoming, unexplained: await gap(rpc, address, from, to, incoming, spent) };
}

/** Amsterdam only. A transaction that only pays a fee has no log and stays unexplained. */
export async function improvedLogs(rpc: Rpc, address: Hex, from: number, to: number): Promise<Payments> {
  const incoming = new Map<number, bigint>();
  const [ins, outs] = await transferLogs(rpc, address, from + 1, to);
  for (const l of ins) incoming.set(Number(l.blockNumber), (incoming.get(Number(l.blockNumber)) ?? 0n) + BigInt(l.data));
  let spent = outs.reduce((s: bigint, l: any) => s + BigInt(l.data), 0n);
  const own = [...new Set(outs.map((l) => l.transactionHash))];
  for (const r of await rpc(own.map((h) => ({ method: "eth_getTransactionReceipt", params: [h] })))) {
    if (r.from.toLowerCase() === address.toLowerCase()) spent += BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice);
  }
  return { incoming, unexplained: await gap(rpc, address, from, to, incoming, spent) };
}

export async function transferLogs(rpc: Rpc, address: Hex, from: number, to: number): Promise<[any[], any[]]> {
  const me = pad(address, { size: 32 });
  const q = (topics: unknown[]) => ({ method: "eth_getLogs", params: [
    { address: ETH_LOG_ADDRESS, fromBlock: numberToHex(from), toBlock: numberToHex(to), topics }] });
  return (await rpc([q([TRANSFER, null, me]), q([TRANSFER, me])])) as [any[], any[]];
}

async function gap(rpc: Rpc, a: Hex, from: number, to: number, incoming: Map<number, bigint>, spent: bigint) {
  const [x, y] = await rpc([from, to].map((n) => ({ method: "eth_getBalance", params: [a, numberToHex(n)] })));
  const listed = [...incoming.values()].reduce((s, v) => s + v, 0n);
  return BigInt(y) - BigInt(x) - listed + spent;
}
