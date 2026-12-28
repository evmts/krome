import { defineConfig } from "vite";
import { vitePluginTevm as tevm } from "tevm/bundler/vite-plugin";

// For src/claim/transcript.ts. vite-node cannot load modules from Vite's
// dependency optimizer, so this turns the optimizer off.
export default defineConfig({
  plugins: [tevm()],
  optimizeDeps: { noDiscovery: true, include: [] },
});
