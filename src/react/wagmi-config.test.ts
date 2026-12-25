import { expect, test } from "vitest";
import { createWagmiConfig } from "./wagmi-config.js";

test("every configured chain has a usable client", () => {
  const config = createWagmiConfig({ projectId: "test", mainnetRpcUrl: "https://rpc.example/eth" });
  const urls = config.chains.map(({ id }) => [id, config.getClient({ chainId: id }).transport.url]);
  expect(urls).toEqual([
    [1, "https://rpc.example/eth"],
    [10, expect.stringMatching(/^https:/)],
    [8453, expect.stringMatching(/^https:/)],
  ]);
});
