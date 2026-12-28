/**
 * Best improvement on the current stack: the unmodified production generator,
 * given a fetch that cannot hang and a sleep that can be interrupted.
 */
import { pollLatestBlock } from "../../../src/lib/block-poller.ts";
import { realClock, type LiveOptions, type View } from "./types.ts";

export function startImprovedPoll<T extends { hash: string }>(options: LiveOptions<T>): () => void {
  const { fetchBlock, onView, intervalMs = 1000, deadlineMs = 5000, clock = realClock } = options;
  const view: View<T> = { block: null, live: false, phase: "running" };
  let stopped = false;
  let interrupt = () => {};
  const show = (change: Partial<View<T>>) => {
    if (stopped) return;
    Object.assign(view, change);
    onView({ ...view });
  };

  /** Settles with `work`, or rejects on the deadline or on stop. */
  const bounded = (work: Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const disarm = clock.timer(deadlineMs, () => reject(new Error("reply deadline passed")));
      interrupt = () => { disarm(); reject(new Error("stopped")); };
      work.then(resolve, reject).finally(disarm);
    });

  const poll = pollLatestBlock<T>({
    intervalMs,
    fetchBlock: async () => {
      const block = await bounded(fetchBlock());
      // The generator stays silent on an unchanged head, so recovery is reported here.
      if (!view.live && view.block?.hash === block.hash) show({ live: true });
      return block;
    },
    sleep: (ms) =>
      new Promise((resolve, reject) => {
        if (stopped) return reject(new Error("stopped"));
        const disarm = clock.timer(ms, resolve);
        interrupt = () => { disarm(); reject(new Error("stopped")); };
      }),
    onError: () => { if (view.live) show({ live: false }); },
  });

  (async () => {
    try {
      for await (const block of poll) show({ block, live: true });
    } catch {
      show({ live: false, phase: "failed" });
    }
  })();

  return () => {
    if (stopped || view.phase !== "running") return;
    show({ live: false, phase: "stopped" });
    stopped = true;
    interrupt();
  };
}
