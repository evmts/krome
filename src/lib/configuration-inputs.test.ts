import { expect, test } from "vitest";
import { validateHeliosParams } from "./helios-config.js";

const settings = { chainId: 1, rpcUrl: "https://rpc.example" };

test("case-sensitive routing paths and repeated query keys survive normalization", () => {
  const rpcUrl = "HTTPS://RPC.Example/Eth%2FMain?group=One&group=Two";
  expect(validateHeliosParams({ ...settings, rpcUrl })).toStrictEqual({
    ok: true, params: { ...settings, rpcUrl },
  });
});

test("a loopback IPv6 execution node can use a remote HTTPS consensus endpoint", () => {
  const params = { chainId: 1, rpcUrl: "http://[::1]:8545", consensusRpc: "https://beacon.example" };
  expect(validateHeliosParams(params)).toStrictEqual({ ok: true, params });
});

test("an explicit consensus endpoint can share the same reverse proxy", () => {
  const params = { ...settings, consensusRpc: settings.rpcUrl };
  expect(validateHeliosParams(params)).toStrictEqual({ ok: true, params });
});

test("execution RPC remains required when a consensus server is specified", () => {
  expect(validateHeliosParams({ ...settings, rpcUrl: "  ", consensusRpc: "https://beacon.example" }))
    .toStrictEqual({ ok: false, errors: ["RPC URL must be an http(s) URL"] });
});

test("a port above the network limit fails only the consensus field", () => {
  expect(validateHeliosParams({ ...settings, consensusRpc: "http://localhost:65536" }))
    .toStrictEqual({ ok: false, errors: ["Consensus RPC must be an http(s) URL"] });
});

test("an incomplete IPv6 literal fails validation before native startup", () => {
  expect(validateHeliosParams({ ...settings, rpcUrl: "http://[::1" })).toStrictEqual({
    ok: false, errors: ["RPC URL must be an http(s) URL"],
  });
});

test("wallet support for Base does not imply Helios support", () => {
  expect(validateHeliosParams({ ...settings, chainId: 8453 })).toStrictEqual({
    ok: false, errors: ["Unsupported chain ID: 8453. Supported: 1"],
  });
});

test("unrelated view state is excluded from native parameters", () => {
  const form = { ...settings, statusMsg: "Starting", loading: true, latestBlock: null };
  expect(validateHeliosParams(form)).toStrictEqual({ ok: true, params: settings });
});

test("validation does not rewrite editable input", () => {
  const input = Object.freeze({ ...settings, rpcUrl: "  https://rpc.example   ", consensusRpc: "" });
  expect(validateHeliosParams(input)).toStrictEqual({ ok: true, params: settings });
  expect(input.rpcUrl).toBe("  https://rpc.example   ");
});

test("the result remains a snapshot when the form changes", () => {
  const input = { ...settings };
  const result = validateHeliosParams(input);
  input.chainId = 10;
  expect(result).toStrictEqual({ ok: true, params: settings });
});

test("correcting only the execution URL leaves the other errors in form order", () => {
  const form = { rpcUrl: "", consensusRpc: "beacon", chainId: 0 };
  expect(validateHeliosParams(form).ok).toBe(false);
  form.rpcUrl = settings.rpcUrl;
  expect(validateHeliosParams(form)).toStrictEqual({
    ok: false, errors: ["Consensus RPC must be an http(s) URL", "Unsupported chain ID: 0. Supported: 1"],
  });
});

test("a missing optional URL produces no own consensus key even if supplied as undefined", () => {
  const validated = validateHeliosParams({ ...settings, consensusRpc: undefined });
  expect(validated).toStrictEqual({ ok: true, params: settings });
});
