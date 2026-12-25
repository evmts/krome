// Exhaustive checks of real TypeScript against the compiled Lean model.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import * as live from "../src/live-poll.ts";
import { pollLatestBlock } from "../../../src/lib/block-poller.ts";

const model = new URL("../lean/.lake/build/bin/liveModel", import.meta.url).pathname;
const lean = (mode, limit, input = "") =>
  execFileSync(model, [mode, String(limit)], { input, encoding: "utf8", maxBuffer: 1 << 28 }).trimEnd();
const words = (letters, max) => {
  const all = [""];
  for (let i = 0; i < all.length; i++) if (all[i].length < max) for (const c of letters) all.push(all[i] + c);
  return all;
};

// 1. The checked-in table is exactly what the proved function exports.
const shipped = readFileSync(new URL("../src/live-table.json", import.meta.url), "utf8").trimEnd();
assert.equal(shipped, lean("table", 10));
console.log("table: checked-in file matches Lean export");

// 2. The TypeScript reducer agrees with the Lean model on every short event trace.
const apply = {
  x: (t, s) => live.reduce(t, s, live.ERROR, s.ticket),
  d: (t, s) => live.reduce(t, s, live.ERROR, s.ticket),
  w: (t, s) => live.reduce(t, s, live.WAKE, s.ticket),
  c: (t, s) => live.reduce(t, s, live.CANCEL),
  A: (t, s) => live.reduce(t, s, live.CHANGED, s.ticket + 1, "z"),
  D: (t, s) => live.reduce(t, s, live.ERROR, s.ticket + 1),
  W: (t, s) => live.reduce(t, s, live.WAKE, s.ticket + 1),
  a: (t, s) => live.reduce(t, s, live.CHANGED, s.ticket, "a"),
  b: (t, s) => live.reduce(t, s, live.CHANGED, s.ticket, "b"),
};
const visited = new Set();
function trace(table, line, record) {
  let s = live.initial(), shown = "";
  for (const c of line) {
    if (record) {
      const cls = "AWD".includes(c) ? 5 : "ab".includes(c) ? (s.shown === c ? 0 : 1) : { x: 2, d: 2, w: 3, c: 4 }[c];
      visited.add(live.cellIndex(table, s, cls));
    }
    const { next, emit } = apply[c](table, s);
    s = next;
    if (emit) shown += next.shown;
  }
  return `${shown},${s.phase},${s.failures},${s.live === 1},${s.ticket}`;
}
const lines = words("abxdwcADW", 5);
for (const limit of [0, 1, 2]) {
  const table = JSON.parse(lean("table", limit));
  const expected = lean("trace", limit, lines.join("\n")).split("\n");
  assert.equal(expected.length, lines.length);
  lines.forEach((line, i) => assert.equal(trace(table, line, limit === 1), expected[i], line));
}
console.log(`reducer: ${lines.length} traces x 3 limits match Lean`);

// Negative control: corrupt each reachable cell; the traces must notice every one.
{
  const table = JSON.parse(lean("table", 1));
  const expected = lean("trace", 1, lines.join("\n")).split("\n");
  let caught = 0, total = 0;
  for (const cell of visited) for (const field of [0, 2, 3]) {
    const saved = table.cells[cell];
    table.cells[cell] = saved.with(field, field === 0 ? (saved[0] + 1) % 4 : 1 - saved[field]);
    total++;
    if (lines.some((line, i) => {
      try { return trace(table, line) !== expected[i]; } catch { return true; }
    })) caught++;
    table.cells[cell] = saved;
  }
  assert.equal(caught, total);
  console.log(`control: ${caught}/${total} single-field table corruptions caught (${visited.size} reachable cells)`);
}

// 3. The production generator, including failures, which the current oracle never exercises.
export async function checkProduction(poll) {
  let mismatches = 0, count = 0;
  for (const limit of [0, 1, 2]) {
    const cases = words("abx", 7).filter(Boolean);
    const expected = lean("trace", limit, cases.map((c) => [...c].join("w")).join("\n")).split("\n");
    for (const [i, line] of cases.entries()) {
      const end = new Error("end");
      let pos = 0, shown = "", failed = false, failures = 0;
      const gen = poll({
        fetchBlock: async () => {
          const c = line[pos++];
          if (c === "x") { failures++; throw new Error("x"); }
          failures = 0;
          return { hash: c };
        },
        sleep: async () => { if (pos === line.length) throw end; },
        maxConsecutiveFailures: limit,
        onError: () => {},
      });
      try { for await (const b of gen) shown += b.hash; } catch (e) { failed = e !== end; }
      const [heads, phase, fails] = expected[i].split(",");
      count++;
      if (heads !== shown || (phase === "3") !== failed || Number(fails) !== failures) mismatches++;
    }
  }
  return { mismatches, count };
}
const production = await checkProduction(pollLatestBlock);
assert.equal(production.mismatches, 0);
console.log(`production generator: ${production.count} traces with failures match Lean`);

// Negative control: a counter that never resets passes the current oracle and must fail here.
const source = readFileSync(new URL("../../../src/lib/block-poller.ts", import.meta.url), "utf8");
const broken = source.replace("      failures = 0;\n", "");
assert.notEqual(broken, source);
const { stripTypeScriptTypes } = await import("node:module");
const mutant = await import("data:text/javascript," + encodeURIComponent(stripTypeScriptTypes(broken)));
const caught = await checkProduction(mutant.pollLatestBlock);
assert.ok(caught.mismatches > 0);
console.log(`control: generator without failure reset caught on ${caught.mismatches} traces`);
