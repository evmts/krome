/**
 * Runs the decision table exported from lean/Live/Model.lean. Every choice about
 * phase, failure count, liveness and emission is a table lookup; this file only
 * compares tickets and hashes and owns the timers.
 */
import { realClock, type LiveOptions, type View } from "./types.ts";

export interface Table {
  limit: number;
  /** [phase, failures, live, emit] */
  cells: number[][];
}

const FETCHING = 0, WAITING = 1, STOPPED = 2, FAILED = 3;
export const SAME = 0, CHANGED = 1, ERROR = 2, WAKE = 3, CANCEL = 4, STALE = 5;

export interface State {
  phase: number;
  failures: number;
  live: number;
  ticket: number;
  shown: string | undefined;
}

export const initial = (): State =>
  ({ phase: FETCHING, failures: 0, live: 0, ticket: 0, shown: undefined });

export const cellIndex = (table: Table, s: State, cls: number) =>
  ((s.phase * (table.limit + 2) + s.failures) * 2 + s.live) * 6 + cls;

/** `ticket` is undefined for cancel; `hash` is present only for a reply. */
export function reduce(table: Table, s: State, cls: number, ticket?: number, hash?: string) {
  if (ticket !== undefined && ticket !== s.ticket) cls = STALE;
  else if (hash !== undefined) cls = hash === s.shown ? SAME : CHANGED;
  const [phase, failures, live, emit] = table.cells[cellIndex(table, s, cls)];
  const next: State = {
    phase, failures, live,
    ticket: s.phase === WAITING && phase === FETCHING ? s.ticket + 1 : s.ticket,
    shown: emit ? hash : s.shown,
  };
  return { next, emit: emit === 1 };
}

export function startLivePoll<T extends { hash: string }>(table: Table, options: LiveOptions<T>): () => void {
  const { fetchBlock, onView, intervalMs = 1000, deadlineMs = 5000, clock = realClock } = options;
  let state = initial();
  let block: T | null = null;
  let disarm = () => {};

  function dispatch(cls: number, ticket?: number, reply?: T) {
    const before = state;
    const { next, emit } = reduce(table, state, cls, ticket, reply?.hash);
    state = next;
    if (emit) block = reply!;
    if (next.phase !== before.phase) {
      disarm();
      disarm = () => {};
      if (next.phase === WAITING) disarm = clock.timer(intervalMs, () => dispatch(WAKE, next.ticket));
      if (next.phase === FETCHING) request();
    }
    if (emit || next.live !== before.live || next.phase >= STOPPED && before.phase < STOPPED) {
      const view: View<T> = {
        block, live: next.live === 1,
        phase: next.phase === FAILED ? "failed" : next.phase === STOPPED ? "stopped" : "running",
      };
      onView(view);
    }
  }

  function request() {
    const { ticket } = state;
    disarm = clock.timer(deadlineMs, () => dispatch(ERROR, ticket));
    // A synchronous throw from fetchBlock must count as a failure too.
    new Promise<T>((resolve) => resolve(fetchBlock()))
      .then((reply) => dispatch(CHANGED, ticket, reply), () => dispatch(ERROR, ticket));
  }

  request();
  return () => dispatch(CANCEL);
}
