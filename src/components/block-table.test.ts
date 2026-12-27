import { svelte } from "@sveltejs/vite-plugin-svelte";
import type { Component } from "svelte";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

// The unit runner intentionally skips SvelteKit. Compile just the table with
// the installed Svelte plugin, without opening a port or importing the app.
let render: typeof import("svelte/server").render;
let compiler: ViteDevServer;
let Table: Component<{ block: Record<string, unknown> }>;
beforeAll(async () => {
  compiler = await createServer({
    configFile: false,
    plugins: [
      svelte({ configFile: false }),
      {
        name: "block-table-renderer",
        resolveId: id => id === "virtual:table" ? "\0virtual:table" : null,
        load: id => id === "\0virtual:table"
          ? 'export { render } from "svelte/server"; export { default } from "/src/components/BlockTable.svelte";'
          : null,
      },
    ],
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  // Keep the renderer and component in the same Svelte SSR context.
  const entry = await compiler.ssrLoadModule("virtual:table");
  Table = entry.default;
  render = entry.render;
}, 20_000);
afterAll(async () => { await compiler?.close(); });

function html(block: Record<string, unknown>) {
  return render(Table, { props: { block } }).body.replace(/<!--[\s\S]*?-->/g, "");
}

function contents(markup: string, tag: string) {
  return Array.from(markup.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g")), match =>
    match[1].replace(/<[^>]*>/g, "").trim());
}

function nested(rows: object[]) {
  const markup = html({ withdrawals: rows });
  const start = markup.indexOf("<table", markup.indexOf("<table") + 1);
  expect(start).toBeGreaterThan(0);
  return markup.slice(start, markup.indexOf("</table>", start));
}

describe("block table fields", () => {
  test("an empty head exposes an accessible table without data rows", () => {
    const result = html({});
    expect(result).toContain('aria-label="Latest block"');
    expect(contents(result, "th")).toEqual(["Field", "Value"]);
    expect(contents(result, "td")).toEqual([]);
  });

  test("block fields are scoped row headings in input order", () => {
    const result = html({ number: "0x12", parentHash: "prior", timestamp: "0x03" });
    expect(contents(result, "th").slice(2)).toEqual(["number", "parentHash", "timestamp"]);
    expect(result.match(/scope="row"/g)).toHaveLength(3);
  });

  test("a numeric-looking value keeps its leading zeroes", () => {
    expect(contents(html({ number: "0x00000001" }), "td")).toEqual(["0x00000001"]);
  });

  test("false and zero are not lost to empty-state rendering", () => {
    expect(contents(html({ finalized: false, size: 0 }), "td")).toEqual(["false", "0"]);
  });

  test("a null field is distinguishable from an undefined field", () => {
    expect(contents(html({ baseFee: null, extra: undefined }), "td")).toEqual(["null", ""]);
  });

  test("an exact large quantity is displayed without a bigint suffix", () => {
    expect(contents(html({ difficulty: 9007199254740993n }), "td")).toEqual(["9007199254740993"]);
  });

  test("empty transaction lists have a visible marker instead of a blank cell", () => {
    const result = html({ transactions: [] });
    expect(contents(result, "em")).toEqual(["Empty Array"]);
    expect(result).not.toContain("<ul");
  });

  test("repeated transaction references keep their original positions", () => {
    expect(contents(html({ transactions: ["first", "second", "first"] }), "li")).toEqual(["first", "second", "first"]);
  });

  test("a mixed transaction list preserves records as formatted list entries", () => {
    const entries = contents(html({ transactions: ["pending", { nonce: 4n }] }), "li");
    expect(entries[0]).toBe("pending");
    expect(JSON.parse(entries[1])).toEqual({ nonce: "4" });
  });

  test("a nested array is printed as a single list item for each batch", () => {
    const entries = contents(html({ batches: [[1, 2], []] }), "li");
    expect(entries.map(entry => JSON.parse(entry))).toEqual([[1, 2], []]);
  });

  test("a null entry does not disappear from a list of pending results", () => {
    expect(contents(html({ receipts: [null, false, 0] }), "li")).toEqual(["null", "false", "0"]);
  });

  test("object details are rendered as indented preformatted text", () => {
    const details = { status: "ok", nested: { cost: 3 } };
    expect(contents(html({ details }), "pre")).toEqual([JSON.stringify(details, null, 2)]);
  });

  test("self-references in a displayed detail are marked without losing siblings", () => {
    const detail: Record<string, unknown> = { height: 1 };
    detail.link = detail;
    expect(JSON.parse(contents(html({ detail }), "pre")[0])).toEqual({ height: 1, link: "[Circular]" });
  });

  test("an empty detail object stays distinct from an empty collection", () => {
    const result = html({ detail: {}, items: [] });
    expect(contents(result, "pre")).toEqual(["{}"]);
    expect(contents(result, "em")).toEqual(["Empty Array"]);
  });
});

describe("nested record tables", () => {
  test("the inner table is labelled with the containing field", () => {
    expect(nested([{ index: "0x1" }])).toContain('aria-label="withdrawals"');
  });

  test("the union of nonuniform row keys is ordered by first appearance", () => {
    const result = nested([{ amount: 7, index: 0 }, { index: 1, address: "destination" }]);
    expect(contents(result, "th")).toEqual(["amount", "index", "address"]);
  });

  test("missing fields leave explicit blank cells on both sides", () => {
    expect(contents(nested([{ first: 1 }, { second: 2 }]), "td")).toEqual(["1", "", "", "2"]);
  });

  test("rows with a different insertion order still align with the column header", () => {
    expect(contents(nested([{ a: 1, b: 2 }, { b: 3, a: 4 }]), "td")).toEqual(["1", "2", "4", "3"]);
  });

  test("empty rows acquire blank cells for columns from later records", () => {
    expect(contents(nested([{}, { id: 1, value: 2 }]), "td")).toEqual(["", "", "1", "2"]);
  });

  test("explicit nulls are distinguishable from absent values within a column", () => {
    expect(contents(nested([{ amount: null }, {}, { amount: 0n }]), "td")).toEqual(["null", "", "0"]);
  });

  test("a record nested inside a withdrawal is formatted in one cell", () => {
    const cells = contents(nested([{ metadata: { amount: 42n } }]), "td");
    expect(cells.map(text => JSON.parse(text))).toEqual([{ amount: "42" }]);
  });

  test("a nested list stays in its parent record's cell", () => {
    const cells = contents(nested([{ tags: ["a", "b"], notes: [] }]), "td");
    expect(cells.map(text => JSON.parse(text))).toEqual([["a", "b"], []]);
  });

  test("two lists of records expose independent column sets", () => {
    const result = html({ withdrawals: [{ amount: 1 }], transactions: [{ nonce: 2 }] });
    expect(contents(result, "th")).toEqual(["Field", "Value", "withdrawals", "amount", "transactions", "nonce"]);
  });

  test("a fresh render does not inherit a previous block's transaction columns", () => {
    nested([{ obsolete: 1 }]);
    expect(contents(nested([{ amount: 7 }]), "th")).toEqual(["amount"]);
  });
});
