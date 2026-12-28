<script lang="ts">
  import { onDestroy } from "svelte";
  import { RustBridge, type Block } from "../lib/rust-bridge.js";
  import { DEFAULT_CONSENSUS_RPC, validateHeliosParams } from "../lib/helios-config.js";
  import BlockTable from "../components/BlockTable.svelte";
  import ReactWrapper from "../react/ReactWrapper.svelte";
  import { RainbowKitButton } from "../react/RainbowKitWrapper";
  import { createWagmiConfig } from "../react/wagmi-config";
  import { createElement } from "react";
  import { QueryClient } from "@tanstack/react-query";

  // WalletConnect Cloud project ID. Replace it with your own for production:
  // https://cloud.reown.com
  const WALLETCONNECT_PROJECT_ID = "898f836c53a18d0661340823973f0cb4";

  const appState = $state({
    rpcUrl: "https://ethereum-rpc.publicnode.com",
    consensusRpc: DEFAULT_CONSENSUS_RPC,
    chainId: 1,
    statusMsg: "",
    latestBlock: null as Block | null,
    loading: false,
  });

  const wagmiConfig = createWagmiConfig({
    projectId: WALLETCONNECT_PROJECT_ID,
    mainnetRpcUrl: appState.rpcUrl,
  });
  // RainbowKit/wagmi are React libraries and need React Query's client.
  const reactQueryClient = new QueryClient();

  const rustBridge = RustBridge.getInstance();

  let polling: AbortController | undefined;
  let destroyed = false;

  async function pollBlocks(signal: AbortSignal) {
    try {
      for await (const block of rustBridge.getLatestBlock({ signal })) {
        appState.latestBlock = block;
      }
    } catch (e) {
      appState.statusMsg = "Polling stopped: " + (e as Error).message;
    }
  }

  async function onsubmit(event: Event) {
    event.preventDefault();
    // The button is only disabled after Svelte re-renders, so a second submit
    // in the same tick would start another Helios client.
    if (appState.loading) return;

    const validation = validateHeliosParams({
      rpcUrl: appState.rpcUrl,
      consensusRpc: appState.consensusRpc,
      chainId: Number(appState.chainId),
    });
    if (!validation.ok) {
      appState.statusMsg = validation.errors.join(". ");
      return;
    }

    appState.loading = true;
    appState.statusMsg = "";

    try {
      await rustBridge.start(validation.params);
      appState.statusMsg = "Helios started successfully.";
    } catch (e) {
      appState.statusMsg = "Error starting Helios: " + e;
      return;
    } finally {
      appState.loading = false;
    }

    if (destroyed) return;
    // Rust keeps the previous client running until the new one has synced, so
    // the previous poll only stops here, not on invalid input or a failed start.
    polling?.abort();
    appState.latestBlock = null;
    polling = new AbortController();
    void pollBlocks(polling.signal);
  }

  onDestroy(() => {
    destroyed = true;
    polling?.abort();
  });
</script>

<main class="container">
  <h1>Helios with Svelte Runes</h1>

  <div class="rainbow-wrapper">
    <ReactWrapper
      element={createElement(RainbowKitButton, {
        config: wagmiConfig,
        queryClient: reactQueryClient,
      })}
    />
  </div>

  <form {onsubmit} aria-busy={appState.loading}>
    <div>
      <label for="rpcUrl">RPC URL:</label>
      <input
        id="rpcUrl"
        type="text"
        placeholder="Enter RPC URL..."
        bind:value={appState.rpcUrl}
      />
    </div>
    <div>
      <label for="consensusRpc">Consensus RPC:</label>
      <input
        id="consensusRpc"
        type="text"
        placeholder="Enter Consensus RPC..."
        bind:value={appState.consensusRpc}
      />
    </div>
    <div>
      <label for="chainId">Chain ID:</label>
      <input
        id="chainId"
        type="number"
        placeholder="Enter Chain ID..."
        bind:value={appState.chainId}
      />
    </div>
    <button type="submit" disabled={appState.loading}>
      {appState.loading
        ? "Starting Helios..."
        : "Start Helios and Get Latest Block"}
    </button>
  </form>

  {#if appState.loading}
    <p>Loading Helios, please wait...</p>
  {/if}

  <p role="status" data-testid="status">{appState.statusMsg}</p>
  <BlockTable block={appState.latestBlock ?? {}} />
</main>

<style>
  :global(body) {
    margin: 0;
    background: #f6f9fb;
    color: #102e40;
    font-family: system-ui, sans-serif;
  }
  .container {
    --edge: #d1dfe7;
    --accent: #006778;
    max-width: 70rem;
    padding: clamp(1rem, 4vw, 3rem);
    margin: auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 1rem;
  }
  h1 { font-size: clamp(1.5rem, 3vw, 2rem); letter-spacing: -0.035em; margin: 0; }
  .rainbow-wrapper { justify-self: end; }
  form, p { grid-column: 1 / -1; }
  form {
    padding: clamp(1rem, 3vw, 1.5rem);
    display: grid;
    gap: 1rem;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 7rem;
    background: white;
    border: 1px solid var(--edge);
    border-radius: 1rem;
    box-shadow: 0 3px 10px #102e4008;
  }
  label { display: block; font-weight: 600; font-size: .875rem; margin-bottom: .4rem; }
  input, button {
    box-sizing: border-box;
    min-height: 44px;
    font: inherit;
    padding: .65rem .8rem;
    border-radius: .5rem;
  }
  input { width: 100%; color: inherit; border: 1px solid #8097a6; }
  button {
    grid-column: 1 / -1;
    justify-self: start;
    border: none;
    background: var(--accent);
    color: white;
    font-weight: 600;
    cursor: pointer;
  }
  button:enabled:hover { background: #004b5c; }
  button:disabled { background: #536775; cursor: progress; }
  :is(input, button):focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
  p { margin: 0; overflow-wrap: anywhere; }
  p:empty { margin-block: -.5rem; }
  @media (prefers-reduced-motion: no-preference) {
    button { transition: background-color 150ms; }
  }
  @media (max-width: 44rem) {
    .container, form { grid-template-columns: minmax(0, 1fr); }
    .rainbow-wrapper { justify-self: start; }
    button { justify-self: stretch; }
  }
</style>
