import { afterEach, describe, expect, test, vi } from "vitest";
import { pollLatestBlock } from "./block-poller.js";

type Step = { hash: string } | { reject: unknown };

const head = (hash: string): Step => ({ hash });
const down = (reject: unknown = "rpc down"): Step => ({ reject });
const noSleep = () => Promise.resolve();

/** Replays `steps` in order. Reading past the end is a test bug, so it says so. */
function replay(steps: Step[]) {
  let i = 0;
  return vi.fn(async (): Promise<{ hash: string }> => {
    const step = steps[i++];
    if (step === undefined) throw new Error("replay exhausted");
    if ("reject" in step) throw step.reject;
    return { hash: step.hash };
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("pollLatestBlock cancellation", () => {
  test("return wakes a pending next after repeated identical heads and clears the timer", async () => {
    vi.useFakeTimers();
    const fetchBlock = vi.fn(async () => ({ hash: "a" }));
    const gen = pollLatestBlock({ fetchBlock });
    expect((await gen.next()).value).toEqual({ hash: "a" });
    const pending = gen.next();
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchBlock).toHaveBeenCalledTimes(4);
    await gen.return();
    expect(await pending).toEqual({ done: true, value: undefined });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchBlock).toHaveBeenCalledTimes(4);
  });

  test("return interrupts a custom sleep that never resolves", async () => {
    const fetchBlock = vi.fn(async () => ({ hash: "a" }));
    const gen = pollLatestBlock({ fetchBlock, sleep: () => new Promise<void>(() => {}) });
    await gen.next();
    const pending = gen.next();
    await gen.return();
    expect((await pending).done).toBe(true);
    expect(fetchBlock).toHaveBeenCalledTimes(1);
  });
});

describe("pollLatestBlock failure budget", () => {
  test("an unchanged head still counts as a healthy poll and resets the budget", async () => {
    // Slots are 12s apart, so most successful polls return the head already seen.
    const gen = pollLatestBlock({
      fetchBlock: replay([head("a"), down(), down(), head("a"), down(), down(), head("b")]),
      sleep: noSleep,
      maxConsecutiveFailures: 2,
      onError: () => {},
    });
    expect(await gen.next()).toEqual({ done: false, value: { hash: "a" } });
    expect(await gen.next()).toEqual({ done: false, value: { hash: "b" } });
  });

  test("the default budget survives ten failures in a row", async () => {
    const onError = vi.fn();
    const gen = pollLatestBlock({
      fetchBlock: replay([...Array.from({ length: 10 }, () => down()), head("a")]),
      sleep: noSleep,
      onError,
    });
    expect(await gen.next()).toEqual({ done: false, value: { hash: "a" } });
    expect(onError).toHaveBeenCalledTimes(10);
  });

  test("the eleventh failure ends the poll with the last Rust error as its cause", async () => {
    const errors = Array.from({ length: 11 }, (_, i) => `Client not started (${i + 1})`);
    const fetchBlock = replay(errors.map((message) => down(message)));
    const sleep = vi.fn(noSleep);
    const onError = vi.fn();
    const gen = pollLatestBlock({ fetchBlock, sleep, onError });

    // Tauri rejects with the plain string returned by the Rust command.
    await expect(gen.next()).rejects.toMatchObject({
      message: expect.stringContaining("11 times in a row"),
      cause: "Client not started (11)",
    });
    // The terminal error is thrown, not also reported as a tolerated one.
    expect(onError.mock.calls.map(([error]) => error)).toEqual(errors.slice(0, 10));

    // The poll is over: no further fetch or wait happens.
    expect(await gen.next()).toEqual({ done: true, value: undefined });
    expect(fetchBlock).toHaveBeenCalledTimes(11);
    expect(sleep).toHaveBeenCalledTimes(10);
  });
});

describe("pollLatestBlock pacing and defaults", () => {
  test("waits after failed and unchanged polls, and never before the first fetch", async () => {
    const events: string[] = [];
    const next = replay([down(), head("a"), head("a"), head("b")]);
    const gen = pollLatestBlock({
      fetchBlock: () => {
        events.push("fetch");
        return next();
      },
      sleep: async (ms) => {
        events.push(`sleep ${ms}`);
      },
      onError: (error) => {
        events.push(`error ${String(error)}`);
      },
      intervalMs: 250,
    });
    await gen.next();
    expect(events).toEqual(["fetch", "error rpc down", "sleep 250", "fetch"]);
    await gen.next();
    expect(events.slice(4)).toEqual(["sleep 250", "fetch", "sleep 250", "fetch"]);
  });

  test("waits one second between polls when no sleep is injected", async () => {
    vi.useFakeTimers();
    const fetchBlock = replay([head("a"), head("b")]);
    const gen = pollLatestBlock({ fetchBlock });
    await gen.next();
    const second = gen.next();
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchBlock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await second).toEqual({ done: false, value: { hash: "b" } });
  });

  test("logs a tolerated failure when no onError is given", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const gen = pollLatestBlock({ fetchBlock: replay([down("rpc down"), head("a")]), sleep: noSleep });
    await gen.next();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.any(String), "rpc down");
  });
});
