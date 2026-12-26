import { pollLatestBlock } from "../src/lib/block-poller.js";

export async function pollWorkload() {
  let fetches = 0;
  let emitted = 0;
  const poll = pollLatestBlock({
    fetchBlock: async () => ({ hash: String(fetches++ >> 1) }),
    sleep: async () => {
      // The final duplicate is suppressed, so the consumer can't stop on it.
      if (fetches === 1000) void poll.return();
    },
  });
  for await (const _ of poll) emitted++;
  return { fetches, emitted };
}
