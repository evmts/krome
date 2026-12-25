// Measures the built app in Chromium with a scripted Tauri bridge. Run from the prepared copy,
// with `vite preview --port 4252` already serving it. Times are wall-clock milliseconds.
import { createRequire } from "node:module";
import { join } from "node:path";
const { chromium } = createRequire(join(process.cwd(), "package.json"))("@playwright/test");

const RUNS = Number(process.env.RUNS ?? 3), LIMIT = 20_000;
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });

async function open(route) {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    const t0 = Date.now();
    window.mode = "ok";
    window.starts = 0;
    window.__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      invoke: async (cmd) => {
        if (cmd === "start_helios") { window.starts++; return null; }
        if (window.mode === "hang") return new Promise(() => {});
        if (window.mode === "fail") throw "Failed to get block";
        // A new head every 12 s, as on mainnet.
        const n = Math.floor((Date.now() - t0) / 12_000);
        return { number: String(n), hash: `0xhead${n}`, parentHash: "0x0", timestamp: "0x1" };
      },
    };
  });
  await page.goto(`http://localhost:4252${route}`);
  await page.getByRole("button", { name: /Start Helios/ }).click();
  await page.getByText("0xhead0").first().waitFor();
  return page;
}

const timed = async (page, act, done) => {
  await act();
  const from = Date.now();
  try { await page.waitForFunction(done, null, { timeout: LIMIT, polling: 20 }); } catch { return Infinity; }
  return Date.now() - from;
};
const mode = (page, m) => page.evaluate((v) => { window.mode = v; }, m);
const press = (page) => page.getByRole("button", { name: /Start Helios/ }).click();
const warned = () => /Not live|Polling stopped/.test(document.querySelector('[data-testid="status"]').textContent);
const restarted = () => window.starts === 2;

const cases = {
  "outage: warned after": (p) => timed(p, () => mode(p, "fail"), warned),
  "stall: warned after": (p) => timed(p, () => mode(p, "hang"), warned),
  "healthy: restart after": (p) => timed(p, () => press(p), restarted),
  "stall: restart after": async (p) => {
    await mode(p, "hang");
    await p.waitForTimeout(1500);
    return timed(p, () => press(p), restarted);
  },
};
const table = {};
for (const [name, run] of Object.entries(cases)) {
  table[name] = {};
  for (const route of ["/", "/improved", "/lean"]) {
    const times = await Promise.all(Array.from({ length: RUNS }, async () => {
      const page = await open(route);
      const ms = await run(page);
      await page.close();
      return ms;
    }));
    const median = times.sort((a, b) => a - b)[RUNS >> 1];
    table[name][route] = median === Infinity ? `not within ${LIMIT}` : median;
  }
}
console.table(table);
await browser.close();
