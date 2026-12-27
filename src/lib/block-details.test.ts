import { describe, expect, test } from "vitest";
import { classifyValue, columnsOf, formatObject, formatPrimitive } from "./block-format.js";

describe("choosing block field layouts", () => {
  test("a late primitive changes a list of records to the mixed-list layout", () => {
    expect(classifyValue([{ id: 1 }, { id: 2 }, "pending"])).toBe("primitive-array");
  });

  test("an array inside a list of otherwise uniform records prevents table layout", () => {
    expect(classifyValue([{ rows: [] }, []])).toBe("primitive-array");
  });

  test("a record containing list fields still qualifies for a row", () => {
    expect(classifyValue([{ events: [{ id: 1 }] }, { events: [] }])).toBe("object-array");
  });

  test("classifying a record does not evaluate its field getters", () => {
    const entry = { get details() { throw new Error("not loaded"); } };
    expect(classifyValue([entry])).toBe("object-array");
  });

  test("an empty record contributes no columns and does not suppress later rows", () => {
    expect(columnsOf([{}, { nonce: 2 }, {}])).toEqual(["nonce"]);
  });

  test("numeric field names keep JavaScript key ordering within each row without sorting earlier columns", () => {
    expect(columnsOf([{ id: 3 }, { "10": 1, "2": 2, note: "x" }])).toEqual(["id", "2", "10", "note"]);
  });

  test("column discovery ignores symbol metadata", () => {
    expect(columnsOf([{ [Symbol("local")]: true, amount: 10 }])).toEqual(["amount"]);
  });

  test("columns differing only in case remain separate", () => {
    expect(columnsOf([{ gasUsed: 1 }, { GasUsed: 2 }])).toEqual(["gasUsed", "GasUsed"]);
  });

  test("a field containing a dot is not expanded as a nested path", () => {
    expect(columnsOf([{ "tx.index": 1, tx: { index: 2 } }])).toEqual(["tx.index", "tx"]);
  });

  test("a saved column snapshot is independent of subsequent changes to a row", () => {
    const row: Record<string, number> = { index: 1 };
    const columns = columnsOf([row]);
    row.amount = 42;
    expect(columns).toEqual(["index"]);
    expect(columnsOf([row])).toEqual(["index", "amount"]);
  });
});

describe("formatting block details", () => {
  test("signed deltas preserve their exact decimal magnitude", () => {
    expect(formatPrimitive(-9007199254740993n)).toBe("-9007199254740993");
  });

  test("text fields are not trimmed or interpreted as decimal quantities", () => {
    expect(formatPrimitive("  001.20\n")).toBe("  001.20\n");
  });

  test("a root bigint gets the same JSON representation as a nested quantity", () => {
    expect(formatObject(0n)).toBe('"0"');
  });

  test("an omitted object property does not remove explicit nulls", () => {
    expect(JSON.parse(formatObject({ absent: undefined, recorded: null }))).toEqual({ recorded: null });
  });

  test("unavailable array entries do not shift later log positions", () => {
    expect(JSON.parse(formatObject([1n, undefined, 3n]))).toEqual(["1", null, "3"]);
  });

  test("a custom JSON representation can contain bigint fields", () => {
    const record = { toJSON: () => ({ value: 77n }) };
    expect(JSON.parse(formatObject(record))).toEqual({ value: "77" });
  });

  test("a failed custom serialization falls back to readable object text", () => {
    const record = { toJSON() { throw new Error("unavailable"); }, toString: () => "Pending record" };
    expect(formatObject(record)).toBe("Pending record");
  });

  test("a custom representation returning undefined uses the object's display label", () => {
    const record = { toJSON: () => undefined, toString: () => "Unreported" };
    expect(formatObject(record)).toBe("Unreported");
  });

  test("an array pointing to itself retains items on either side of the cycle", () => {
    const items: unknown[] = [0];
    items.push(items, 2);
    expect(JSON.parse(formatObject(items))).toEqual([0, "[Circular]", 2]);
  });

  test("mutually linked records cut only the back edge", () => {
    const parent: Record<string, unknown> = { height: 1n };
    parent.child = { height: 2n, parent };
    expect(JSON.parse(formatObject(parent))).toEqual({ height: "1", child: { height: "2", parent: "[Circular]" } });
  });

  test("a shared cyclic subtree is expanded independently for each branch", () => {
    const child: Record<string, unknown> = { value: 2n };
    child.next = child;
    const shown = { value: "2", next: "[Circular]" };
    expect(JSON.parse(formatObject({ left: child, right: child }))).toEqual({ left: shown, right: shown });
  });

  test("rendering a frozen nested record leaves all original quantities intact", () => {
    const amounts = Object.freeze([2n, 3n]);
    const record = Object.freeze({ amounts });
    expect(JSON.parse(formatObject(record))).toEqual({ amounts: ["2", "3"] });
    expect(record.amounts).toEqual([2n, 3n]);
  });
});
