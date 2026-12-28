import { expect, test } from "@playwright/test";

test("previews a claim at the verified head and recovers from a stuck RPC", async ({ page }) => {
  const outside: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).hostname !== "localhost") outside.push(request.url());
  });
  await page.goto("/claim");
  const claim = page.getByRole("button", { name: "Claim", exact: true });
  const mine = page.getByRole("button", { name: "Mine next block" });

  await expect(page.getByRole("status")).toHaveText("Nothing to claim yet. The cliff ends 2026-03-02 09:00:20 UTC.");
  await expect(claim).toBeDisabled();

  await mine.click();
  await expect(page.getByRole("status")).toHaveText("Claiming now pays 12 ETH.");
  await claim.click();
  await expect(page.getByRole("status")).toHaveText("Claim sent. Waiting for the next block.");
  await expect(claim).toBeDisabled();

  await mine.click();
  await expect(page.getByTestId("head")).toHaveText("Verified block 4, 2026-03-02 09:00:35 UTC");
  await expect(page.getByRole("alert")).toHaveText(/^rpc-a\.example does not have block 4, which Helios has verified\./);
  await expect(claim).toBeDisabled();
  // rpc-a is still stuck, so trying again gives the same answer.
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toHaveText(/^rpc-a\.example does not have block 4/);

  await page.getByLabel("Execution RPC").selectOption("rpc-b.example");
  await expect(page.getByRole("status")).toHaveText(
    "Nothing left to claim. The next month unlocks 2026-04-01 09:00:20 UTC.",
  );
  await expect(claim).toBeDisabled();
  expect(outside).toEqual([]);
});
