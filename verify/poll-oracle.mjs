import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pollLatestBlock } from "../src/lib/block-poller.ts";

let traces = [""];
for (let length = 1; length <= 7; length++) {
  traces = traces.concat(traces.filter(t => t.length === length - 1)
    .flatMap(t => ["a", "b", "c"].map(c => t + c)));
}
const expected = execFileSync("verify/lean/.lake/build/bin/pollOracle", traces,
  { encoding: "utf8" }).slice(0, -1).split("\n");
assert.equal(expected.length, traces.length);
for (const [index, trace] of traces.entries()) {
  let pos = 0;
  const end = new Error("end of trace");
  const poll = pollLatestBlock({
    fetchBlock: async () => {
      if (pos === trace.length) throw end;
      return { hash: trace[pos++] };
    },
    sleep: async () => {},
    maxConsecutiveFailures: 0,
  });
  let actual = "";
  try {
    for await (const block of poll) actual += block.hash;
  } catch (error) {
    assert.equal(error.cause, end);
  }
  assert.equal(actual, expected[index], trace);
}
console.log(`Lean/TypeScript poll traces matched: ${traces.length}`);
