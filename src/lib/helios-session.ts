import { validateHeliosParams, type HeliosParams } from "./helios-config.js";
import type { Block, RustBridge } from "./rust-bridge.js";

interface SessionState {
  loading: boolean;
  statusMsg: string;
  latestBlock: Block | null;
}

/** One page owns at most one pending start and one live block consumer. */
export function createHeliosSession(
  bridge: Pick<RustBridge, "start" | "getLatestBlock">,
  state: SessionState,
) {
  type Poll = ReturnType<RustBridge["getLatestBlock"]>;
  let active: Poll | undefined;
  let destroyed = false;

  async function consume(poll: Poll) {
    try {
      for await (const block of poll) {
        if (active !== poll) return;
        state.latestBlock = block;
      }
    } catch (error) {
      if (active === poll) {
        state.statusMsg = "Polling stopped: " + (error instanceof Error ? error.message : error);
      }
    } finally {
      if (active === poll) active = undefined;
    }
  }

  async function start(input: HeliosParams) {
    if (destroyed || state.loading) return;
    const validation = validateHeliosParams(input);
    if (!validation.ok) {
      state.statusMsg = validation.errors.join(". ");
      return;
    }

    state.loading = true;
    state.statusMsg = "";
    try {
      // Rust keeps serving the previous client until its replacement syncs.
      await bridge.start(validation.params);
      if (destroyed) return;

      const previous = active;
      active = undefined;
      state.latestBlock = null;
      if (previous) await previous.return();
      if (destroyed) return;

      active = bridge.getLatestBlock();
      state.statusMsg = "Helios started successfully.";
      void consume(active);
    } catch (error) {
      if (!destroyed) state.statusMsg = "Error starting Helios: " + error;
    } finally {
      if (!destroyed) state.loading = false;
    }
  }

  function destroy() {
    destroyed = true;
    const previous = active;
    active = undefined;
    void previous?.return();
  }

  return { start, destroy };
}
