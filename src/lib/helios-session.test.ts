import { afterEach, expect, test, vi } from "vitest";
import { pollLatestBlock, type Block } from "./block-poller.js";
import { createHeliosSession } from "./helios-session.js";

const params = { rpcUrl: "https://rpc.example", chainId: 1 };
const head = (hash: string): Block => ({ hash, number: "1", parentHash: "0", timestamp: "0" });

function setup() {
  vi.useFakeTimers();
  const state = { loading: false, statusMsg: "", latestBlock: null as Block | null };
  const fetchBlock = vi.fn(async () => head("a"));
  const bridge = {
    start: vi.fn(async (): Promise<void> => {}),
    getLatestBlock: vi.fn(() => pollLatestBlock({ fetchBlock })),
  };
  return { ...createHeliosSession(bridge, state), state, fetchBlock, bridge };
}

afterEach(() => {
  vi.useRealTimers();
});

test("invalid and rejected replacements leave the original stream live", async () => {
  const { start, state, bridge, fetchBlock, destroy } = setup();
  await start(params);
  await vi.advanceTimersByTimeAsync(0);
  expect(state.latestBlock?.hash).toBe("a");
  await start({ ...params, chainId: 10 });
  expect(state.statusMsg).toContain("Unsupported chain ID");
  await start({ ...params, rpcUrl: "bad" });
  expect(state.statusMsg).toContain("RPC URL");
  expect(bridge.start).toHaveBeenCalledTimes(1);
  fetchBlock.mockResolvedValue(head("b"));
  await vi.advanceTimersByTimeAsync(1000);
  expect(state.latestBlock?.hash).toBe("b");

  bridge.start.mockRejectedValueOnce("timeout");
  await start(params);
  expect(state.statusMsg).toContain("timeout");
  expect(state.loading).toBe(false);
  fetchBlock.mockResolvedValue(head("c"));
  await vi.advanceTimersByTimeAsync(1000);
  expect(state.latestBlock?.hash).toBe("c");
  expect(bridge.getLatestBlock).toHaveBeenCalledTimes(1);
  destroy();
});

test("submissions during startup and delayed cleanup produce only one replacement", async () => {
  const { start, state, bridge, fetchBlock, destroy } = setup();
  const close = Promise.withResolvers<void>();
  const sync = Promise.withResolvers<void>();
  const nextHead = Promise.withResolvers<Block>();
  async function* oldPoll(): AsyncGenerator<Block, void, unknown> {
    yield head("a");
    await close.promise;
    yield head("obsolete");
  }
  bridge.getLatestBlock.mockReturnValueOnce(oldPoll());
  await start(params);
  await vi.advanceTimersByTimeAsync(0);
  bridge.start.mockReturnValueOnce(sync.promise);
  fetchBlock.mockReturnValueOnce(nextHead.promise);
  const replacement = start(params);
  await start(params);
  expect(state.latestBlock?.hash).toBe("a");
  sync.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(state.loading).toBe(true);
  expect(state.latestBlock).toBeNull();
  await start(params);
  expect(bridge.start).toHaveBeenCalledTimes(2);
  close.resolve();
  await replacement;
  expect(state.loading).toBe(false);
  expect(state.latestBlock).toBeNull();
  nextHead.resolve(head("new"));
  await vi.advanceTimersByTimeAsync(0);
  expect(state.latestBlock?.hash).toBe("new");
  expect(bridge.getLatestBlock).toHaveBeenCalledTimes(2);
  expect(fetchBlock).toHaveBeenCalledTimes(1);
  destroy();
  expect(vi.getTimerCount()).toBe(0);
});

test("destroy while startup is pending prevents polling and late UI updates", async () => {
  const { start, state, bridge, fetchBlock, destroy } = setup();
  const sync = Promise.withResolvers<void>();
  bridge.start.mockReturnValueOnce(sync.promise);
  const pending = start(params);
  destroy();
  const snapshot = { ...state };
  sync.resolve();
  await pending;
  expect(bridge.getLatestBlock).not.toHaveBeenCalled();
  expect(fetchBlock).not.toHaveBeenCalled();
  expect(state).toEqual(snapshot);
});

test("destroy during handoff prevents a second consumer even if the old poll fails late", async () => {
  const { start, state, bridge, destroy } = setup();
  const closing = Promise.withResolvers<void>();
  async function* oldPoll(): AsyncGenerator<Block, void, unknown> {
    yield head("a");
    await closing.promise;
    throw new Error("obsolete");
  }
  bridge.getLatestBlock.mockReturnValueOnce(oldPoll());
  await start(params);
  await vi.advanceTimersByTimeAsync(0);
  const replacement = start(params);
  await vi.advanceTimersByTimeAsync(0);
  expect(state.latestBlock).toBeNull();
  destroy();
  const snapshot = { ...state };
  closing.resolve();
  await replacement;
  expect(bridge.getLatestBlock).toHaveBeenCalledTimes(1);
  expect(state).toEqual(snapshot);
});
