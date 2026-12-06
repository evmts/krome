import { Flow } from "@smthrs/flow"
import { Node } from "@smthrs/plan"
import { CiJob } from "@smthrs/sandbox"
import { Schema } from "effect"

const webDepsAndTests = CiJob.make("web-deps-and-tests", {
  steps: [
    {
      name: "check-tevm-viem-pins",
      run: "node -e 'const p = JSON.parse(require(\"node:fs\").readFileSync(\"package.json\", \"utf8\")); if (!p.dependencies?.tevm || !p.dependencies?.viem) { console.error(\"Missing tevm or viem dependency\"); process.exit(1); } console.log(\"tevm =\", p.dependencies.tevm, \"viem =\", p.dependencies.viem);'",
      timeoutSeconds: 60,
    },
    {
      name: "install-lint-test-build",
      run: "pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build",
      timeoutSeconds: 360,
    },
  ],
})

const rustAndUrlSecurity = CiJob.make("rust-and-url-security", {
  steps: [
    {
      name: "verify-url-security-impl",
      run: "grep -q 'pub fn validate_rpc_url' src-tauri/src/helios.rs && grep -q 'validate_rpc_url' SECURITY.md",
      timeoutSeconds: 60,
    },
    {
      name: "cargo-clippy-and-tests",
      run: "if command -v cargo >/dev/null 2>&1; then mkdir -p build && (cd src-tauri && cargo fmt --check && cargo clippy --locked --all-targets -- -D warnings && cargo test --locked); else echo 'SKIP: cargo not installed in sandbox container'; fi",
      timeoutSeconds: 480,
    },
    {
      name: "forge-tests-if-foundry-present",
      run: "FORGE_BIN=''; if [ -x \"$HOME/.foundry/bin/forge\" ]; then FORGE_BIN=\"$HOME/.foundry/bin/forge\"; elif command -v forge >/dev/null 2>&1 && forge --version 2>&1 | grep -qi foundry; then FORGE_BIN=\"$(command -v forge)\"; fi; if [ -n \"$FORGE_BIN\" ]; then \"$FORGE_BIN\" fmt --check && \"$FORGE_BIN\" test; else echo 'SKIP: foundry forge not installed in sandbox container'; fi",
      timeoutSeconds: 300,
    },
  ],
})

export default Flow.make("deps-rebuild", {
  description:
    "Daily dependency rebuild and security verification for evmts/krome: tevm/viem web checks, Rust cargo clippy & test (including validate_rpc_url property tests), and Foundry tests.",
  capabilities: ["sandbox:job"],
  modelInvocable: true,
  payload: {
    run: Schema.String,
    repo: Schema.String,
    sha: Schema.String,
    ref: Schema.String,
    event: Schema.String,
  },
  success: Schema.Struct({
    webDepsAndTests: CiJob.Result,
    rustAndUrlSecurity: CiJob.Result,
  }),
  body: (target) =>
    Node.all({
      webDepsAndTests: webDepsAndTests.call(target),
      rustAndUrlSecurity: rustAndUrlSecurity.call(target),
    }),
})
