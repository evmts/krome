import { bench, describe } from "vitest";
import { classifyValue, columnsOf, formatObject, formatPrimitive } from "./block-format.js";
import { validateHeliosParams } from "./helios-config.js";

const records = Array.from({ length: 128 }, (_, i) => ({
  index: i,
  amount: BigInt(i) * 10n ** 18n,
  details: { timestamp: 1700000000 + i, finalized: i < 100 },
  ["field" + (i % 32)]: i,
}));
const mixed = [...records, null];
const shared = records.map(record => ({ ...record, details: records[0].details }));
const cycle: Record<string, unknown> = { records };
cycle.parent = cycle;

describe("block detail display", () => {
  bench("pretty-print receipts with nested metadata and bigint amounts", () => {
    formatObject(records);
  });
  bench("pretty-print shared metadata across sibling records", () => {
    formatObject(shared);
  });
  bench("print a block with a circular parent reference", () => {
    formatObject(cycle);
  });
  bench("classify a mixed list ending in a missing record", () => {
    classifyValue(mixed);
  });
  bench("derive columns across heterogeneous rows", () => {
    columnsOf(records);
  });
  bench("format individual amounts in a table column", () => {
    for (const row of records) formatPrimitive(row.amount);
  });
});

bench("assemble form feedback for invalid endpoints and unsupported chain", () => {
  validateHeliosParams({ rpcUrl: "", consensusRpc: "not a URL", chainId: 10 });
});
