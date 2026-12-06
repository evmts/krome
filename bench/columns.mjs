import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { columnsOf } from "../src/lib/block-format.ts";

const rows = Array.from({ length: 128 }, (_, i) => ({
  hash: String(i), [`field${i % 19}`]: i, timestamp: i,
}));
function reference(input) {
  const flattened = input.flatMap(Object.keys);
  return flattened.filter((key, index) => flattened.indexOf(key) === index);
}
const expected = reference(rows);
const samples = { production: [], reference: [] };
function sample(name, fn) {
  const start = performance.now();
  const output = fn(rows);
  const micros = (performance.now() - start) * 1000;
  assert.deepEqual(output, expected);
  samples[name].push(micros);
}
for (let i = 0; i < 1001; i++) {
  const pair = [["production", columnsOf], ["reference", reference]];
  for (const [name, fn] of (i % 2 ? pair.reverse() : pair)) sample(name, fn);
}
for (const [name, values] of Object.entries(samples)) {
  const firstCall = values.shift();
  values.sort((a, b) => a - b);
  const quantile = p => values[Math.ceil(values.length * p) - 1];
  console.log(JSON.stringify({ name, unit: "us", firstCall, samples: values.length,
    median: quantile(.5), p95: quantile(.95), p99: quantile(.99), iqr: quantile(.75) - quantile(.25) }));
}
