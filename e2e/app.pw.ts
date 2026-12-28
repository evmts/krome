import { expect, test } from "@playwright/test";
import { invokes, mockTauri } from "./tauri-mock";

test("renders the Helios form with defaults", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Helios with Svelte Runes" })).toBeVisible();
  await expect(page.getByLabel("RPC URL:")).toHaveValue("https://ethereum-rpc.publicnode.com");
  await expect(page.getByLabel("Chain ID:")).toHaveValue("1");
  await expect(page.getByRole("button", { name: "Start Helios and Get Latest Block" })).toBeEnabled();
});

test("starts Helios and renders new blocks as the head changes", async ({ page }) => {
  await mockTauri(page, { hashes: ["0xaaa", "0xbbb"] });
  await page.goto("/");
  await page.getByRole("button", { name: "Start Helios and Get Latest Block" }).click();

  await expect(page.getByTestId("status")).toHaveText("Helios started successfully.");
  const table = page.getByTestId("block-table");
  await expect(table.getByRole("row", { name: /hash 0xaaa/ })).toBeVisible();
  await expect(table.getByText("0xt2")).toBeVisible();
  // Polling runs every second; the second head replaces the first.
  await expect(table.getByRole("row", { name: /hash 0xbbb/ })).toBeVisible({ timeout: 5_000 });

  const start = (await invokes(page)).find((c) => c.cmd === "start_helios");
  expect(start?.args).toEqual({
    rpcUrl: "https://ethereum-rpc.publicnode.com",
    consensusRpc: "https://www.lightclientdata.org",
    chainId: 1,
  });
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

test("restarts while the head is unchanged", async ({ page }) => {
  await mockTauri(page, { hashes: ["0xaaa"] });
  await page.goto("/");
  const button = page.getByRole("button", { name: "Start Helios and Get Latest Block" });
  await button.click();
  await expect(page.getByRole("row", { name: /hash 0xaaa/ })).toBeVisible();

  await page.getByLabel("RPC URL:").fill("https://other.example/eth");
  await button.click();
  await expect
    .poll(async () => (await invokes(page)).filter((c) => c.cmd === "start_helios").map((c) => c.args.rpcUrl))
    .toEqual(["https://ethereum-rpc.publicnode.com", "https://other.example/eth"]);
});

test("a repeated submit starts Helios once", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Start Helios and Get Latest Block" })).toBeEnabled();
  await page.locator("form").evaluate((form: HTMLFormElement) => {
    form.requestSubmit();
    form.requestSubmit();
  });
  await expect(page.getByRole("row", { name: /hash 0xaaa/ })).toBeVisible();
  expect((await invokes(page)).filter((c) => c.cmd === "start_helios")).toHaveLength(1);
});

test("invalid input does not stop the running poll", async ({ page }) => {
  await mockTauri(page, { hashes: ["0xaaa", "0xbbb", "0xccc"] });
  await page.goto("/");
  const button = page.getByRole("button", { name: "Start Helios and Get Latest Block" });
  await button.click();
  await expect(page.getByRole("row", { name: /hash 0xaaa/ })).toBeVisible();

  await page.getByLabel("Chain ID:").fill("10");
  await button.click();
  await expect(page.getByTestId("status")).toHaveText("Unsupported chain ID: 10. Supported: 1");
  await expect(page.getByRole("row", { name: /hash 0xccc/ })).toBeVisible();
});

test("a failed restart keeps following the previous client", async ({ page }) => {
  await mockTauri(page, { hashes: ["0xaaa", "0xbbb", "0xccc"], startErrors: [null, "Failed to build client"] });
  await page.goto("/");
  const button = page.getByRole("button", { name: "Start Helios and Get Latest Block" });
  await button.click();
  await expect(page.getByRole("row", { name: /hash 0xaaa/ })).toBeVisible();

  await button.click();
  await expect(page.getByTestId("status")).toHaveText("Error starting Helios: Failed to build client");
  await expect(page.getByRole("row", { name: /hash 0xccc/ })).toBeVisible();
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
