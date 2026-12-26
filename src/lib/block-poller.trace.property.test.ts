import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { pollLatestBlock } from "./block-poller.js";

/** One poll: a string is a fetched head hash, `null` is a rejected fetch. */
type Step = string | null;
type Trace = { events: string[]; fatalStep: number | undefined };

/**
 * Declarative oracle. Unlike the implementation it keeps no counter or last
 * hash: each step is judged only by looking back at the script.
 */
function expectedTrace(steps: Step[], limit: number, intervalMs: number): Trace {
  const events: string[] = [];
  for (const [i, step] of steps.entries()) {
    if (step === null) {
      const window = steps.slice(Math.max(0, i - limit), i + 1);
      if (window.length === limit + 1 && window.every((s) => s === null)) {
        return { events, fatalStep: i };
      }
      events.push(`error:${i}`);
    } else {
      const previous = steps.slice(0, i).filter((s) => s !== null).at(-1);
      if (previous !== step) events.push(`yield:${i}:${step}`);
    }
    events.push(`sleep:${intervalMs}`);
  }
  return { events, fatalStep: undefined };
}

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.constantFrom("a", "b", ""),
  fc.constant(null),
);

// Replay a failure with the seed and path that fast-check prints:
// KROME_FUZZ_SEED=<seed> KROME_FUZZ_PATH=<path> pnpm exec vitest run src/lib/block-poller.trace
const numRuns = Number(process.env.KROME_FUZZ_RUNS ?? 1000);
const seed = Number(process.env.KROME_FUZZ_SEED ?? 50214);
const path = process.env.KROME_FUZZ_PATH;

describe("pollLatestBlock trace properties", () => {
  test("yields, reported errors, sleeps and the fatal error match the script", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(step, { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 5000 }),
        async (steps, limit, intervalMs) => {
          const errors = steps.map((_, i) => new Error(`step ${i}`));
          const stop = new Error("script exhausted");
          const events: string[] = [];
          let calls = 0;
          const generator = pollLatestBlock({
            fetchBlock: async () => {
              const i = calls++;
              const hash = steps[i];
              if (hash === undefined) throw stop;
              if (hash === null) throw errors[i];
              return { hash, i };
            },
            // Rejecting here ends the endless poll without looking like a failed fetch.
            sleep: async (ms) => {
              events.push(`sleep:${ms}`);
              if (calls >= steps.length) throw stop;
            },
            intervalMs,
            maxConsecutiveFailures: limit,
            onError: (error) => events.push(`error:${errors.indexOf(error as Error)}`),
          });

          let thrown: unknown;
          try {
            for await (const block of generator) events.push(`yield:${block.i}:${block.hash}`);
          } catch (error) {
            thrown = error;
          }

          const expected = expectedTrace(steps, limit, intervalMs);
          expect(events).toEqual(expected.events);
          if (expected.fatalStep === undefined) {
            expect(thrown).toBe(stop);
          } else {
            expect(calls).toBe(expected.fatalStep + 1);
            expect((thrown as Error).cause).toBe(errors[expected.fatalStep]);
            expect((thrown as Error).message).toContain(`${limit + 1} times in a row`);
          }
        },
      ),
      {
        numRuns,
        seed,
        path,
        // Minimized cases: counter reset, exact limit, dedupe across a failure, A-B-A reorg.
        // Keep examples during replay because fast-check includes them in path indices.
        examples: [
          [[null, "a", null], 1, 0],
          [[null], 0, 0],
          [["a", null, "a"], 1, 0],
          [["a", "b", "a"], 0, 0],
        ],
      },
    );
  });
});
