import { afterEach, expect, test, vi } from "vitest";
import { RustBridge } from "./rust-bridge.js";

const settings = { rpcUrl: "https://rpc.example", chainId: 1 };
const head = { number: "0x2", hash: "new", parentHash: "old", timestamp: "0x0" };
afterEach(() => { vi.restoreAllMocks(); });

test("start waits for the native sync to finish", async () => {
  let finish!: () => void;
  const invoke = vi.fn().mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
  const ready = vi.fn();
  const started = new RustBridge(invoke).start(settings).then(ready);
  await Promise.resolve();
  expect(ready).not.toHaveBeenCalled();
  finish();
  await started;
  expect(ready).toHaveBeenCalledOnce();
});

test("a native acknowledgement does not become a returned JS client", async () => {
  const bridge = new RustBridge(vi.fn().mockResolvedValue({ synced: true }));
  await expect(bridge.start(settings)).resolves.toBeUndefined();
});

test("the pending start keeps a snapshot when form fields are edited", async () => {
  const invoke = vi.fn().mockResolvedValue(null);
  const input = { ...settings };
  const pending = new RustBridge(invoke).start(input);
  input.rpcUrl = "https://second.example";
  await pending;
  expect(invoke.mock.calls[0][1]).toStrictEqual(settings);
});

test("restarting without a custom consensus RPC restores the native default", async () => {
  const invoke = vi.fn().mockResolvedValue(null);
  const bridge = new RustBridge(invoke);
  const custom = { ...settings, consensusRpc: "https://beacon.example" };
  await bridge.start(custom);
  await bridge.start(settings);
  expect(invoke.mock.calls).toStrictEqual([["start_helios", custom], ["start_helios", settings]]);
});

test("synchronous start exceptions reach the async failure handler", async () => {
  const error = new Error("bridge unavailable");
  const bridge = new RustBridge(vi.fn(() => { throw error; }));
  await expect(bridge.start(settings)).rejects.toBe(error);
});

test("a failed start can be retried on the same bridge", async () => {
  const invoke = vi.fn().mockRejectedValueOnce("offline").mockResolvedValue(null);
  const bridge = new RustBridge(invoke);
  await expect(bridge.start(settings)).rejects.toBe("offline");
  await expect(bridge.start(settings)).resolves.toBeUndefined();
  expect(invoke).toHaveBeenCalledTimes(2);
});

test("a direct read preserves additional native block fields", async () => {
  const record = { ...head, withdrawals: [{ amount: "0x1234" }], baseFeePerGas: "0x00" };
  const invoke = vi.fn().mockResolvedValue(record);
  await expect(new RustBridge(invoke).getBlock()).resolves.toStrictEqual(record);
  expect(invoke.mock.calls).toStrictEqual([["get_latest_block"]]);
});

test("one-shot reads propagate the native error without polling", async () => {
  const failure = { reason: "still syncing" };
  const invoke = vi.fn().mockRejectedValue(failure);
  await expect(new RustBridge(invoke).getBlock()).rejects.toBe(failure);
  expect(invoke).toHaveBeenCalledOnce();
});

test("direct reads do not suppress updated fields on the same head", async () => {
  const invoke = vi.fn().mockResolvedValueOnce(head).mockResolvedValue({ ...head, size: "0x10" });
  const bridge = new RustBridge(invoke);
  expect(await bridge.getBlock()).not.toHaveProperty("size");
  expect((await bridge.getBlock()).size).toBe("0x10");
});

test("pending reads can finish out of order without sharing results", async () => {
  let finish!: (value: typeof head) => void;
  const first = new Promise<typeof head>(resolve => { finish = resolve; });
  const invoke = vi.fn().mockReturnValueOnce(first).mockResolvedValue(head);
  const bridge = new RustBridge(invoke);
  const pending = bridge.getBlock();
  await expect(bridge.getBlock()).resolves.toEqual(head);
  finish({ ...head, hash: "old" });
  expect((await pending).hash).toBe("old");
});

test("poll retries use the requested scheduler and interval", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const invoke = vi.fn().mockRejectedValueOnce("syncing").mockResolvedValue(head);
  const sleep = vi.fn().mockResolvedValue(undefined);
  const stream = new RustBridge(invoke).getLatestBlock({ sleep, intervalMs: 75 });
  expect((await stream.next()).value).toEqual(head);
  expect(error).toHaveBeenCalledWith(expect.any(String), "syncing");
  expect(sleep.mock.calls).toEqual([[75]]);
  await stream.return();
});

test("reopening a stream after restart immediately replays the unchanged head", async () => {
  const invoke = vi.fn().mockResolvedValue(head);
  const bridge = new RustBridge(invoke);
  const first = bridge.getLatestBlock();
  expect((await first.next()).value).toEqual(head);
  await first.return();
  await bridge.start(settings);
  const second = bridge.getLatestBlock();
  expect((await second.next()).value).toEqual(head);
  await second.return();
  expect(invoke.mock.calls.map(([command]) => command)).toEqual([
    "get_latest_block", "start_helios", "get_latest_block",
  ]);
});

test("a canceled native read cannot publish a head into the next session", async () => {
  let finish!: (value: typeof head) => void;
  const pending = new Promise<typeof head>(resolve => { finish = resolve; });
  const bridge = new RustBridge(vi.fn().mockReturnValueOnce(pending).mockResolvedValue(head));
  const abort = new AbortController();
  const previous = bridge.getLatestBlock({ signal: abort.signal }).next();
  abort.abort();
  const current = bridge.getLatestBlock();
  expect((await current.next()).value).toEqual(head);
  finish({ ...head, hash: "stale" });
  expect((await previous).done).toBe(true);
  await current.return();
});

test("an explicit read cannot advance a stream's last delivered head", async () => {
  const invoke = vi.fn().mockResolvedValueOnce({ ...head, hash: "old" }).mockResolvedValue(head);
  const bridge = new RustBridge(invoke);
  const stream = bridge.getLatestBlock({ sleep: async () => {} });
  expect((await stream.next()).value?.hash).toBe("old");
  expect(await bridge.getBlock()).toEqual(head);
  expect((await stream.next()).value).toEqual(head);
  await stream.return();
});
