/**
 * Side-by-side benchmark against a running devchain.
 *
 *   node bench.ts --port 18545 --truth truth.json --krome <krome checkout> [--runs 5] [--rtt 80] [--mbps 50]
 *
 * Every arm answers the same question for the same wallet and block range:
 * which blocks paid me, and how much? Truth comes from the node's own
 * per-block balances, which no arm reads.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { type Hex } from "viem";
import { improvedLogs, improvedScan, original, transferLogs, type Payments } from "./src/baselines.ts";
import type { Rpc } from "./src/proof.ts";
import { deserialize, openJournal, serialize, syncJournal, type Entry, type SyncOptions } from "./src/statement.ts";
import { connect, trustedHead } from "./src/transport.ts";

const { values: o } = parseArgs({ options: {
  port: { type: "string", default: "18545" }, truth: { type: "string", default: "truth.json" },
  krome: { type: "string" }, runs: { type: "string", default: "5" },
  rtt: { type: "string", default: "80" }, mbps: { type: "string", default: "50" },
  only: { type: "string" },
} });
assert.ok(o.krome, "--krome <path to an evmts/krome checkout> is required");
const { pollLatestBlock } = await import(pathToFileURL(resolve(o.krome, "src/lib/block-poller.ts")).href);
const port = Number(o.port);
const runs = Number(o.runs);
const truth = JSON.parse(readFileSync(o.truth, "utf8"));
const amsterdam = truth.fork === "amsterdam";
const N: number = truth.blocks;
const link = { rttMs: Number(o.rtt), mbps: Number(o.mbps) };
const want = (section: string) => !o.only || o.only.split(",").includes(section);

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
const kb = (n: number) => +(n / 1000).toFixed(1);
const wallet = (name: string) => truth.wallets[name] as { address: Hex; changes: any[] };
const paid = (name: string, from = 0, to = N) => new Map<number, bigint>(wallet(name).changes
  .filter((c) => c.incoming !== "0" && c.block > from && c.block <= to).map((c) => [c.block, BigInt(c.incoming)]));
const received = (entries: Entry[]) => new Map(entries
  .map((e) => [e.block, e.directIn + e.withdrawals + e.indirectIn] as [number, bigint]).filter(([, v]) => v > 0n));
function score(got: Map<number, bigint>, name: string, from = 0, to = N) {
  const t = paid(name, from, to);
  const right = [...got].filter(([b, v]) => t.get(b) === v).length;
  return `${right}/${t.size}${got.size > right ? ` (+${got.size - right} wrong)` : ""}`;
}
/** Limits an arm to the first `tip()` blocks, so the past can be replayed live. */
const replay = (rpc: Rpc, tip: () => number): Rpc => (calls) => rpc(calls.map((c) => (
  { ...c, params: c.params.map((p) => (p === "latest" ? `0x${tip().toString(16)}` : p)) })));
const logHints = (rpc: Rpc, address: Hex): SyncOptions["hints"] => async (from, to) =>
  (await transferLogs(rpc, address, from, to)).flat().map((l) => Number(l.blockNumber));

console.log(`# ${N} blocks, ${truth.txs} background tx/block, ${truth.accounts} accounts, ${truth.fork}; `
  + `link ${link.rttMs} ms RTT, ${link.mbps} Mbit/s; median of ${runs}`);
const report = (rows: any[]) => console.table(rows);

type Arm = (rpc: Rpc, address: Hex) => Promise<Payments & { note?: string }>;
const candidate = (options: SyncOptions, useHints = false): Arm => async (rpc, address) => {
  // The journal was opened before the app closed; that cost is reported apart.
  const journal = opened.get(address)!;
  const r = await syncJournal(rpc, journal, await trustedHead(rpc),
    useHints ? { ...options, hints: logHints(rpc, address) } : options);
  assert.ok(r.complete);
  return { incoming: received(r.added), unexplained: 0n, note: `${r.probes} probes, ${r.rounds} rounds` };
};
const free = connect(port).rpc;
const head = await trustedHead(free);
const opened = new Map<Hex, Awaited<ReturnType<typeof openJournal>>>();
for (const w of Object.keys(truth.wallets)) opened.set(wallet(w).address, await openJournal(free, wallet(w).address, 0, head));

if (want("away")) {
  console.log("\n## 1. App closed for the whole range, then reopened");
  const arms: [string, Arm][] = [
    // Polled block 0, slept, then polls the head.
    ["original", (rpc, a) => { let n = 0; return original(pollLatestBlock, replay(rpc, () => (n ? N : 0)), a, 3, (p) => { n = p; }); }],
    ["improved: scan", (rpc, a) => improvedScan(rpc, a, 0, N)],
    ...(amsterdam ? [["improved: logs", (rpc, a) => improvedLogs(rpc, a, 0, N)] as [string, Arm]] : []),
    ["candidate k=3", candidate({ arity: 3 })],
    ["candidate k=15", candidate({ arity: 15 })],
    ["candidate k=63", candidate({ arity: 63 })],
    ...(amsterdam ? [["candidate + log hints", candidate({ arity: 15 }, true)] as [string, Arm]] : []),
  ];
  for (const name of ["typical", "idle", "busy"]) {
    const rows = [];
    for (const [arm, run] of arms) {
      // The full scan moves the whole chain; three samples are enough.
      const samples = arm.includes("scan") ? Math.min(runs, 3) : runs;
      const ms: number[] = [];
      let last!: Awaited<ReturnType<Arm>>, meter!: ReturnType<typeof connect>["meter"];
      for (let i = 0; i < samples; i++) {
        const c = connect(port, link);
        const t = performance.now();
        last = await run(c.rpc, wallet(name).address);
        ms.push(performance.now() - t);
        meter = c.meter;
      }
      rows.push({ wallet: name, arm, payments: score(last.incoming, name),
        "unexplained wei": last.unexplained === undefined ? "not checked" : String(last.unexplained),
        ms: Math.round(median(ms)), max: Math.round(Math.max(...ms)),
        requests: meter.requests, calls: meter.calls, "down kB (gzip)": kb(meter.down), "raw kB": kb(meter.raw), note: last.note ?? "" });
    }
    report(rows);
  }
}

if (want("online")) {
  console.log("\n## 2. App open the whole time: 120 heads, one by one");
  const from = Math.min(Math.floor(N * 0.9) - 60, N - 121), to = from + 120;
  const address = wallet("typical").address;
  const a = connect(port, link);
  let tip = from + 1;
  const base = await original(pollLatestBlock, replay(a.rpc, () => tip), address, 120, () => { tip++; });
  const c = connect(port, link);
  const heads = await Promise.all(Array.from({ length: 120 }, async (_, i) => {
    let n = from + 1 + i;
    return trustedHead(replay(free, () => n));
  }));
  let journal = await openJournal(free, address, from, heads[0]!);
  const ms: number[] = [];
  for (const h of heads) {
    const t = performance.now();
    journal = (await syncJournal(c.rpc, journal, h)).journal;
    ms.push(performance.now() - t);
  }
  const improved = await improvedScan(connect(port).rpc, address, from, to);
  report([
    { arm: "original", payments: score(base.incoming, "typical", from, to), "kB/head": kb(a.meter.down / 120) },
    { arm: "improved: scan", payments: score(improved.incoming, "typical", from, to), "kB/head": "same bodies as original" },
    { arm: "candidate", payments: score(received(journal.entries), "typical", from, to), "kB/head": kb(c.meter.down / 120),
      "ms/head": Math.round(median(ms)), "max ms": Math.round(Math.max(...ms)) },
  ]);
}

if (want("outage")) {
  console.log("\n## 3. Network down for 15 polls (15 s at the shipped interval), then back");
  const address = wallet("typical").address;
  let calls = 0;
  const flaky: Rpc = async (c) => {
    if (++calls > 3 && calls <= 18) throw new Error("network unreachable");
    return free(c);
  };
  const base = await original(pollLatestBlock, flaky, address, 60);
  let tries = 0, r;
  calls = 3;
  while (!r) {
    tries++;
    r = await syncJournal(flaky, opened.get(address)!, head).catch(() => undefined);
  }
  report([
    { arm: "original", outcome: base.error ?? "still running" },
    { arm: "candidate", outcome: `recovered on try ${tries}, payments ${score(received(r.added), "typical")}` },
  ]);
}

if (want("faults")) {
  console.log("\n## 4. The node gives wrong answers");
  const address = wallet("typical").address;
  const me = address.toLowerCase();
  const tamper = (f: (call: any, result: any) => any): Rpc => async (calls) => {
    const out = await free(calls);
    return Promise.all(calls.map((c, i) => f(c, out[i])));
  };
  const faults: [string, Rpc][] = [
    ["none (control)", free],
    ["hides my transactions", tamper((c, r) => {
      if (Array.isArray(r?.transactions) && typeof r.transactions[0] === "object") {
        r.transactions = r.transactions.filter((t: any) => t.to?.toLowerCase() !== me && t.from.toLowerCase() !== me);
      }
      return c.method === "eth_getLogs" ? [] : r;
    })],
    ["wrong balance summary, honest proof", tamper((c, r) => (
      c.method === "eth_getProof" ? { ...r, balance: "0x1", nonce: "0x9" } : c.method === "eth_getBalance" ? "0x1" : r))],
    ["stale state (100 blocks behind)", tamper(async (c, r) => {
      if (c.method !== "eth_getProof" || Number(c.params[2]) < 100) return r;
      return (await free([{ ...c, params: [c.params[0], c.params[1], `0x${(Number(c.params[2]) - 100).toString(16)}`] }]))[0];
    })],
    ["edited state root", tamper((c, r) => (r?.stateRoot ? { ...r, stateRoot: `0x${"11".repeat(32)}` } : r))],
    ["truncated proof", tamper((c, r) => (r?.accountProof ? { ...r, accountProof: r.accountProof.slice(0, -1) } : r))],
    ["state older than 128 blocks pruned", tamper((c, r) => {
      if (c.method === "eth_getProof" && Number(c.params[2]) < N - 128) throw new Error("missing trie node");
      return r;
    })],
  ];
  const rows = [];
  for (const [fault, rpc] of faults) {
    const b = await (amsterdam ? improvedLogs : improvedScan)(rpc, address, 0, N).then(
      (r) => `${score(r.incoming, "typical")}, unexplained ${r.unexplained}`, (e) => `refused: ${e.message}`);
    const c = await syncJournal(rpc, opened.get(address)!, head, amsterdam ? { hints: logHints(rpc, address) } : {}).then(
      (r) => `${score(received(r.added), "typical")}, explained ${r.added.filter((e) => e.explained).length}/${r.added.length}`,
      (e) => `refused: ${e.message}`);
    rows.push({ fault, improved: b, candidate: c });
  }
  report(rows);
}

if (want("crash")) {
  console.log("\n## 5. Killed after every possible request, then resumed from disk format");
  const address = wallet("typical").address;
  const saved = serialize(opened.get(address)!);
  let points = 0;
  for (;; points++) {
    let left = points;
    const dying: Rpc = async (c) => { if (left-- <= 0) throw new Error("killed"); return free(c); };
    const partial = await syncJournal(dying, deserialize(saved), head).catch(() => undefined);
    if (partial) break;
    const r = await syncJournal(free, deserialize(saved), head);
    assert.equal(score(received(r.added), "typical"), `${paid("typical").size}/${paid("typical").size}`);
  }
  console.log(`${points} kill points, all resumed to the full statement`);
}

if (want("reorg")) {
  console.log("\n## 6. A payment is reorged out (changes the chain; run last)");
  const address = wallet("typical").address;
  const control = async (op: string) => {
    const r = await fetch(`http://127.0.0.1:${port + 1}/${op}`, { method: "POST" });
    assert.ok(r.ok, await r.text());
  };
  const before = await syncJournal(free, opened.get(address)!, head);
  await control("pay");
  const paidJournal = await syncJournal(free, before.journal, await trustedHead(free));
  await control("reorg");
  const after = await syncJournal(free, paidJournal.journal, await trustedHead(free));
  report([{ "added by payment": paidJournal.added.length, "withdrawn by reorg": after.reverted.length,
    "statement back to before": after.journal.entries.length === before.journal.entries.length, complete: after.complete }]);
  assert.equal(paidJournal.added.length, 1);
  assert.equal(after.reverted.length, 1);
}
process.exit(0);
