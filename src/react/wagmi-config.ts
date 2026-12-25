import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { http } from "viem";
import { base, mainnet, optimism } from "wagmi/chains";

/**
 * Wallet configuration for RainbowKit. Every chain needs its own transport:
 * wagmi throws when a wallet is on a listed chain that has none.
 */
export function createWagmiConfig(options: { projectId: string; mainnetRpcUrl: string }) {
  return getDefaultConfig({
    appName: "Krome",
    projectId: options.projectId,
    chains: [mainnet, optimism, base],
    ssr: false,
    appDescription: "A svelte/tauri based framework",
    transports: {
      [mainnet.id]: http(options.mainnetRpcUrl),
      [optimism.id]: http(),
      [base.id]: http(),
    },
  });
}
