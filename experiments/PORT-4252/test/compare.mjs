// Original, improved and Lean-driven pollers on identical scripted input, under a virtual clock.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { pollLatestBlock } from "../../../src/lib/block-poller.ts";
import { startImprovedPoll } from "../src/improved-poll.ts";
import { startLivePoll } from "../src/live-poll.ts";

const table = JSON.parse(readFileSync(new URL("../src/live-table.json", import.meta.url), "utf8"));
const flush = async () => { for (let i = 0; i < 3; i++) await new Promise(setImmediate); };

function virtualClock() {
  let now = 0, id = 0;
  const timers = new Map();
  return {
    now: () => now,
    timer(ms, fn) { const key = id++; timers.set(key, { at: now + ms, key, fn }); return () => timers.delete(key); },
    async runTo(end) {
      await flush();
      for (;;) {
        const due = [...timers.values()].filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.key - b.key)[0];
        if (!due) break;
        now = due.at; timers.delete(due.key); due.fn(); await flush();
      }
      now = end; await flush();
    },
  };
}

/** The page's own loop. It has no liveness, so a shown block reads as current until polling stops. */
function startOriginal({ fetchBlock, onView, clock }) {
  const view = { block: null, live: false, phase: "running" };
  const show = (change) => { Object.assign(view, change); onView({ ...view }); };
  const poll = pollLatestBlock({ fetchBlock, sleep: (ms) => new Promise((r) => clock.timer(ms, r)), onError() {} });
  (async () => {
    try { for await (const block of poll) show({ block, live: true }); } catch { show({ live: false, phase: "failed" }); }
  })();
  return () => poll.return(); // The page awaits this before it starts a new session.
}

export const pollers = {
  original: startOriginal,
  improved: startImprovedPoll,
  lean: (options) => startLivePoll(table, options),
};

const HANG = () => new Promise(() => {});
const FAIL = () => Promise.reject(new Error("down"));
const block = (hash) => ({ hash });

/** `source(n, clock)` answers request n. Returns the view log and request times. */
async function session(start, source, until, stopAt) {
  const clock = virtualClock(), log = [], asked = [];
  let settledAt = null;
  const stop = start({
    clock,
    fetchBlock: () => { asked.push(clock.now()); return source(asked.length - 1, clock); },
    onView: (v) => log.push({ at: clock.now(), hash: v.block?.hash ?? null, live: v.live, phase: v.phase }),
  });
  if (stopAt !== undefined) {
    await clock.runTo(stopAt);
    Promise.resolve(stop()).then(() => { settledAt = clock.now(); });
  }
  await clock.runTo(until);
  return { log, asked, settledAt, stopAt };
}
const heads = (log) => log.map((v) => v.hash).filter((h, i, all) => h && h !== all[i - 1]).join("");
const notLiveAt = (log) => log.find((v) => v.hash && !v.live)?.at ?? null;
const since = (at, from) => (at === null ? "never" : `${at - from} ms`);

const scenarios = {
  // Correctness first: all three must agree here.
  healthy: async (s) => {
    const { log } = await session(s, async (n) => block("aabbbca"[n] ?? "a"), 10_000);
    return `${heads(log)}, ${log.length} updates`;
  },
  duplicateAfterError: async (s) =>
    heads((await session(s, (n) => (n === 1 ? FAIL() : Promise.resolve(block("a"))), 5_000)).log),
  // First bad request goes out at t=1000.
  outageNoticed: async (s) => since(notLiveAt((await session(s, (n) => (n ? FAIL() : Promise.resolve(block("a"))), 60_000)).log), 1000),
  stallNoticed: async (s) => since(notLiveAt((await session(s, (n) => (n ? HANG() : Promise.resolve(block("a"))), 600_000)).log), 1000),
  recoversFromOneStall: async (s) =>
    heads((await session(s, (n) => (n === 1 ? HANG() : Promise.resolve(block(n ? "b" : "a"))), 600_000)).log),
  restartDuringStall: async (s) => {
    const r = await session(s, (n) => (n ? HANG() : Promise.resolve(block("a"))), 600_000, 1500);
    return since(r.settledAt, r.stopAt);
  },
  // Healthy node with a new head every 12 s, as on mainnet.
  restartWhileHealthy: async (s) => {
    const r = await session(s, async (n, clock) => block("abcdefgh"[Math.floor(clock.now() / 12_000)] ?? "z"), 60_000, 1500);
    return since(r.settledAt, r.stopAt);
  },
  // Request 1 misses its deadline and answers "OLD" while request 2 is still in flight.
  // The original never abandons a request, so for it this is only a slow reply.
  lateReply: async (s) => {
    const after = (clock, ms, hash) => new Promise((r) => clock.timer(ms, () => r(block(hash))));
    return heads((await session(s, (n, clock) =>
      n === 1 ? after(clock, 9_000, "OLD ") : n === 2 ? after(clock, 4_000, "b") : Promise.resolve(block(n ? "b" : "a")),
    60_000)).log);
  },
  lateReplyAfterStop: async (s) => heads((await session(s, (n, clock) =>
    n === 1 ? new Promise((r) => clock.timer(20_000, () => r(block("OLD ")))) : Promise.resolve(block("a")), 60_000, 1500)).log),
};

export async function measure(start) {
  const out = {};
  for (const [name, run] of Object.entries(scenarios)) out[name] = await run(start);
  return out;
}

const required = {
  healthy: "abca, 4 updates", duplicateAfterError: "a", outageNoticed: "0 ms", stallNoticed: "5000 ms",
  recoversFromOneStall: "ab", restartDuringStall: "0 ms", restartWhileHealthy: "0 ms",
  lateReply: "ab", lateReplyAfterStop: "a",
};
const misses = (result) => Object.keys(required).filter((k) => result[k] !== required[k]);

const results = {};
for (const [name, start] of Object.entries(pollers)) results[name] = await measure(start);
console.table(Object.fromEntries(Object.keys(scenarios).map((k) =>
  [k, Object.fromEntries(Object.keys(results).map((p) => [p, results[p][k]]))])));
assert.deepEqual(misses(results.improved), []);
assert.deepEqual(misses(results.lean), []);
console.log("original misses:", misses(results.original).filter((k) => k !== "lateReply").join(", "));

// Negative controls: break the driver, which the proofs do not cover, and expect a scenario to fail.
const code = readFileSync(new URL("../src/live-poll.ts", import.meta.url), "utf8")
  .replace('import { realClock, type LiveOptions, type View } from "./types.ts";', "const realClock = null;");
for (const [name, from, to, harmless] of [
  ["ticket check removed", "ticket !== undefined && ticket !== s.ticket", "false"],
  ["deadline not armed", "disarm = clock.timer(deadlineMs, () => dispatch(ERROR, ticket));", ""],
  ["hash comparison removed", "hash === s.shown ? SAME : CHANGED", "CHANGED"],
  // Old timers carry an old ticket or hit a phase that ignores them, so this must stay invisible.
  ["old timers not cleared", "      disarm();\n", "", true],
]) {
  assert.ok(code.includes(from), name);
  const js = stripTypeScriptTypes(code.replace(from, to));
  const mutant = await import("data:text/javascript," + encodeURIComponent(js));
  const failed = misses(await measure((o) => mutant.startLivePoll(table, o)));
  assert.equal(failed.length === 0, harmless === true, name);
  console.log(`control: ${name}: ${failed.length ? "caught by " + failed.join(", ") : "no visible effect, as expected"}`);
}
