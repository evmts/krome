import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));

test("package scripts do not rely on POSIX inline environment variables", () => {
  for (const [name, command] of Object.entries<string>(manifest.scripts)) {
    expect(command, name).not.toMatch(/(?:^|&&|\|\||;)\s*[A-Za-z_]\w*=/);
  }
});

test("the Android guide states the supported Node version", () => {
  const minimum = manifest.engines.node.replace(">=", "");
  expect(readFileSync("android.md", "utf8")).toContain(`Node.js ${minimum} or later`);
});
