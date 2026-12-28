// Checks the demo's exact output and runs the recipe's unit tests.
//
//   node smoke.mjs [app-dir] [--full]
//
// --full also type-checks and builds the app, then clicks through /claim in Chromium.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appDir, fail, pnpm, root } from "./run.mjs";

const demo = spawnSync(process.execPath, [join(root, "demo.mjs"), appDir], {
  stdio: ["ignore", "pipe", "inherit"],
  encoding: "utf8",
});
if (demo.status !== 0) fail("FAIL demo");
const expected = readFileSync(join(root, "expected-output.txt"), "utf8").replaceAll("\r\n", "\n").split("\n");
const actual = demo.stdout.replaceAll("\r\n", "\n").split("\n");
const lineCount = Math.max(expected.length, actual.length);
for (let i = 0; i < lineCount; i++) {
  if (expected[i] !== actual[i]) {
    fail(`FAIL demo output, line ${i + 1}\n  expected: ${expected[i] ?? "(end)"}\n  actual:   ${actual[i] ?? "(end)"}`);
  }
}
console.log("ok   demo output");

const steps = [["unit tests", ["exec", "vitest", "run", "src/lib/verified-preview.test.ts"]]];
if (process.argv.includes("--full")) {
  steps.push(
    ["type check", ["lint"]],
    ["build", ["build"]],
    ["browser test", ["exec", "playwright", "test", "claim.pw.ts"]],
  );
}
for (const [name, args] of steps) {
  const { status, stdout, stderr } = pnpm(args, ["ignore", "pipe", "pipe"]);
  if (status !== 0) fail(`${stdout}${stderr}\nFAIL ${name}`);
  console.log(`ok   ${name}`);
}
