import * as fc from "fast-check";
import { expect, test } from "vitest";
import { classifyValue, columnsOf, formatObject, formatPrimitive } from "./block-format.js";
import { validateHeliosParams } from "./helios-config.js";

const runs = { numRuns: 150, seed: 8031 };
const amounts = fc.array(fc.bigInt(), { maxLength: 30 });
const rows = fc.array(fc.dictionary(fc.string(), fc.integer()), { maxLength: 12 });

test("amounts in nested receipts preserve the same decimal values as individual cells", () => {
  fc.assert(fc.property(amounts, values => {
    const receipts = values.map(amount => ({ amount }));
    const decoded = JSON.parse(formatObject({ receipts }));
    expect(decoded.receipts).toEqual(values.map(value => ({ amount: formatPrimitive(value) })));
    expect(decoded.receipts.map((row: { amount: string }) => BigInt(row.amount))).toEqual(values);
  }), runs);
});

test("cyclic records are expanded independently across repeated sibling references", () => {
  fc.assert(fc.property(amounts, values => {
    const root: Record<string, unknown> = { values };
    root.self = root;
    const expected = { values: values.map(String), self: "[Circular]" };
    expect(JSON.parse(formatObject([root, { details: root }]))).toEqual([expected, { details: expected }]);
  }), runs);
});

test("nested back references stop only at the repeated ancestor", () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 25 }), fc.nat(), (depth, index) => {
    type Link = { index: number; next?: Link };
    const links: Link[] = Array.from({ length: depth }, (_, i) => ({ index: i }));
    links.forEach((node, i) => { node.next = links[i + 1] ?? links[index % depth]; });
    let current = JSON.parse(formatObject(links[0]));
    for (let i = 0; i < depth; i++) {
      expect(current.index).toBe(i);
      current = current.next;
    }
    expect(current).toBe("[Circular]");
  }), runs);
});

test("appending rows never changes column positions in the existing table", () => {
  fc.assert(fc.property(rows, rows, (before, after) => {
    const prefix = columnsOf(before);
    expect(columnsOf([...before, ...after]).slice(0, prefix.length)).toEqual(prefix);
  }), runs);
});

test("inserting a non-record anywhere forces a list instead of a nested table", () => {
  fc.assert(fc.property(rows, fc.nat(), fc.oneof(fc.string(), fc.constant(null), amounts), (data, i, item) => {
    expect(classifyValue(data)).toBe(data.length ? "object-array" : "empty-array");
    const at = i % (data.length + 1);
    expect(classifyValue([...data.slice(0, at), item, ...data.slice(at)])).toBe("primitive-array");
  }), runs);
});

const padding = fc.array(fc.constantFrom(" ", "\t", "\n", "\r", "\u00a0")).map(parts => parts.join(""));

test("validating normalized execution and consensus endpoints is idempotent", () => {
  fc.assert(fc.property(fc.nat(65534), padding, padding, (port, left, right) => {
    const rpcUrl = "http://localhost:" + (port + 1);
    const consensusRpc = "https://beacon.example/" + port;
    const result = validateHeliosParams({
      rpcUrl: left + rpcUrl + right, consensusRpc: right + consensusRpc + left, chainId: 1,
    });
    expect(result).toStrictEqual({ ok: true, params: { chainId: 1, rpcUrl, consensusRpc } });
    if (result.ok) expect(validateHeliosParams(result.params)).toStrictEqual(result);
  }), runs);
});

test("blank consensus inputs are equivalent to omission across whitespace combinations", () => {
  fc.assert(fc.property(padding, consensusRpc => {
    const params = { chainId: 1, rpcUrl: "http://localhost" };
    expect(validateHeliosParams({ ...params, consensusRpc })).toStrictEqual({ ok: true, params });
  }), runs);
});

test("chain selection errors compose independently with malformed endpoint errors", () => {
  fc.assert(fc.property(fc.integer().filter(id => id !== 1), fc.boolean(), fc.boolean(), (chainId, rpc, beacon) => {
    const result = validateHeliosParams({
      chainId, rpcUrl: rpc ? "https://rpc.example" : "", consensusRpc: beacon ? undefined : "offline",
    });
    expect(result).toStrictEqual({ ok: false, errors: [
      ...(rpc ? [] : ["RPC URL must be an http(s) URL"]),
      ...(beacon ? [] : ["Consensus RPC must be an http(s) URL"]),
      "Unsupported chain ID: " + chainId + ". Supported: 1",
    ] });
  }), runs);
});
