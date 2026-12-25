// Adds the claim preview to a Krome app. If the app does not exist yet, creates
// it from the Krome commit this repository is tested against.
//
//   node setup.mjs [app-dir]      (default: app)
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { appDir, fail, pnpm, root } from "./run.mjs";

const KROME_COMMIT = "50e6a1b4fa163474fb68e8fdb20d05450c40379e";

if (!existsSync(appDir)) {
  const url = `https://codeload.github.com/evmts/krome/tar.gz/${KROME_COMMIT}`;
  console.log(`Creating ${appDir} from evmts/krome@${KROME_COMMIT.slice(0, 7)}`);
  const response = await fetch(url);
  if (!response.ok) fail(`Could not download ${url}: HTTP ${response.status}`);
  const archive = Buffer.from(await response.arrayBuffer());
  mkdirSync(appDir, { recursive: true });
  execFileSync("tar", ["-xzf", "-", "--strip-components=1", "-C", appDir], { input: archive });
} else if (!existsSync(join(appDir, "src/lib/rust-bridge.ts"))) {
  fail(`${appDir} exists but is not a Krome app: src/lib/rust-bridge.ts is missing. Pass another directory.`);
}

const recipe = join(root, "claim-preview");
const files = readdirSync(recipe, { recursive: true }).filter((file) => statSync(join(recipe, file)).isFile());
const changed = files.filter((file) => {
  const target = join(appDir, file);
  return existsSync(target) && !readFileSync(target).equals(readFileSync(join(recipe, file)));
});
if (changed.length > 0) {
  fail(`Nothing was copied, because these files in ${appDir} are different:\n  ${changed.join("\n  ")}\nMove them away and run setup again.`);
}
for (const file of files) {
  const target = join(appDir, file);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(recipe, file), target);
}

if (pnpm(["install", "--frozen-lockfile"]).status !== 0) fail("pnpm install failed. Fix the error above and run setup again.");
console.log(`\nThe claim preview is in ${appDir}. Next: node demo.mjs${process.argv[2] ? ` ${process.argv[2]}` : ""}`);
