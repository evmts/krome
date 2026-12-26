import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { classifyValue, columnsOf, formatObject, formatPrimitive } from "./block-format.js";

describe("classifyValue", () => {
  test.each([
    [[], "empty-array"],
    [[{ index: "0x1" }], "object-array"],
    [[{ a: 1 }, null], "primitive-array"],
    [[[1, 2]], "primitive-array"],
    [["0xabc"], "primitive-array"],
    [[null], "primitive-array"],
    [{ a: 1 }, "object"],
    [null, "primitive"],
    ["0x1", "primitive"],
    [12n, "primitive"],
  ] as const)("%s -> %s", (value, kind) => {
    expect(classifyValue(value)).toBe(kind);
  });

  test("is total over arbitrary JSON (fuzz)", async () => {
    const kinds = new Set(["empty-array", "object-array", "primitive-array", "object", "primitive"]);
    await fc.assert(fc.property(fc.jsonValue(), (v) => kinds.has(classifyValue(v))), { numRuns: 2000 });
  });
});

describe("columnsOf", () => {
  test("unions keys in first-seen order", () => {
    expect(columnsOf([{ a: 1, b: 2 }, { b: 3, c: 4 }])).toEqual(["a", "b", "c"]);
  });

  test("covers every key of every row with no duplicates (property)", async () => {
    await fc.assert(
      fc.property(fc.array(fc.dictionary(fc.string(), fc.integer())), (rows) => {
        const cols = columnsOf(rows);
        return new Set(cols).size === cols.length && rows.every((r) => Object.keys(r).every((k) => cols.includes(k)));
      }),
    );
  });
});

describe("formatPrimitive", () => {
  test.each([
    [null, "null"],
    [undefined, ""],
    [10n, "10"],
    [true, "true"],
    ["0x1", "0x1"],
  ])("%s -> %j", (value, text) => {
    expect(formatPrimitive(value)).toBe(text);
  });
});

describe("formatObject", () => {
  test("serializes objects containing bigint values without throwing", () => {
    expect(JSON.parse(formatObject({ gasUsed: 21_000n, nested: { value: 0n } }))).toEqual({
      gasUsed: "21000",
      nested: { value: "0" },
    });
  });

  test("preserves shared bigint objects across siblings and repeated array entries", () => {
    const child = { amount: 10n };
    const formatted = { amount: "10" };
    expect(JSON.parse(formatObject({ first: child, second: child, rows: [child, child] }))).toEqual({
      first: formatted, second: formatted, rows: [formatted, formatted],
    });
  });

  test("marks only the back edge of each indirect cycle", () => {
    const root: Record<string, unknown> = {};
    const child = { parent: root };
    root.items = [child, child];
    expect(JSON.parse(formatObject(root))).toEqual({
      items: [{ parent: "[Circular]" }, { parent: "[Circular]" }],
    });
  });

  test("handles circular references without throwing", () => {
    const self: Record<string, unknown> = { name: "loop" };
    self.self = self;
    expect(JSON.parse(formatObject(self))).toEqual({ name: "loop", self: "[Circular]" });
  });

  test("round-trips arbitrary JSON values without throwing (property)", async () => {
    await fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        const text = formatObject(v);
        return typeof text === "string" && JSON.stringify(JSON.parse(text)) === JSON.stringify(v);
      }),
      { numRuns: 1000 },
    );
  });
});
