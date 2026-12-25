// Adds /improved and /lean routes to a COPY of the app, derived from its real page.
// usage: node make-pages.mjs PATH_TO_COPY
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
const original = readFileSync(join(root, "src/routes/+page.svelte"), "utf8");

function variant(imports, start) {
  let page = original.replaceAll('"../', '"../../');
  const swap = (from, to) => {
    assert.equal(page.split(from).length, 2, `expected exactly one: ${from}`);
    page = page.replace(from, () => to);
  };
  swap("  import { onDestroy }", `${imports}\n  import { onDestroy }`);
  swap("  let blockIterator: AsyncGenerator<Block, void, unknown> | null = null;", "  let stop: (() => void) | null = null;");
  swap(`    if (blockIterator) {
      await blockIterator.return();
      blockIterator = null;
    }`, `    stop?.();
    stop = null;`);
  const from = page.indexOf("    const iterator = rustBridge.getLatestBlock();");
  const to = page.indexOf("  onDestroy(");
  assert.ok(from > 0 && to > from);
  page = page.slice(0, from) + `    stop = ${start}({
      fetchBlock: () => rustBridge.getBlock(),
      onView(view) {
        appState.latestBlock = view.block;
        appState.statusMsg = view.live
          ? "Live."
          : view.phase === "running"
            ? "Not live. Retrying. The block below may be out of date."
            : "Not live. Polling stopped. The block below may be out of date.";
      },
    });
  }

` + page.slice(to);
  swap("blockIterator?.return();", "stop?.();");
  return page;
}

const from = "../../../experiments/PORT-4252/src";
const pages = {
  improved: variant(`  import { startImprovedPoll } from "${from}/improved-poll";`, "startImprovedPoll<Block>"),
  lean: variant(
    `  import table from "${from}/live-table.json";\n  import { startLivePoll } from "${from}/live-poll";`,
    "startLivePoll<Block>").replace("startLivePoll<Block>({", "startLivePoll<Block>(table, {"),
};
for (const [name, page] of Object.entries(pages)) {
  mkdirSync(join(root, "src/routes", name), { recursive: true });
  writeFileSync(join(root, "src/routes", name, "+page.svelte"), page);
}
