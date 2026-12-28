import { expect, test, type Page } from "@playwright/test";
import { invokes, mockTauri } from "./tauri-mock";

test.beforeEach(async ({ page }) => {
  await page.route("**/*", route => new URL(route.request().url()).origin === "http://localhost:4173"
    ? route.continue() : route.abort());
  await page.routeWebSocket("**/*", socket => socket.close());
});

const submit = (page: Page) => page.locator("form button").click();
const table = (page: Page) => page.getByTestId("block-table");
const status = (page: Page) => page.getByTestId("status");

test("editing the initial form leaves the table empty until submission", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByLabel("RPC URL:").fill("http://localhost:8545");
  await expect(table(page).getByRole("row")).toHaveCount(1);
  await expect(status(page)).toBeEmpty();
  expect(await invokes(page)).toEqual([]);
});

test("keyboard submission trims the execution URL and requests native consensus defaults", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByLabel("RPC URL:").fill("  http://localhost:8545/eth  ");
  await page.getByLabel("Consensus RPC:").fill("  ");
  await page.getByLabel("Consensus RPC:").press("Enter");
  await expect(table(page).getByText("0xaaa")).toBeVisible();
  expect((await invokes(page))[0]).toEqual({
    cmd: "start_helios", args: { chainId: 1, rpcUrl: "http://localhost:8545/eth" },
  });
});

test("one submission reports all invalid fields without starting a session", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByLabel("RPC URL:").fill("");
  await page.getByLabel("Consensus RPC:").fill("offline");
  await page.getByLabel("Chain ID:").fill("10");
  await submit(page);
  await expect(status(page)).toHaveText(
    "RPC URL must be an http(s) URL. Consensus RPC must be an http(s) URL. Unsupported chain ID: 10. Supported: 1",
  );
  expect(await invokes(page)).toEqual([]);
});

test("correcting consensus feedback starts with the edited value and clears the error", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  const field = page.getByLabel("Consensus RPC:");
  await field.fill("beacon");
  await submit(page);
  await expect(status(page)).toHaveText("Consensus RPC must be an http(s) URL");
  await field.fill(" https://beacon.example ");
  await submit(page);
  await expect(status(page)).toHaveText("Helios started successfully.");
  expect((await invokes(page)).filter(c => c.cmd === "start_helios").map(c => c.args.consensusRpc))
    .toEqual(["https://beacon.example"]);
});

test("retry after an initial sync error only polls the successful session", async ({ page }) => {
  await mockTauri(page, { startErrors: ["offline", null] });
  await page.goto("/");
  await submit(page);
  await expect(status(page)).toContainText("offline");
  await submit(page);
  await expect(table(page).getByText("0xaaa")).toBeVisible();
  expect((await invokes(page)).slice(0, 3).map(c => c.cmd))
    .toEqual(["start_helios", "start_helios", "get_latest_block"]);
  await expect(status(page)).toHaveText("Helios started successfully.");
});

// A controlled native boundary lets the test advance a head or finish a
// pending sync only once the previous UI state has actually been observed.
type Host = Window & {
  finishSync: () => void;
  nextRead?: Promise<void>;
  releaseRead?: () => void;
  polls: number;
  head: Record<string, unknown>;
};

async function openSession(page: Page, fields: Record<string, unknown>, pending = false) {
  await page.addInitScript(({ fields, pending }) => {
    const host = window as unknown as Host;
    host.head = { hash: "first", number: "0x1", parentHash: "old", timestamp: "0x2", ...fields };
    host.polls = 0;
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        transformCallback: () => 0,
        invoke: async (cmd: string) => {
          if (cmd === "start_helios") {
            if (pending) await new Promise<void>(resolve => { host.finishSync = resolve; });
            return null;
          }
          if (cmd !== "get_latest_block") throw new Error(cmd);
          host.polls++;
          await host.nextRead;
          return { ...host.head };
        },
      },
    });
  }, { fields, pending });
  await page.goto("/");
  await submit(page);
  if (!pending) await expect(table(page).getByText("first", { exact: true })).toBeVisible();
}

test("a successful restart clears the previous block while the new head is pending", async ({ page }) => {
  await openSession(page, {});
  await page.getByLabel("RPC URL:").fill("https://other.example/eth");
  await page.evaluate(() => {
    const host = window as unknown as Host;
    host.nextRead = new Promise(resolve => { host.releaseRead = resolve; });
    host.head.hash = "second";
  });
  await submit(page);
  await expect(table(page).getByRole("row")).toHaveCount(1);
  await expect(status(page)).toHaveText("Helios started successfully.");
  await page.evaluate(() => (window as unknown as Host).releaseRead!());
  await expect(table(page).getByText("second")).toBeVisible();
});

test("pending sync disables submission and delays the first read until ready", async ({ page }) => {
  await openSession(page, {}, true);
  await expect(page.locator("form")).toHaveAttribute("aria-busy", "true");
  await expect(page.getByRole("button", { name: "Starting Helios..." })).toBeDisabled();
  const feedback = page.getByText("Loading Helios, please wait...");
  await expect(feedback).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as Host).polls)).toBe(0);
  await page.evaluate(() => (window as unknown as Host).finishSync());
  await expect(table(page).getByText("first")).toBeVisible();
  await expect(page.locator("form")).toHaveAttribute("aria-busy", "false");
  await expect(feedback).toBeHidden();
  await expect(page.locator("form button")).toBeEnabled();
});

test("edits made during sync survive the arrival of the first head", async ({ page }) => {
  await openSession(page, {}, true);
  await expect(page.locator("form button")).toBeDisabled();
  await page.getByLabel("RPC URL:").fill("http://localhost:8545");
  await page.evaluate(() => (window as unknown as Host).finishSync());
  await expect(table(page).getByText("first")).toBeVisible();
  await expect(page.getByLabel("RPC URL:")).toHaveValue("http://localhost:8545");
});

test("heterogeneous withdrawals align values under the union of headings", async ({ page }) => {
  await openSession(page, { withdrawals: [{ index: "0", amount: "25" }, { index: "1", recipient: "client" }] });
  const nested = page.getByRole("table", { name: "withdrawals" });
  await expect(nested.getByRole("columnheader")).toHaveText(["index", "amount", "recipient"]);
  await expect(nested.getByRole("cell")).toHaveText(["0", "25", "", "1", "", "client"]);
});

test("nested metadata retains arrays and explicit nulls in the rendered document", async ({ page }) => {
  const details = { attributes: { entries: [false, null, 0] }, active: true };
  await openSession(page, { details });
  expect(JSON.parse(await table(page).locator("pre").innerText())).toEqual(details);
});

test("a new head can switch transactions from a list to a detail table", async ({ page }) => {
  await openSession(page, { transactions: ["tx1", "tx2"] });
  await expect(table(page).getByRole("listitem")).toHaveText(["tx1", "tx2"]);
  await page.evaluate(() => {
    const host = window as unknown as Host;
    host.head = { ...host.head, hash: "second", transactions: [{ id: "tx3", value: "42" }] };
  });
  await expect(page.getByRole("table", { name: "transactions" }).getByRole("cell")).toHaveText(["tx3", "42"]);
  await expect(table(page).getByRole("list")).toHaveCount(0);
});

test("a replacement at the same height removes old fields and empty-state labels", async ({ page }) => {
  await openSession(page, { withdrawals: [], size: "short" });
  await expect(table(page).getByText("Empty Array")).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as Host).head = { hash: "replacement", number: "0x1", timestamp: "0x3", parentHash: "old" };
  });
  await expect(table(page).getByText("replacement")).toBeVisible();
  await expect(table(page).getByRole("rowheader")).toHaveText(["hash", "number", "timestamp", "parentHash"]);
  await expect(table(page).getByText("Empty Array")).toHaveCount(0);
});

test("repeated identical heads leave the first displayed snapshot in place", async ({ page }) => {
  await openSession(page, { size: "original" });
  const polls = await page.evaluate(() => {
    const host = window as unknown as Host;
    host.head.size = "changed";
    return host.polls;
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as Host).polls)).toBeGreaterThan(polls);
  await expect(table(page).getByText("original")).toBeVisible();
  await expect(table(page).getByText("changed")).toHaveCount(0);
});

test("wide metadata scrolls inside its cell on small screens", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await openSession(page, { withdrawals: [{ index: 1, amount: 10, validator: "abc", recipient: "xyz" }] });
  const nested = page.getByRole("table", { name: "withdrawals" });
  expect(await nested.evaluate(node => {
    const wrapper = node.parentElement!;
    return wrapper.scrollWidth > wrapper.clientWidth && getComputedStyle(wrapper).overflowX === "auto";
  })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
