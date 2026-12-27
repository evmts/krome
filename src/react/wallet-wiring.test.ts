import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ConnectButton, RainbowKitProvider } from "@rainbow-me/rainbowkit";
import { isValidElement, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { expect, test, vi } from "vitest";
import { RainbowKitButton } from "./RainbowKitWrapper.js";
import { createWagmiConfig } from "./wagmi-config.js";

vi.mock("@rainbow-me/rainbowkit/styles.css", () => ({}));
vi.mock("@rainbow-me/rainbowkit", () => ({
  getDefaultConfig: (params: unknown) => params,
  ConnectButton: () => null,
  RainbowKitProvider: () => null,
}));
vi.mock("wagmi", () => ({ WagmiProvider: () => null }));
vi.mock("viem", () => ({ http: (url?: string) => ({ url }) }));
vi.mock("wagmi/chains", () => ({ mainnet: { id: 1 }, optimism: { id: 10 }, base: { id: 8453 } }));

const options = { projectId: "offline", mainnetRpcUrl: "http://localhost:8545" };
const config = createWagmiConfig(options);

test("the wallet advertises the application when requesting a connection", () => {
  expect(config).toMatchObject({ appName: "Krome", appDescription: expect.stringMatching(/svelte/i) });
});

test("wallet creation uses client-side initialization", () => {
  expect(config).toMatchObject({ ssr: false });
});

test("different wallet projects receive independent IDs", () => {
  const other = createWagmiConfig({ ...options, projectId: "second" });
  expect(other).toMatchObject({ projectId: "second" });
  expect(config).toMatchObject({ projectId: "offline" });
});

test("only the execution chain receives a custom endpoint", () => {
  expect(config).toMatchObject({
    transports: { 1: { url: options.mainnetRpcUrl }, 10: { url: undefined }, 8453: { url: undefined } },
  });
});

test("fallback networks each receive their own transport", () => {
  const { transports } = config as unknown as { transports: Record<number, object> };
  expect(transports[10]).toBeDefined();
  expect(transports[8453]).toBeDefined();
  expect(transports[10]).not.toBe(transports[8453]);
});

test("changing the execution node rebuilds the transport without mutating an active configuration", () => {
  const other = createWagmiConfig({ ...options, mainnetRpcUrl: "https://other.example" });
  expect(other).toMatchObject({ transports: { 1: { url: "https://other.example" } } });
  expect(config).toMatchObject({ transports: { 1: { url: options.mainnetRpcUrl } } });
});

function element(value: unknown) {
  if (!isValidElement<{ children?: ReactNode; config?: unknown; client?: unknown }>(value)) {
    throw new Error("expected a provider element");
  }
  return value;
}

function tree(queryClient = new QueryClient()) {
  return element(RainbowKitButton({ config, queryClient }));
}

test("the outer provider exposes the supplied Wagmi configuration", () => {
  const outer = tree();
  expect(outer.type).toBe(WagmiProvider);
  expect(outer.props.config).toBe(config);
});

test("queries within Wagmi share the app's query cache", () => {
  const client = new QueryClient();
  const queries = element(tree(client).props.children);
  expect(queries.type).toBe(QueryClientProvider);
  expect(queries.props.client).toBe(client);
});

test("the connection control is inside both the query and wallet contexts", () => {
  const queries = element(tree().props.children);
  const wallet = element(queries.props.children);
  expect(wallet.type).toBe(RainbowKitProvider);
  expect(element(wallet.props.children).type).toBe(ConnectButton);
});

test("mounting another wallet root does not reuse the previous cache", () => {
  const first = element(tree().props.children);
  const second = element(tree().props.children);
  expect(first.props.client).not.toBe(second.props.client);
});
