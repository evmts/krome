// See solidity.d.ts: svelte-check does not load the Tevm TS plugin.
declare module "*/GrantVault.s.sol" {
  export const GrantVault: any;
}
