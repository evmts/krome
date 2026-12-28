/** Runs without a node: a small in-memory chain with real tries and headers. */
import assert from "node:assert/strict";
import test from "node:test";
import { createMPT, createMerkleProof } from "@ethereumjs/mpt";
import { bytesToHex, hexToBytes, keccak256, numberToHex, pad, toRlp, type Hex } from "viem";
import { HISTORY_ADDRESS, hashHeader, historySlot, type Rpc } from "../src/proof.ts";
import { deserialize, openJournal, serialize, splitPoints, syncJournal } from "../src/statement.ts";

const ME: Hex = "0x00000000000000000000000000000000000000aa";
const PAYER: Hex = "0x00000000000000000000000000000000000000bb";
const EMPTY_ROOT: Hex = "0x56e81f171bcc55a6ff8345e692c0f86e5b48e01b996cadc001622fb5e363b421";
const EMPTY_CODE = keccak256("0x");
const ZERO32 = pad("0x0", { size: 32 });
const q = (v: bigint | number): Hex => (BigInt(v) === 0n ? "0x" : numberToHex(BigInt(v)));

function rng(seed: number) {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

interface Step { in?: bigint; via?: bigint; out?: bigint; code?: Hex }

/** Builds one block per step. `via` is value that arrives without a transaction to ME. */
async function fakeChain(steps: Step[], salt = 0, start = 10n ** 18n) {
  const state = await createMPT({ useKeyHashing: true });
  const history = await createMPT({ useKeyHashing: true });
  const blocks: any[] = [];
  const roots: { state: Uint8Array; history: Uint8Array }[] = [];
  const receipts = new Map<string, any>();
  let [balance, nonce, code] = [start, 0n, EMPTY_CODE as Hex];
  for (let n = 0; n <= steps.length; n++) {
    const step = n === 0 ? {} : steps[n - 1]!;
    const transactions: any[] = [];
    const tx = (from: Hex, to: Hex, value: bigint) => {
      const hash = keccak256(toRlp([q(n), q(transactions.length), q(salt)]));
      transactions.push({ hash, from, to, value: numberToHex(value) });
      receipts.set(hash, { status: "0x1", gasUsed: "0x5208", effectiveGasPrice: "0x7" });
    };
    if (step.in) { tx(PAYER, ME, step.in); balance += step.in; }
    if (step.via) { tx(PAYER, PAYER, step.via); balance += step.via; }
    if (step.out !== undefined) { tx(ME, PAYER, step.out); balance -= step.out + 21000n * 7n; nonce++; }
    if (step.code) code = step.code;
    if (n > 0) await history.put(hexToBytes(historySlot(n - 1)), hexToBytes(toRlp(blocks[n - 1].hash)));
    const historyRoot = n === 0 ? EMPTY_ROOT : bytesToHex(history.root());
    await state.put(hexToBytes(ME), hexToBytes(toRlp([q(nonce), q(balance), EMPTY_ROOT, code])));
    await state.put(hexToBytes(HISTORY_ADDRESS), hexToBytes(toRlp(["0x01", "0x", historyRoot, ZERO32])));
    await state.put(hexToBytes(PAYER), hexToBytes(toRlp([q(n + salt), "0x01", EMPTY_ROOT, EMPTY_CODE])));
    const block: any = {
      parentHash: blocks[n - 1]?.hash ?? ZERO32, sha3Uncles: ZERO32, miner: PAYER,
      stateRoot: bytesToHex(state.root()), transactionsRoot: ZERO32, receiptsRoot: ZERO32,
      logsBloom: pad("0x0", { size: 256 }), difficulty: "0x0", number: numberToHex(n), gasLimit: "0x1c9c380",
      gasUsed: "0x0", timestamp: numberToHex(1_700_000_000 + n * 12), extraData: "0x", mixHash: ZERO32,
      nonce: "0x0000000000000000", baseFeePerGas: "0x7", transactions,
    };
    block.hash = hashHeader(block);
    blocks.push(block);
    roots.push({ state: state.root(), history: history.root() });
  }
  const proofAt = async (address: Hex, slots: Hex[], n: number) => {
    state.root(roots[n]!.state);
    history.root(roots[n]!.history);
    const nodes = async (t: typeof state, k: Hex) => (await createMerkleProof(t, hexToBytes(k))).map((x) => bytesToHex(x));
    const accountProof = await nodes(state, address);
    const storageProof = [];
    for (const key of slots) storageProof.push({ key, proof: await nodes(history, key) });
    return { accountProof, storageProof };
  };
  const serve: Rpc = async (calls) => {
    const out = [];
    for (const { method, params } of calls as { method: string; params: any[] }[]) {
      if (method === "eth_getProof") out.push(await proofAt(params[0], params[1], Number(params[2])));
      else if (method === "eth_getBlockByNumber") out.push(structuredClone(blocks[Number(params[0])] ?? null));
      else if (method === "eth_getTransactionReceipt") out.push(receipts.get(params[0]));
      else throw new Error(`unsupported ${method}`);
    }
    return out;
  };
  // The two tries above are repointed per proof, so concurrent batches must queue.
  let turn: Promise<unknown> = Promise.resolve();
  const rpc: Rpc = (calls) => {
    const result = turn.then(() => serve(calls));
    turn = result.catch(() => {});
    return result;
  };
  const head = (n = steps.length) => ({
    number: n, hash: blocks[n].hash, stateRoot: blocks[n].stateRoot, timestamp: Number(blocks[n].timestamp) });
  return { rpc, head };
}

function randomSteps(length: number, seed: number, density: number): Step[] {
  const r = rng(seed);
  return Array.from({ length }, () => {
    const s: Step = {};
    if (r() < density) s.in = BigInt(1 + Math.floor(r() * 1e6));
    if (r() < density) s.via = BigInt(1 + Math.floor(r() * 1e6));
    if (r() < density) s.out = BigInt(Math.floor(r() * 1e6));
    return s;
  });
}
const expected = (steps: Step[]) => steps.flatMap((s, i) => (
  s.in || s.via || s.out !== undefined
    ? [{ block: i + 1, directIn: s.in ?? 0n, indirectIn: s.via ?? 0n, out: s.out ?? 0n }] : []));
const actual = (entries: any[]) => entries.map(({ block, directIn, indirectIn, out }) => ({ block, directIn, indirectIn, out }));

test("header hash matches the published mainnet genesis hash", () => {
  assert.equal(hashHeader({
    parentHash: ZERO32, miner: pad("0x0", { size: 20 }),
    sha3Uncles: "0x1dcc4de8dec75d7aab85b567b6ccd41ad312451b948a7413f0a142fd40d49347",
    stateRoot: "0xd7f8974fb5ac78d9ac099b9ad5018bedc2ce0a72dad1827a1709da30580f0544",
    transactionsRoot: EMPTY_ROOT, receiptsRoot: EMPTY_ROOT, logsBloom: pad("0x0", { size: 256 }),
    difficulty: "0x400000000", number: "0x0", gasLimit: "0x1388", gasUsed: "0x0", timestamp: "0x0",
    extraData: "0x11bbe8db4e347b4e8c937c1c8370e4b5ed33adb3db69cbdb7a38e1e50b1b82fa",
    mixHash: ZERO32, nonce: "0x0000000000000042",
  }), "0xd4e56740f876aef8c010b86a40d5f56745a118d0906a34e69aec8c0db1cb8fa3");
});

test("splitPoints stays strictly inside and always makes progress", () => {
  for (let gap = 2; gap < 60; gap++) for (let arity = 1; arity < 20; arity++) {
    const p = splitPoints(100, 100 + gap, arity);
    assert.ok(p.length >= 1 && p.every((n, i) => n > 100 && n < 100 + gap && (i === 0 || n > p[i - 1]!)));
  }
});

test("random histories: the statement equals the truth at every arity", async () => {
  for (let seed = 1; seed <= 24; seed++) {
    const steps = randomSteps(20 + seed * 5, seed, [0, 0.01, 0.05, 0.4][seed % 4]!);
    const { rpc, head } = await fakeChain(steps);
    const journal = await openJournal(rpc, ME, 0, head());
    for (const arity of [1, 4, 15]) {
      const r = await syncJournal(rpc, journal, head(), { arity });
      assert.deepEqual(actual(r.journal.entries), expected(steps), `seed ${seed} arity ${arity}`);
      assert.ok(r.complete && r.added.every((e) => e.explained));
    }
  }
});

test("an idle account is closed in one round", async () => {
  const { rpc, head } = await fakeChain(Array.from({ length: 150 }, () => ({})));
  const r = await syncJournal(rpc, await openJournal(rpc, ME, 0, head()), head());
  assert.deepEqual([r.added.length, r.rounds, r.complete], [0, 1, true]);
});

test("in and out that cancel exactly are still found, because the nonce moved", async () => {
  const steps: Step[] = Array.from({ length: 80 }, () => ({}));
  steps[30] = { in: 10n ** 6n };
  steps[50] = { out: 10n ** 6n - 21000n * 7n };
  const { rpc, head } = await fakeChain(steps);
  const r = await syncJournal(rpc, await openJournal(rpc, ME, 0, head()), head());
  assert.deepEqual(r.added.map((e) => e.block), [31, 51]);
});

test("incremental syncs, serialization and wrong hints do not change the result", async () => {
  const steps = randomSteps(120, 7, 0.05);
  const { rpc, head } = await fakeChain(steps);
  let journal = await openJournal(rpc, ME, 0, head(1));
  for (const n of [1, 2, 40, 41, 90, 120]) {
    const hints = async () => [n, 3, -5, 1e9, NaN];
    journal = deserialize(serialize((await syncJournal(rpc, journal, head(n), { hints, maxCheckpoints: 3 })).journal));
  }
  assert.deepEqual(actual(journal.entries), expected(steps));
});

test("a reorg withdraws the payment and resumes from the last common checkpoint", async () => {
  const quiet: Step[] = Array.from({ length: 60 }, () => ({}));
  const paid = quiet.with(57, { via: 500n });
  const a = await fakeChain(paid);
  const shared = await openJournal(a.rpc, ME, 0, a.head());
  const first = await syncJournal(a.rpc, shared, a.head());
  assert.equal(first.added.length, 1);
  // Same genesis, different blocks after it: only checkpoint 0 survives.
  const b = await fakeChain(quiet);
  const second = await syncJournal(b.rpc, first.journal, b.head());
  assert.deepEqual([second.reverted.map((e) => e.block), second.journal.entries.length], [[58], 0]);
  const c = await fakeChain(quiet, 9);
  await assert.rejects(syncJournal(c.rpc, first.journal, c.head()), /deeper than every checkpoint/);
});

test("accounts with code are never reported as complete across an unprobed gap", async () => {
  const steps: Step[] = Array.from({ length: 50 }, () => ({}));
  steps[4] = { code: keccak256("0x01") };
  steps[20] = { in: 5n };
  const { rpc, head } = await fakeChain(steps);
  const r = await syncJournal(rpc, await openJournal(rpc, ME, 10, head()), head());
  assert.deepEqual([r.added.map((e) => e.block), r.complete], [[21], false]);
});

test("a corrupted response is rejected or harmless, never a wrong statement", async () => {
  const steps = randomSteps(70, 5, 0.06);
  const { rpc, head } = await fakeChain(steps);
  const journal = await openJournal(rpc, ME, 0, head());
  const truth = expected(steps).map((e) => e.block);
  const r = rng(99);
  let rejected = 0;
  for (let i = 0; i < 150; i++) {
    let countdown = Math.floor(r() * 25);
    const faulty: Rpc = async (calls) => {
      const out = await rpc(calls);
      for (const [j, call] of calls.entries()) {
        if (countdown-- !== 0) continue;
        if (call.method === "eth_getProof") {
          const [proof] = await rpc([{ ...call, params: [call.params[0], call.params[1], "0x1"] }]);
          if (r() < 0.5 && Number(call.params[2]) !== 1) out[j] = proof;
          else {
            const nodes = out[j].accountProof;
            const k = Math.floor(r() * nodes.length);
            const at = 2 + Math.floor(r() * (nodes[k].length - 2));
            nodes[k] = nodes[k].slice(0, at) + (nodes[k][at] === "0" ? "1" : "0") + nodes[k].slice(at + 1);
          }
        } else if (call.method === "eth_getBlockByNumber") out[j].stateRoot = keccak256("0x01");
      }
      return out;
    };
    try {
      const s = await syncJournal(faulty, journal, head(), { arity: 4 });
      assert.deepEqual(s.added.map((e) => e.block), truth);
    } catch (e) {
      if (e instanceof assert.AssertionError) throw e;
      rejected++;
    }
  }
  assert.ok(rejected > 100, `only ${rejected} of 150 corruptions were rejected`);
});

test("no request exceeds the batch cap, even when every block has activity", async () => {
  const steps: Step[] = Array.from({ length: 230 }, () => ({ via: 1n }));
  const { rpc, head } = await fakeChain(steps);
  let largest = 0;
  const watched: Rpc = (calls) => {
    largest = Math.max(largest, calls.length);
    return rpc(calls);
  };
  const r = await syncJournal(watched, await openJournal(rpc, ME, 0, head()), head(), { arity: 200 });
  assert.equal(r.added.length, 230);
  assert.ok(largest <= 100, `batch of ${largest}`);
});
