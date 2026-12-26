import { expect, test } from "@playwright/test";
import { advanceHead, invokes, mockTauri } from "./tauri-mock";

test("renders the Helios form with defaults", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Helios with Svelte Runes" })).toBeVisible();
  await expect(page.getByLabel("RPC URL:")).toHaveValue("https://rpc.ankr.com/eth");
  await expect(page.getByLabel("Chain ID:")).toHaveValue("1");
  await expect(page.getByRole("button", { name: "Start Helios and Get Latest Block" })).toBeEnabled();
});

test("starts Helios and renders new blocks as the head changes", async ({ page }) => {
  await mockTauri(page, { hashes: ["0xaaa", "0xbbb"] });
  await page.goto("/");
  await page.getByRole("button", { name: "Start Helios and Get Latest Block" }).click();

  await expect(page.getByTestId("status")).toHaveText("Helios started successfully.");
  const table = page.getByTestId("block-table");
  // Even after multiple polls, the first head must still be observable.
  await expect.poll(async () => (await invokes(page)).filter(c => c.cmd === "get_latest_block").length)
    .toBeGreaterThanOrEqual(3);
  await expect(table.getByRole("row", { name: /hash 0xaaa/ })).toBeVisible();
  await expect(table.getByText("0xt2")).toBeVisible();
  await advanceHead(page);
  await expect(table.getByRole("row", { name: /hash 0xbbb/ })).toBeVisible({ timeout: 5_000 });

  const start = (await invokes(page)).find((c) => c.cmd === "start_helios");
  expect(start?.args).toEqual({
    rpcUrl: "https://rpc.ankr.com/eth",
    consensusRpc: "https://www.lightclientdata.org",
    chainId: 1,
  });
});

test("a duplicate submit replaces an unchanged session only once", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Start Helios and Get Latest Block" }).click();
  await expect(page.getByRole("row", { name: /hash 0xaaa/ })).toBeVisible();
  await page.locator("form").evaluate((form) => {
    if (!(form instanceof HTMLFormElement)) throw new Error("Expected the Helios form");
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect.poll(async () => (await invokes(page)).filter(c => c.cmd === "start_helios").length)
    .toBe(2);
  await expect(page.getByRole("button", { name: "Start Helios and Get Latest Block" })).toBeEnabled();
  const calls = await invokes(page);
  expect(calls.filter(c => c.cmd === "start_helios")).toHaveLength(2);
  expect(calls.slice(calls.findLastIndex(c => c.cmd === "start_helios") + 1)
    .some(c => c.cmd === "get_latest_block")).toBe(true);
});

test("rejects unsupported chain IDs without calling Rust", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByLabel("Chain ID:").fill("10");
  await page.getByRole("button", { name: "Start Helios and Get Latest Block" }).click();

  await expect(page.getByTestId("status")).toHaveText("Unsupported chain ID: 10. Supported: 1");
  expect((await invokes(page)).some((c) => c.cmd === "start_helios")).toBe(false);
});

test("shows the Rust error when Helios fails to start", async ({ page }) => {
  await mockTauri(page, { startError: "Failed to start client: timeout" });
  await page.goto("/");
  await page.getByRole("button", { name: "Start Helios and Get Latest Block" }).click();

  await expect(page.getByTestId("status")).toHaveText("Error starting Helios: Failed to start client: timeout");
  await expect(page.getByRole("button", { name: "Start Helios and Get Latest Block" })).toBeEnabled();
});

test("long hashes and status feedback fit a phone viewport", async ({ page }) => {
  const hash = "0x" + "ab".repeat(32);
  await page.setViewportSize({ width: 320, height: 680 });
  await mockTauri(page, { hashes: [hash] });
  await page.goto("/");
  await page.getByRole("button", { name: "Start Helios and Get Latest Block" }).click();
  await expect(page.getByText(hash, { exact: true }).first()).toBeVisible();
  await expect(page.getByTestId("status")).toHaveAttribute("role", "status");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
