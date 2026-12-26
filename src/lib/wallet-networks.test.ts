import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("each wallet network routes balance reads to its own endpoint, including a switch back", async () => {
  const endpoints: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, options?: RequestInit) => {
    const request = new Request(input, options);
    endpoints.push(request.url);
    const { id, method } = await request.json() as { id: number; method: string };
    expect(method).toBe("eth_getBalance");
    return Response.json({ jsonrpc: "2.0", id, result: "0x2a" });
  });
  const { createPublicClient } = await import("viem");
  const { walletNetworks } = await import("./wallet-networks.js");
  const { chains, transports } = walletNetworks;
  expect(chains.map(({ id }) => id)).toEqual([1, 10, 8453]);
  for (const chain of [...chains, chains[0]]) {
    const client = createPublicClient({ chain, transport: transports[chain.id] });
    expect(await client.getBalance({ address: "0x0000000000000000000000000000000000000001" })).toBe(42n);
    const endpoint = chain.id === 1 ? "https://rpc.ankr.com/eth" : chain.rpcUrls.default.http[0];
    expect(endpoints.at(-1)).toBe(new URL(endpoint).href);
  }
  expect(endpoints).toHaveLength(4);
});
