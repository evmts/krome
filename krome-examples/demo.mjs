// Plays the claim preview scenario in the terminal.
//
//   node demo.mjs [app-dir]
import { appDir, fail, pnpm } from "./run.mjs";

const { status, stdout, error } = pnpm(
  ["exec", "vite-node", "-c", "claim-demo.config.ts", "src/claim/transcript.ts"],
  ["ignore", "pipe", "inherit"],
);
// Tevm's bundler prints this debug line to stdout every time it starts.
process.stdout.write((stdout ?? "").replace(/^proces\.cwd\(\) .*\n/m, ""));
if (error || status !== 0) fail(`The demo failed. Did you run: node setup.mjs? (app: ${appDir})`);
