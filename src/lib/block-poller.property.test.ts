import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { pollLatestBlock } from "./block-poller.js";

/** Reference model: yields every element that differs from the previous yield. */
function dedupe(hashes: string[]): string[] {
  const out: string[] = [];
  for (const h of hashes) if (out.at(-1) !== h) out.push(h);
  return out;
}

describe("pollLatestBlock properties", () => {
  test("matches the dedupe model for any successful hash sequence", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.constantFrom("a", "b", "c"), { maxLength: 50 }), async (hashes) => {
        let i = 0;
        const trace = [...hashes, "end"];
        const gen = pollLatestBlock({
          fetchBlock: async () => {
            if (i === trace.length) throw new Error("trace exhausted");
            return { hash: trace[i++] };
          },
          sleep: () => Promise.resolve(),
          maxConsecutiveFailures: 0,
        });
        const got: string[] = [];
        for await (const { hash } of gen) {
          if (hash === "end") break;
          got.push(hash);
        }
        expect(i).toBe(trace.length);
        expect(got).toEqual(dedupe(hashes));
      }),
      { examples: [[["a", "a"]], [["a", "a", "a"]], [[]]] },
    );
  });

  test("throws iff some failure run is longer than the limit", async () => {
    // Each step: true = success with a fresh hash, false = failure.
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.boolean(), { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 0, max: 5 }),
        async (steps, limit) => {
          let i = 0;
          let run = 0;
          let longest = 0;
          for (const ok of steps) {
            run = ok ? 0 : run + 1;
            longest = Math.max(longest, run);
          }
          const gen = pollLatestBlock({
            fetchBlock: async () => {
              if (i === steps.length) return { hash: "end" };
              const step = steps[i++];
              if (!step) throw new Error("fail");
              return { hash: String(i) };
            },
            sleep: () => Promise.resolve(),
            maxConsecutiveFailures: limit,
            onError: () => {},
          });
          let failed = false;
          try {
            for await (const { hash } of gen) if (hash === "end") break;
          } catch {
            failed = true;
          }
          expect(failed).toBe(longest > limit);
        },
      ),
    );
  });
});
