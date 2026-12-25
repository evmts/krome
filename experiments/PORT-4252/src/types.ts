/** What the UI may claim about the block it shows. */
export interface View<T> {
  block: T | null;
  /** True only while the most recent attempt succeeded. */
  live: boolean;
  phase: "running" | "stopped" | "failed";
}

export interface Clock {
  /** Runs `fn` after `ms`. Returns a function that cancels it. */
  timer(ms: number, fn: () => void): () => void;
}

export interface LiveOptions<T extends { hash: string }> {
  fetchBlock: () => Promise<T>;
  onView: (view: View<T>) => void;
  intervalMs?: number;
  /** Longest wait for one reply before it counts as a failure. */
  deadlineMs?: number;
  clock?: Clock;
}

export const realClock: Clock = {
  timer(ms, fn) {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};
