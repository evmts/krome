import { Flow } from "@smthrs/flow"
import { Node } from "@smthrs/plan"
import { CiJob } from "@smthrs/sandbox"
import { Schema } from "effect"

const promptCheck = CiJob.make("gardening-prompt", {
  steps: [
    {
      name: "verify-prompt",
      run: "test -s .smithers/prompts/gardening.md && head -n 5 .smithers/prompts/gardening.md",
      timeoutSeconds: 60,
    },
    {
      name: "verify-manifest",
      run: "node -e 'const fs = require(\"node:fs\"); const m = JSON.parse(fs.readFileSync(\".smithers/factory.json\", \"utf8\")); if (m.apiVersion !== 1 || !Array.isArray(m.contributes?.triggers)) process.exit(1); console.log(\"triggers:\", m.contributes.triggers.length)'",
      timeoutSeconds: 60,
    },
  ],
})

const webChecks = CiJob.make("web-lint-test-build", {
  steps: [
    {
      name: "install-deps",
      run: "pnpm install --frozen-lockfile",
      timeoutSeconds: 300,
    },
    {
      name: "lint-test-build",
      run: "pnpm lint && pnpm test && pnpm build",
      timeoutSeconds: 300,
    },
  ],
})

const securityAndNative = CiJob.make("security-and-native", {
  steps: [
    {
      name: "docs-and-url-guard",
      run: "test -s src-tauri/src/helios.rs && grep -q 'fn validate_rpc_url' src-tauri/src/helios.rs && ! grep -q 'tauri.app/v1/guides/security' README.md SECURITY.md docs/architecture.md",
      timeoutSeconds: 60,
    },
    {
      name: "rust-tests-if-cargo-present",
      run: "if command -v cargo >/dev/null 2>&1; then mkdir -p build && (cd src-tauri && cargo fmt --check && cargo test --locked); else echo 'SKIP: cargo not installed in sandbox container'; fi",
      timeoutSeconds: 480,
    },
  ],
})

export default Flow.make("gardening", {
  description:
    "Daily repository gardening for evmts/krome: prompt hygiene, svelte-check lint, Vitest + fast-check tests, Vite build, URL validation guard, and Rust cargo tests.",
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
    promptCheck: CiJob.Result,
    webChecks: CiJob.Result,
    securityAndNative: CiJob.Result,
  }),
  body: (target) =>
    Node.all({
      promptCheck: promptCheck.call(target),
      webChecks: webChecks.call(target),
      securityAndNative: securityAndNative.call(target),
    }),
})
