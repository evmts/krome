import type { Page } from "@playwright/test";

export interface MockOptions {
  /** Error string start_helios rejects with, if any. */
  startError?: string;
  /** Each head repeats until the test explicitly calls advanceHead. */
  hashes?: string[];
}

/**
 * Installs a fake `window.__TAURI_INTERNALS__` so `@tauri-apps/api/core`
 * `invoke` works in a plain browser. Every call is recorded in
 * `window.__invokes` for assertions.
 */
export async function mockTauri(page: Page, options: MockOptions = {}) {
  await page.addInitScript((opts: MockOptions) => {
    const calls: Array<{ cmd: string; args: unknown }> = [];
    let head = 0;
    const hashes = opts.hashes ?? ["0xaaa"];
    (window as any).__advanceHead = () => {
      if (head + 1 >= hashes.length) throw new Error("No more mock heads");
      head++;
    };
    (window as any).__invokes = calls;
    (window as any).__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      invoke: async (cmd: string, args: unknown) => {
        calls.push({ cmd, args });
        if (cmd === "start_helios") {
          if (opts.startError) throw opts.startError;
          return null;
        }
        if (cmd === "get_latest_block") {
          return {
            number: `0x${(101 + head).toString(16)}`,
            hash: hashes[head],
            parentHash: "0x000",
            timestamp: "0x6750",
            transactions: ["0xt1", "0xt2"],
            withdrawals: [{ index: "0x1", amount: "0x10" }],
          };
        }
        throw `unknown command ${cmd}`;
      },
    };
  }, options);
}

export const invokes = (page: Page) =>
  page.evaluate(() => (window as any).__invokes as Array<{ cmd: string; args: any }>);

export const advanceHead = (page: Page) => page.evaluate(() => (window as any).__advanceHead());
