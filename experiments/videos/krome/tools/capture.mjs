// Drives the real Krome production build in Chromium and records what it shows.
// The Rust side is replaced by the small stand-in below, so block values are
// synthetic. Everything recorded under "ui" is read from the page's own DOM.
//
// Usage: node capture.mjs <krome checkout with node_modules and build/> <out.json>
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [checkout, out] = process.argv.slice(2).map((p) => path.resolve(p));
const require = createRequire(path.join(checkout, "package.json"));
const { chromium } = require("@playwright/test");
const PORT = 4188;
const START = "Start Helios and Get Latest Block";

// Runs inside the page before the app loads.
function standIn({ failPolls, startDelay }) {
  const t0 = performance.now();
  const log = (window.__log = []);
  const hash = (n) => "0x" + n.toString(16).padStart(6, "0") + "c0de".repeat(14) + "00";
  let polls = 0;
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => 0,
    invoke: async (cmd, args) => {
      const entry = { t: Math.round(performance.now() - t0), cmd, args };
      log.push(entry);
      if (cmd === "start_helios") {
        await new Promise((r) => setTimeout(r, startDelay));
        return null;
      }
      if (cmd !== "get_latest_block") throw `unknown command ${cmd}`;
      polls += 1;
      if (failPolls) {
        entry.result = "error";
        throw "Failed to get block: stand-in RPC is down";
      }
      // The head advances every fourth poll.
      const n = 0x1000 + Math.floor((polls - 1) / 4);
      entry.result = hash(n);
      return {
        number: "0x" + n.toString(16),
        hash: hash(n),
        parentHash: hash(n - 1),
        timestamp: "0x" + (0x676b0000 + (n - 0x1000) * 12).toString(16),
        transactions: ["0xt1", "0xt2"],
        withdrawals: [{ index: "0x1", amount: "0x10" }],
      };
    },
  };
}

const readUi = () => ({
  status: document.querySelector('[data-testid="status"]').textContent,
  button: document.querySelector("form button").textContent.trim(),
  disabled: document.querySelector("form button").disabled,
  rows: [...document.querySelectorAll('[data-testid="block-table"] > tbody > tr')].map((tr) => [
    tr.children[0].textContent.trim(),
    tr.children[1].innerText.trim(),
  ]),
});

async function scenario(browser, { chainId, ms, ...options }) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 760 } });
  await page.addInitScript(standIn, options);
  await page.goto(`http://localhost:${PORT}/`);
  const button = page.getByRole("button", { name: START });
  await button.waitFor();
  const fields = {};
  for (const label of ["RPC URL:", "Consensus RPC:", "Chain ID:"])
    fields[label] = await page.getByLabel(label, { exact: true }).inputValue();
  if (chainId) await page.getByLabel("Chain ID:").fill(chainId);
  const clicked = await page.evaluate(() => performance.now());
  await button.click();
  const ui = [];
  let last = "";
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const state = await page.evaluate(readUi);
    const text = JSON.stringify(state);
    const t = Math.round((await page.evaluate(() => performance.now())) - clicked);
    if (text !== last) ui.push({ t, ...state });
    last = text;
    await page.waitForTimeout(40);
  }
  const calls = await page.evaluate(() => window.__log);
  await page.close();
  return { fields, chainId: chainId ?? fields["Chain ID:"], calls: calls.map((c) => ({ ...c, t: Math.round(c.t - clicked) })), ui };
}

const server = spawn("node", [path.join(checkout, "node_modules/vite/bin/vite.js"), "preview", "--port", String(PORT), "--strictPort"], { cwd: checkout, stdio: "ignore" });
try {
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://localhost:${PORT}/`); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
  const { validateHeliosParams } = await import(pathToFileURL(path.join(checkout, "src/lib/helios-config.ts")));
  const inputs = [
    { rpcUrl: "https://rpc.example/eth", chainId: 1 },
    { rpcUrl: "http:example.org", chainId: 1 },
    { rpcUrl: "ws://127.0.0.1:8545", chainId: 1 },
    { rpcUrl: "https://rpc.example/eth", chainId: 10 },
  ];
  const result = {
    note: "Real frontend build; Rust commands answered by a stand-in with synthetic blocks.",
    validation: inputs.map((input) => ({ input, output: validateHeliosParams(input) })),
    rejected: await scenario(browser, { chainId: "10", ms: 1500, startDelay: 0 }),
    success: await scenario(browser, { ms: 14000, startDelay: 1500 }),
    outage: await scenario(browser, { ms: 13500, startDelay: 300, failPolls: true }),
  };
  await browser.close();
  writeFileSync(out, JSON.stringify(result, null, 1) + "\n");
} finally {
  server.kill();
}
