import type { Chain, Hex } from 'viem'
import * as chains from 'viem/chains'
import { deployBankV1 } from './deploy.js'

// Anvil's public development account is only the default on the Foundry chain.
const ANVIL_KEY_0 = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'
const id = process.env.CHAIN_ID ?? String(chains.foundry.id)
if (!/^[1-9]\d*$/.test(id)) throw new Error(`Unknown CHAIN_ID: ${id}`)
const chain = id === String(chains.foundry.id)
  ? chains.foundry
  : (Object.values(chains) as Chain[]).find(candidate => String(candidate.id) === id)
if (!chain) throw new Error(`Unknown CHAIN_ID: ${id}`)

const local = chain.id === chains.foundry.id
const rpcUrl = process.env.RPC_URL ?? (local ? 'http://127.0.0.1:8545' : undefined)
const privateKey = process.env.PRIVATE_KEY ?? (local ? ANVIL_KEY_0 : undefined)
if (!rpcUrl || !privateKey) throw new Error('Set RPC_URL and PRIVATE_KEY for the selected chain')

const address = await deployBankV1(rpcUrl, privateKey as Hex, chain)
console.log(`BankV1 deployed at ${address}`)
