/**
 * Shape of the block returned by the Rust `get_latest_block` command.
 * Helios serializes more fields; these are the ones the UI relies on.
 */
export interface Block {
  number: string;
  hash: string;
  parentHash: string;
  timestamp: string;
  [field: string]: unknown;
}

export interface PollOptions<T extends { hash: string }> {
  /** Fetches the current head block. Rejections count as failures. */
  fetchBlock: () => Promise<T>;
  /** Waits between polls. Injected so tests and benchmarks run without timers. */
  sleep?: (ms: number) => Promise<void>;
  /** Delay between polls in milliseconds. Defaults to 1000. */
  intervalMs?: number;
  /** Consecutive failures tolerated before the generator throws. Defaults to 10. */
  maxConsecutiveFailures?: number;
  /** Called with every fetch error that does not end the poll. */
  onError?: (error: unknown) => void;
}

export const DEFAULT_POLL_INTERVAL_MS = 1000;
export const DEFAULT_MAX_CONSECUTIVE_FAILURES = 10;

/**
 * Polls `fetchBlock` forever and yields each block whose hash differs from the
 * previously yielded block. A successful fetch resets the failure counter.
 * Throws after more than `maxConsecutiveFailures` failures in a row.
 * `return()` interrupts even a pending next(). An IPC already sent can still
 * finish on the native side, but its result will be ignored.
 */
export function pollLatestBlock<T extends { hash: string }>(
  options: PollOptions<T>,
): AsyncGenerator<T, void, unknown> {
  const {
    fetchBlock,
    sleep,
    intervalMs = DEFAULT_POLL_INTERVAL_MS,
    maxConsecutiveFailures = DEFAULT_MAX_CONSECUTIVE_FAILURES,
    onError = (error) => console.error("Failed to get latest block:", error),
  } = options;

  const cancelled = Symbol("cancelled");
  let stopped = false;
  let interrupt: (() => void) | undefined;

  // An async generator serializes requests, so only one wait can be active.
  // Keep a single interrupt handler instead of accumulating promise races.
  function waitFor<U>(start: () => Promise<U>) {
    return new Promise<U | typeof cancelled>((resolve, reject) => {
      interrupt = () => resolve(cancelled);
      start().then(resolve, reject);
    });
  }

  function pause() {
    if (sleep) return waitFor(() => sleep(intervalMs));
    return new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, intervalMs);
      interrupt = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async function* poll(): AsyncGenerator<T, void, unknown> {
    let lastHash: string | undefined;
    let failures = 0;
    while (!stopped) {
      try {
        const block = await waitFor(fetchBlock);
        if (stopped || block === cancelled) return;
        failures = 0;
        if (block.hash !== lastHash) {
          lastHash = block.hash;
          yield block;
        }
      } catch (error) {
        if (stopped) return;
        failures++;
        if (failures > maxConsecutiveFailures) {
          throw new Error(
            `Failed to get block ${failures} times in a row. Is Helios started and healthy?`,
            { cause: error },
          );
        }
        onError(error);
      }
      if (!stopped) await pause();
    }
  }

  // Native return() alone queues behind next(), which can loop forever on
  // duplicate heads. Wake it synchronously before queuing generator cleanup.
  const iterator = poll();
  const finish = iterator.return.bind(iterator);
  iterator.return = (value) => {
    stopped = true;
    interrupt?.();
    interrupt = undefined;
    return finish(value);
  };
  return iterator;
}
