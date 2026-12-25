/**
 * A complete ETH statement for one key-controlled account.
 *
 * Why this can prove a negative. For an externally owned account every way of
 * losing ETH raises its nonce: its own transaction does, and so does the
 * authorization needed to attach code to it (EIP-7702). The nonce never falls.
 * So if two verified blocks show the same nonce, no code, and the same balance,
 * nothing left the account between them, therefore nothing arrived either.
 * An interval like that is closed with two proofs, however long it is. Any
 * other interval is split until each change is pinned to a single block.
 *
 * Out of scope: tokens, contract wallets, and accounts with delegated code.
 * Accounts with code are reported as `complete: false`, never as silence.
 */
import { numberToHex, type Hex } from "viem";
import {
  HISTORY_WINDOW, ProofError, historyCall, verifyAccount, verifyHeader, verifyHistory,
  type Account, type Header, type Rpc,
} from "./proof.ts";

export interface Point extends Account {
  number: number;
  hash: Hex;
  timestamp: number;
}

export interface Entry {
  block: number;
  hash: Hex;
  timestamp: number;
  /** Net change and nonce change, both proven. */
  delta: bigint;
  nonceDelta: bigint;
  /**
   * Breakdown read from the untrusted block body, constrained to sum to `delta`.
   * `indirectIn` is value with no transaction addressed to the account: paid by
   * a contract. A negative remainder is impossible and clears `explained`.
   */
  directIn: bigint;
  withdrawals: bigint;
  indirectIn: bigint;
  out: bigint;
  fees: bigint;
  explained: boolean;
}

export interface Journal {
  address: Hex;
  /** Verified points, oldest first. The last one is where the next sync resumes. */
  checkpoints: Point[];
  entries: Entry[];
}

export interface SyncResult {
  journal: Journal;
  added: Entry[];
  /** Entries withdrawn because their block left the canonical chain. */
  reverted: Entry[];
  /** True when no change since the resumed checkpoint can have been missed. */
  complete: boolean;
  rounds: number;
  probes: number;
}

export interface SyncOptions {
  /** Probes per open interval and round. More probes trade bytes for round trips. */
  arity?: number;
  /**
   * Untrusted guesses at interesting blocks, for example from eth_getLogs.
   * Wrong or missing guesses cost time, never correctness.
   */
  hints?: (from: number, to: number) => Promise<number[]>;
  maxCheckpoints?: number;
}

/** Providers cap JSON-RPC batches (geth: 1000 calls) and proof keys per call. */
const MAX_BATCH = 100;

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Same nonce and same balance. Proves silence when `a` has no code. */
export function isUnchanged(a: Account, b: Account): boolean {
  return a.nonce === b.nonce && a.balance === b.balance;
}

/** Interior points that split (lo, hi) into `arity` + 1 near-equal parts. */
export function splitPoints(lo: number, hi: number, arity: number): number[] {
  const inner = hi - lo - 1;
  const k = Math.min(arity, inner);
  return Array.from({ length: k }, (_, i) => lo + 1 + Math.floor(((i + 1) * inner) / (k + 1)))
    .filter((n, i, all) => n > lo && n < hi && all.indexOf(n) === i);
}

class Prober {
  rounds = 0;
  probes = 0;
  private anchors: Header[];
  private points = new Map<number, Point>();
  readonly rpc: Rpc;
  readonly address: Hex;
  readonly head: Header;

  constructor(rpc: Rpc, address: Hex, head: Header) {
    [this.rpc, this.address, this.head] = [rpc, address, head];
    this.anchors = [head];
  }

  /** Extends trusted anchors back so that every n >= `lowest` is in some window. */
  async reach(lowest: number) {
    let last = this.anchors.at(-1)!;
    while (last.number - HISTORY_WINDOW > lowest) {
      const n = last.number - HISTORY_WINDOW;
      const [proof, block] = await this.batch([
        historyCall([n], last), { method: "eth_getBlockByNumber", params: [numberToHex(n), false] }]);
      last = verifyHeader(block, n, (await verifyHistory([n], proof, last)).get(n)!);
      this.anchors.push(last);
    }
  }

  /** One round: large batches are split and sent concurrently. */
  private async batch(calls: Parameters<Rpc>[0]): Promise<any[]> {
    this.rounds++;
    return (await Promise.all(chunks(calls, MAX_BATCH).map((c) => this.rpc(c)))).flat();
  }

  /** Verified account state at each block, fetched in one round trip. */
  async at(numbers: number[]): Promise<Point[]> {
    const todo = [...new Set(numbers)].filter((n) => !this.points.has(n));
    if (todo.length > 0) {
      const groups = new Map<Header, number[]>();
      for (const n of todo) {
        if (n === this.head.number) continue;
        const anchor = this.anchors.find((a) => n < a.number && n >= a.number - HISTORY_WINDOW);
        if (!anchor) throw new ProofError(`block ${n} is not reachable from the trusted head`);
        groups.set(anchor, [...(groups.get(anchor) ?? []), n]);
      }
      const history = [...groups].flatMap(([anchor, ns]) => chunks(ns, MAX_BATCH).map((c) => [anchor, c] as const));
      const results = await this.batch([
        ...history.map(([anchor, ns]) => historyCall(ns, anchor)),
        ...todo.flatMap((n) => [
          { method: "eth_getProof", params: [this.address, [], numberToHex(n)] },
          ...(n === this.head.number ? [] : [{ method: "eth_getBlockByNumber", params: [numberToHex(n), false] }]),
        ]),
      ]);
      const hashes = new Map<number, Hex>();
      for (const [i, [anchor, ns]] of history.entries()) {
        for (const [n, h] of await verifyHistory(ns, results[i], anchor)) hashes.set(n, h);
      }
      let i = history.length;
      for (const n of todo) {
        const proof = results[i++];
        const header = n === this.head.number ? this.head : verifyHeader(results[i++], n, hashes.get(n)!);
        const account = await verifyAccount(this.address, proof, header);
        this.points.set(n, { number: n, hash: header.hash, timestamp: header.timestamp, ...account });
        this.probes++;
      }
    }
    return numbers.map((n) => this.points.get(n)!);
  }

  async explain(changes: [Point, Point][]): Promise<Entry[]> {
    if (changes.length === 0) return [];
    const blocks = await this.batch(changes.map(([, b]) => (
      { method: "eth_getBlockByNumber", params: [numberToHex(b.number), true] })));
    const me = this.address.toLowerCase();
    const mine = blocks.map((block, i) => {
      verifyHeader(block, changes[i]![1].number, changes[i]![1].hash);
      return (block.transactions as any[]).filter((t) => t.from.toLowerCase() === me || t.to?.toLowerCase() === me);
    });
    const hashes = mine.flat().map((t) => t.hash);
    const receipts = hashes.length === 0 ? [] : await this.batch(
      hashes.map((h) => ({ method: "eth_getTransactionReceipt", params: [h] })));
    const receiptOf = new Map(hashes.map((h, i) => [h, receipts[i]]));

    return changes.map(([a, b], i) => {
      const e: Entry = {
        block: b.number, hash: b.hash, timestamp: b.timestamp,
        delta: b.balance - a.balance, nonceDelta: b.nonce - a.nonce,
        directIn: 0n, withdrawals: 0n, indirectIn: 0n, out: 0n, fees: 0n, explained: true,
      };
      let sent = 0n;
      for (const t of mine[i]!) {
        const r = receiptOf.get(t.hash);
        const value = r?.status === "0x1" ? BigInt(t.value) : 0n;
        if (!r) e.explained = false;
        if (t.to?.toLowerCase() === me) e.directIn += value;
        if (t.from.toLowerCase() === me) {
          sent++;
          e.out += value;
          if (r) e.fees += BigInt(r.gasUsed) * BigInt(r.effectiveGasPrice)
            + BigInt(r.blobGasUsed ?? 0) * BigInt(r.blobGasPrice ?? 0);
        }
      }
      for (const w of blocks[i].withdrawals ?? []) {
        if (w.address.toLowerCase() === me) e.withdrawals += BigInt(w.amount) * 1_000_000_000n;
      }
      e.indirectIn = e.delta - e.directIn - e.withdrawals + e.out + e.fees;
      if (e.indirectIn < 0n || sent !== e.nonceDelta) e.explained = false;
      return e;
    });
  }
}

/** Starts a journal at a block the caller chose, verified against the head. */
export async function openJournal(rpc: Rpc, address: Hex, from: number, head: Header): Promise<Journal> {
  const prober = new Prober(rpc, address, head);
  await prober.reach(from);
  return { address, checkpoints: await prober.at([from]), entries: [] };
}

/**
 * Brings `journal` up to the trusted `head`. The input is never mutated, so a
 * failed or interrupted sync leaves the previous journal valid for a retry.
 */
export async function syncJournal(
  rpc: Rpc, journal: Journal, head: Header, options: SyncOptions = {},
): Promise<SyncResult> {
  const { arity = 15, hints, maxCheckpoints = 8 } = options;
  const prober = new Prober(rpc, journal.address, head);
  const candidates = journal.checkpoints.filter((c) => c.number <= head.number);
  const oldest = candidates[0];
  if (!oldest) throw new ProofError("trusted head is behind the journal");

  // 1. Resume from the newest checkpoint that is still on the trusted chain.
  await prober.reach(oldest.number);
  let base: Point | undefined;
  let live: Point[] = [];
  const last = candidates.at(-1)!;
  const [now, seen] = await prober.at([head.number, last.number]);
  if (seen!.hash === last.hash) {
    [base, live] = [last, candidates];
  } else {
    const again = await prober.at(candidates.map((c) => c.number));
    live = candidates.filter((c, i) => again[i]!.hash === c.hash);
    base = live.at(-1);
  }
  if (!base) throw new ProofError("reorg is deeper than every checkpoint; start a new journal");
  const kept = journal.entries.filter((e) => e.block <= base.number);
  const reverted = journal.entries.filter((e) => e.block > base.number);

  // 2. Split every interval that is not proven silent.
  const changes: [Point, Point][] = [];
  let open: [Point, Point][] = [];
  let complete = true;
  const consider = (a: Point, b: Point) => {
    if (a.number === b.number) return;
    if (isUnchanged(a, b)) {
      // Code can move ETH without touching the nonce, so equality proves less.
      if (a.hasCode && b.number - a.number > 1) complete = false;
      return;
    }
    if (b.number - a.number === 1) changes.push([a, b]);
    else open.push([a, b]);
  };
  consider(base, now!);
  let guesses = open.length > 0 && hints ? await hints(base.number + 1, head.number).catch(() => []) : [];
  guesses = guesses.filter((n) => Number.isSafeInteger(n)).slice(0, 500);
  while (open.length > 0) {
    const todo = open;
    open = [];
    const plan = todo.map(([a, b]) => {
      const guided = [...new Set(guesses.flatMap((n) => [n - 1, n]))]
        .filter((n) => n > a.number && n < b.number).sort((x, y) => x - y);
      return guided.length > 0 ? guided : splitPoints(a.number, b.number, arity);
    });
    guesses = [];
    await prober.at(plan.flat());
    for (const [i, [a, b]] of todo.entries()) {
      const line = [a, ...(await prober.at(plan[i]!)), b];
      for (let j = 1; j < line.length; j++) consider(line[j - 1]!, line[j]!);
    }
  }
  changes.sort((x, y) => x[1].number - y[1].number);

  // 3. Explain each change, then publish the new journal in one step.
  const added = await prober.explain(changes);
  const checkpoints = now!.number === base.number ? live : [...live, now!];
  if (checkpoints.length > maxCheckpoints) checkpoints.splice(1, checkpoints.length - maxCheckpoints);
  const entries = [...kept, ...added];
  const moved = entries.reduce((sum, e) => sum + e.delta, 0n);
  if (checkpoints[0]!.balance + moved !== now!.balance) throw new ProofError("statement does not balance");
  return {
    journal: { address: journal.address, checkpoints, entries },
    added, reverted,
    complete,
    rounds: prober.rounds, probes: prober.probes,
  };
}

const TAG = "bigint:";
export const serialize = (journal: Journal) =>
  JSON.stringify(journal, (_k, v) => (typeof v === "bigint" ? TAG + v : v));
export const deserialize = (text: string): Journal =>
  JSON.parse(text, (_k, v) => (typeof v === "string" && v.startsWith(TAG) ? BigInt(v.slice(TAG.length)) : v));
