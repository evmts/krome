<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { previewClaim, utc, type ClaimPreview } from "../../claim/claim-preview.js";
  import { createDemoChain, GRANT } from "../../claim/demo-chain.js";
  import { RustBridge, type Block } from "../../lib/rust-bridge.js";
  import type { ContractCall, ExecutionRpc } from "../../lib/verified-preview.js";

  let rpcs = $state.raw<ExecutionRpc[]>([]);
  let claimCall = $state.raw<ContractCall>();
  let selected = $state(0);
  let head = $state.raw<Block>();
  let preview = $state.raw<ClaimPreview>();
  let problem = $state("");
  let sent = $state(false);
  let attempt = $state(0);

  let demo: Awaited<ReturnType<typeof createDemoChain>>;
  let stuckAt: bigint | undefined;
  const polling = new AbortController();

  onMount(async () => {
    try {
      // To go live, replace the following demo setup. See the krome-examples README.
      demo = await createDemoChain();
      if (polling.signal.aborted) return;
      claimCall = demo.claimCall;
      rpcs = [demo.rpc("rpc-a.example", () => stuckAt), demo.rpc("rpc-b.example")];
      const bridge = new RustBridge(demo.invoke);
      await bridge.start({ rpcUrl: "https://rpc-a.example/eth", chainId: 1 });

      for await (const block of bridge.getLatestBlock({ signal: polling.signal })) {
        head = block;
        sent = false;
      }
    } catch (e) {
      if (polling.signal.aborted) return;
      // Without a verified head there is nothing to preview. Tauri rejects with strings.
      head = undefined;
      preview = undefined;
      problem = e instanceof Error ? e.message : String(e);
    }
  });
  onDestroy(() => {
    polling.abort();
  });

  // A new head or RPC makes the old answer wrong, so clear it before asking again.
  $effect(() => {
    attempt; // "Try again" reruns this
    const rpc = rpcs[selected];
    if (!head || !rpc || !claimCall) return;
    let current = true;
    preview = undefined;
    problem = "";
    previewClaim({ head, rpc, from: GRANT.contributor, call: claimCall }).then(
      (result) => {
        if (current) preview = result;
      },
      (e: Error) => {
        if (current) problem = e.message;
      },
    );
    return () => {
      current = false;
    };
  });

  async function claim() {
    sent = true;
    stuckAt = BigInt(head!.number);
    await demo.sendClaim();
  }
</script>

<main>
  <h1>Claim your grant</h1>
  <p data-testid="head">
    {head ? `Verified block ${BigInt(head.number)}, ${utc(BigInt(head.timestamp))}` : "Waiting for Helios"}
  </p>

  <label>
    Execution RPC
    <select bind:value={selected}>
      {#each rpcs as rpc, index}
        <option value={index}>{rpc.name}</option>
      {/each}
    </select>
  </label>

  {#if problem}
    <p role="alert">{problem}</p>
    {#if head}<button onclick={() => attempt++}>Try again</button>{/if}
  {:else}
    <p role="status">{sent ? "Claim sent. Waiting for the next block." : (preview?.text ?? "Checking the claim")}</p>
  {/if}
  <button onclick={claim} disabled={!preview?.canClaim || sent}>Claim</button>

  <hr />
  <p>Demo data. After you claim, rpc-a.example stops following the chain.</p>
  <button onclick={() => demo.mineBlock()} disabled={!head}>Mine next block</button>
</main>

<style>
  main { max-width: 36rem; margin: auto; padding: 2rem 1rem; display: grid; gap: 1rem; justify-items: start; }
  h1, p { margin: 0; }
  hr { width: 100%; }
  [role="alert"] { color: #a11212; }
  button, select { font: inherit; min-height: 2.75rem; padding: 0 1rem; }
</style>
