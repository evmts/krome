import { describe, expect, test } from "vitest";
import { pollLatestBlock } from "./block-poller.js";

/**
 * Explicit-state model of `pollLatestBlock`, checked exhaustively and then
 * compared with the production generator.
 *
 * Bounds: two hashes plus failure, limits 0..3, traces of up to 7 polls. The
 * model's state space is finite and fully enumerated. Conformance is bounded:
 * it says nothing about longer traces unless the generator's state is only
 * (last hash, failure count), as it is in the current source.
 */
const INPUTS = ["a", "b", "!"] as const; // "!" is a rejected fetch
type Input = (typeof INPUTS)[number];
type State = { last: string; failures: number; done: boolean };
type Step = { next: State; actions: string[] };
type Machine = (state: State, input: Input, limit: number) => Step;

const LIMITS = [0, 1, 2, 3];
const MAX_POLLS = 7;
const START: State = { last: "", failures: 0, done: false };
const key = (value: unknown) => JSON.stringify(value);

const model: Machine = (state, input, limit) => {
  if (input === "!") {
    const failures = state.failures + 1;
    const done = failures > limit;
    return {
      next: { ...state, failures, done },
      actions: done ? [`throw:${failures}`] : ["error", "sleep"],
    };
  }
  return {
    next: { last: input, failures: 0, done: false },
    actions: input === state.last ? ["sleep"] : [`yield:${input}`, "sleep"],
  };
};

/** Every state reachable from START, with every transition out of a live state. */
function explore(machine: Machine, limit: number) {
  const states = new Map([[key(START), START]]);
  const edges: Array<{ from: State; input: Input } & Step> = [];
  for (const from of states.values()) {
    if (from.done) continue;
    for (const input of INPUTS) {
      const step = machine(from, input, limit);
      edges.push({ from, input, ...step });
      states.set(key(step.next), step.next);
    }
  }
  return { states: [...states.values()], edges };
}

function predict(machine: Machine, trace: readonly Input[], limit: number) {
  let state = START;
  let polls = 0;
  const log: string[] = [];
  const visited: string[] = [];
  for (const input of trace) {
    if (state.done) break;
    visited.push(key([state, input]));
    const step = machine(state, input, limit);
    log.push(...step.actions);
    state = step.next;
    polls++;
  }
  return { log, polls, visited };
}

/** Runs production on `trace`; a unique sentinel block ends surviving polls. */
async function observe(trace: readonly Input[], limit: number) {
  const log: string[] = [];
  let polls = 0;
  let lastError: unknown;
  const gen = pollLatestBlock({
    fetchBlock: async () => {
      if (polls === trace.length) return { hash: "end" };
      const input = trace[polls++];
      if (input === "!") throw (lastError = new Error(`poll ${polls}`));
      return { hash: input };
    },
    sleep: async () => void log.push("sleep"),
    maxConsecutiveFailures: limit,
    onError: (error) => void log.push(error === lastError ? "error" : "wrong error"),
  });
  try {
    for await (const { hash } of gen) {
      if (hash === "end") break;
      log.push(`yield:${hash}`);
    }
  } catch (error) {
    const { message, cause } = error as Error;
    log.push(cause === lastError ? `throw:${/\d+/.exec(message)?.[0]}` : "wrong cause");
  }
  return { log, polls };
}

function* traces(length: number): Generator<Input[]> {
  if (length === 0) return yield [];
  for (const head of traces(length - 1)) for (const input of INPUTS) yield [...head, input];
}

/** Shortest trace on which two machines act differently (breadth-first). */
function counterexample(left: Machine, right: Machine, limit: number): Input[] | undefined {
  const queue = [{ l: START, r: START, trace: [] as Input[] }];
  const seen = new Set([key([START, START])]);
  for (const { l, r, trace } of queue) {
    for (const input of INPUTS) {
      const [a, b] = [left(l, input, limit), right(r, input, limit)];
      if (key(a.actions) !== key(b.actions)) return [...trace, input];
      const id = key([a.next, b.next]);
      if (a.next.done || seen.has(id)) continue;
      seen.add(id);
      queue.push({ l: a.next, r: b.next, trace: [...trace, input] });
    }
  }
  return undefined;
}

const invalid: Array<{ name: string; machine: Machine; trace: string }> = [
  {
    name: "a duplicate head leaves the failure count unchanged",
    machine: (s, input, limit) => {
      const step = model(s, input, limit);
      return input === s.last ? { ...step, next: { ...step.next, failures: s.failures } } : step;
    },
    trace: "a!a!",
  },
  {
    name: "a failure forgets the last hash",
    machine: (s, input, limit) => {
      const step = model(s, input, limit);
      return input === "!" ? { ...step, next: { ...step.next, last: "" } } : step;
    },
    trace: "a!a",
  },
];

describe("pollLatestBlock state machine", () => {
  test.each(LIMITS)("model invariants hold in every reachable state, limit %i", (limit) => {
    const { states, edges } = explore(model, limit);
    expect(states).toHaveLength(3 * (limit + 2));
    for (const s of states) expect(s.done).toBe(s.failures === limit + 1);
    for (const { from, input, next, actions } of edges) {
      expect(actions.some((a) => a.startsWith("yield"))).toBe(input !== "!" && input !== from.last);
      expect(next.last).toBe(input === "!" ? from.last : input);
      expect(next.failures).toBe(input === "!" ? from.failures + 1 : 0);
      expect(actions.includes("sleep")).toBe(!next.done);
    }
  });

  test.each(LIMITS)("production matches the model on every bounded trace, limit %i", async (limit) => {
    const covered = new Set<string>();
    for (const trace of traces(MAX_POLLS)) {
      const { log, polls, visited } = predict(model, trace, limit);
      const actual = await observe(trace, limit);
      if (key(actual) !== key({ log, polls })) {
        expect(actual, `trace ${trace.join("")}`).toEqual({ log, polls });
      }
      for (const edge of visited) covered.add(edge);
    }
    expect(covered.size).toBe(explore(model, limit).edges.length);
  });

  test.each(invalid)("rejects an invalid transition: $name", async ({ machine, trace }) => {
    const found = counterexample(model, machine, 1);
    expect(found?.join("")).toBe(trace);
    const { log } = await observe(found!, 1);
    expect(log).toEqual(predict(model, found!, 1).log);
    expect(log).not.toEqual(predict(machine, found!, 1).log);
  });
});
