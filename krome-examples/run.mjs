// Shared by setup, demo and smoke.
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = dirname(fileURLToPath(import.meta.url));

const [dir] = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
export const appDir = dir ? resolve(dir) : join(root, "app");

/** Runs pnpm inside the app. pnpm switches to the version Krome pins. */
export function pnpm(args, stdio = "inherit") {
  return spawnSync("pnpm", args, { cwd: appDir, stdio, encoding: "utf8", shell: process.platform === "win32" });
}

export function fail(message) {
  console.error(message);
  process.exit(1);
}
