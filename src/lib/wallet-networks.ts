import { http } from "viem";
import { base, mainnet, optimism } from "viem/chains";

// The Helios form configures the native light client independently.
export const walletNetworks = {
  chains: [mainnet, optimism, base] as const,
  transports: {
    [mainnet.id]: http("https://rpc.ankr.com/eth"),
    [optimism.id]: http(),
    [base.id]: http(),
  },
};
