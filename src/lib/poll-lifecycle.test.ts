import { describe, expect, test, vi } from "vitest";
import { pollLatestBlock } from "./block-poller.js";

function gate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
const noDelay = async () => {};
const done = { done: true, value: undefined };

describe("consumer demand and cancellation", () => {
  test("creating a stream does not start fetching before demand", async () => {
    const fetchBlock = vi.fn(async () => ({ hash: "a" }));
    const poll = pollLatestBlock({ fetchBlock });
    await Promise.resolve();
    expect(fetchBlock).not.toHaveBeenCalled();
    await poll.return();
  });

  test("closing before first demand permanently suppresses the initial fetch", async () => {
    const fetchBlock = vi.fn(async () => ({ hash: "a" }));
    const poll = pollLatestBlock({ fetchBlock });
    await poll.return();
    expect(await poll.next()).toEqual(done);
    expect(fetchBlock).not.toHaveBeenCalled();
  });

  test("holding a yielded block applies backpressure before even scheduling the next interval", async () => {
    const sleep = vi.fn(noDelay);
    const poll = pollLatestBlock({ fetchBlock: async () => ({ hash: "a" }), sleep });
    await poll.next();
    await Promise.resolve();
    expect(sleep).not.toHaveBeenCalled();
    await poll.return();
  });

  test("a pending sleep gates the next fetch until it resolves", async () => {
    const waiting = gate<void>();
    const wake = gate<void>();
    let n = 0;
    const poll = pollLatestBlock({
      fetchBlock: async () => ({ hash: String(++n) }),
      sleep: () => { waiting.resolve(); return wake.promise; },
    });
    await poll.next();
    const next = poll.next();
    await waiting.promise;
    expect(n).toBe(1);
    wake.resolve();
    expect((await next).value).toEqual({ hash: "2" });
    await poll.return();
  });

  test("aborting an unresolved wait stops queued requests before any further fetch", async () => {
    const waiting = gate<void>();
    const wake = gate<void>();
    const controller = new AbortController();
    const fetchBlock = vi.fn(async () => ({ hash: "a" }));
    const poll = pollLatestBlock({
      fetchBlock, signal: controller.signal,
      sleep: () => { waiting.resolve(); return wake.promise; },
    });
    await poll.next();
    const pending = [poll.next(), poll.next()];
    await waiting.promise;
    controller.abort();
    wake.resolve();
    expect(await Promise.all(pending)).toEqual([done, done]);
    expect(fetchBlock).toHaveBeenCalledTimes(1);
  });

  test("a return queued during a pending fetch follows the already requested head", async () => {
    const pending = gate<{ hash: string }>();
    const poll = pollLatestBlock({ fetchBlock: () => pending.promise, sleep: noDelay });
    const next = poll.next();
    const close = poll.return();
    pending.resolve({ hash: "ready" });
    expect(await next).toEqual({ done: false, value: { hash: "ready" } });
    expect(await close).toEqual(done);
    expect(await poll.next()).toEqual(done);
  });

  test("concurrent next calls never overlap asynchronous fetches", async () => {
    let active = 0, peak = 0, n = 0;
    const poll = pollLatestBlock({
      sleep: noDelay,
      fetchBlock: async () => {
        peak = Math.max(peak, ++active);
        await Promise.resolve();
        active--;
        return { hash: String(++n) };
      },
    });
    const results = await Promise.all([poll.next(), poll.next(), poll.next()]);
    expect(results.map(result => result.value?.hash)).toEqual(["1", "2", "3"]);
    expect(peak).toBe(1);
    await poll.return();
  });

  test("breaking a consumer loop closes the stream before its next wait", async () => {
    const sleep = vi.fn(noDelay);
    const poll = pollLatestBlock({ fetchBlock: async () => ({ hash: "head" }), sleep });
    for await (const head of poll) {
      expect(head.hash).toBe("head");
      break;
    }
    expect(await poll.next()).toEqual(done);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe("state ownership and recovery", () => {
  test("the first block is returned by identity including extended fields", async () => {
    const head = Object.freeze({ hash: "h", receipts: [1n, 2n] });
    const poll = pollLatestBlock({ fetchBlock: async () => head });
    expect((await poll.next()).value).toBe(head);
    await poll.return();
  });

  test("the initial empty string identifier is distinct from the uninitialized state", async () => {
    const poll = pollLatestBlock({ fetchBlock: async () => ({ hash: "" }) });
    expect((await poll.next()).value).toEqual({ hash: "" });
    await poll.return();
  });

  test("same-height replacements are delivered when the head identity changes", async () => {
    let n = 0;
    const poll = pollLatestBlock({ fetchBlock: async () => ({ number: "7", hash: String(++n) }), sleep: noDelay });
    await poll.next();
    expect((await poll.next()).value).toEqual({ number: "7", hash: "2" });
    await poll.return();
  });

  test("consumer edits to a yielded object do not change the recorded head identity", async () => {
    let n = 0;
    const poll = pollLatestBlock({ fetchBlock: async () => ({ hash: ++n <= 2 ? "a" : "b" }), sleep: noDelay });
    const first = await poll.next();
    if (first.done) throw new Error("missing head");
    first.value.hash = "changed";
    expect((await poll.next()).value).toEqual({ hash: "b" });
    expect(n).toBe(3);
    await poll.return();
  });

  test("a synchronous exception from the fetch callback consumes one retry slot", async () => {
    const error = new Error("not ready");
    const onError = vi.fn();
    let n = 0;
    const poll = pollLatestBlock({
      fetchBlock: () => {
        if (++n === 1) throw error;
        return Promise.resolve({ hash: "ready" });
      },
      sleep: noDelay, onError, maxConsecutiveFailures: 1,
    });
    expect((await poll.next()).value).toEqual({ hash: "ready" });
    expect(onError).toHaveBeenCalledWith(error);
    await poll.return();
  });

  test("a rejected wait propagates unchanged without charging the fetch failure budget", async () => {
    const error = new Error("clock stopped");
    const onError = vi.fn();
    const poll = pollLatestBlock({
      fetchBlock: async () => ({ hash: "a" }), sleep: async () => { throw error; }, onError,
    });
    await poll.next();
    await expect(poll.next()).rejects.toBe(error);
    expect(onError).not.toHaveBeenCalled();
    expect(await poll.next()).toEqual(done);
  });

  test("a failed error reporter stops polling with the reporter's exception", async () => {
    const failure = new Error("report failed");
    const sleep = vi.fn(noDelay);
    const poll = pollLatestBlock({
      fetchBlock: async () => { throw new Error("offline"); },
      onError: () => { throw failure; }, sleep,
    });
    await expect(poll.next()).rejects.toBe(failure);
    expect(sleep).not.toHaveBeenCalled();
  });

  test("a zero interval is forwarded unchanged to the injected scheduler", async () => {
    let n = 0;
    const sleep = vi.fn(noDelay);
    const poll = pollLatestBlock({ fetchBlock: async () => ({ hash: String(++n) }), sleep, intervalMs: 0 });
    await poll.next();
    await poll.next();
    expect(sleep).toHaveBeenCalledWith(0);
    await poll.return();
  });

  test("a fatal fetch closes other queued consumers instead of retrying their requests", async () => {
    const fetchBlock = vi.fn(async () => { throw new Error("down"); });
    const poll = pollLatestBlock({ fetchBlock, maxConsecutiveFailures: 0 });
    const first = poll.next();
    const queued = poll.next();
    await expect(first).rejects.toThrow(/1 times in a row/);
    expect(await queued).toEqual(done);
    expect(fetchBlock).toHaveBeenCalledTimes(1);
  });

  test("closing one iterator does not end another iterator created from the same options", async () => {
    const options = { fetchBlock: async () => ({ hash: "shared" }), sleep: noDelay };
    const first = pollLatestBlock(options);
    const second = pollLatestBlock(options);
    await first.next();
    await first.return();
    expect((await second.next()).value).toEqual({ hash: "shared" });
    await second.return();
  });
});
