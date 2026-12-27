import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { validateHeliosParams } from "../src/lib/helios-config.ts";

// Concrete representatives for the model's endpoint decisions. This checks
// the JS boundary, without assuming that Lean implements a URL parser.
const urls = {
  true: [" https://rpc.example/path ", "http://localhost:8545"],
  false: ["ftp://rpc.example", "https:///missing", "http://[invalid"],
  omitted: [undefined, "", "   "],
};
const rows = execFileSync("verify/lean/.lake/build/bin/configOracle", {
  encoding: "utf8",
}).trim().split("\n");
const seen = new Set();
let cases = 0;
for (const row of rows) {
  const [chain, execution, consensus, allowed] = row.split(" ");
  assert.ok(["true", "false"].includes(allowed), row);
  seen.add([chain, execution, consensus].join(" "));
  for (const rpcUrl of urls[execution]) {
    for (const consensusRpc of urls[consensus]) {
      const input = { chainId: Number(chain), rpcUrl };
      if (consensusRpc !== undefined) input.consensusRpc = consensusRpc;
      const result = validateHeliosParams(input);
      assert.equal(result.ok, allowed === "true", JSON.stringify(input));
      if (result.ok) {
        const params = { chainId: input.chainId, rpcUrl: rpcUrl.trim() };
        if (consensus !== "omitted") params.consensusRpc = consensusRpc.trim();
        assert.deepEqual(result.params, params);
      }
      cases++;
    }
  }
}
assert.equal(seen.size, 4 * 2 * 3);
assert.equal(cases, 160);
console.log(`Lean/TypeScript startup decisions matched: ${cases}`);
