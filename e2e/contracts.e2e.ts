import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createPublicClient, createWalletClient, http, parseEther } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { foundry } from 'viem/chains'
import { BankV1 } from '../contracts/BankV1.s.sol'
import { deployBankV1 } from '../contracts/deploy.js'
import { startAnvil } from './anvil.js'

// End-to-end: a real Anvil node, deployed with both viem (Tevm-compiled
// bytecode) and `forge script`. Override binaries with ANVIL_BIN / FORGE_BIN.
const ANVIL = process.env.ANVIL_BIN ?? 'anvil'
const FORGE = process.env.FORGE_BIN ?? 'forge'
const KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'

let anvil: Awaited<ReturnType<typeof startAnvil>>

beforeAll(async () => {
  anvil = await startAnvil(ANVIL, foundry.id)
}, 15_000)

afterAll(async () => {
  await anvil?.stop()
})

test('viem deploys Tevm-compiled BankV1 and it accepts deposits', async () => {
  const transport = http(anvil.rpc)
  const pub = createPublicClient({ chain: foundry, transport })
  const wallet = createWalletClient({ account: privateKeyToAccount(KEY), chain: foundry, transport })
  const address = await deployBankV1(anvil.rpc, KEY)
  expect(await pub.getCode({ address })).toMatch(/^0x[0-9a-f]{100,}$/)

  const bank = BankV1.withAddress(address)
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract(bank.write.createAccount(7n)) })
  await pub.waitForTransactionReceipt({
    hash: await wallet.writeContract({ ...bank.write.depositEther(wallet.account.address), value: parseEther('1') }),
  })
  expect(await pub.getBalance({ address })).toBe(parseEther('1'))
})

test('the selected chain must match a non-default Anvil node', async () => {
  const chain = { ...foundry, id: 12345 }
  const other = await startAnvil(ANVIL, chain.id)
  try {
    await expect(deployBankV1(other.rpc, KEY)).rejects.toThrow('Expected chain ID 31337, RPC returned 12345')
    const address = await deployBankV1(other.rpc, KEY, chain)
    const pub = createPublicClient({ chain, transport: http(other.rpc) })
    expect(await pub.getCode({ address })).toMatch(/^0x[0-9a-f]{100,}$/)
  } finally {
    await other.stop()
  }
})

test('forge script deploys BankV1', async () => {
  const { stdout } = await promisify(execFile)(
    FORGE,
    ['script', 'contracts/script/DeployBankV1.s.sol', '--rpc-url', anvil.rpc, '--broadcast', '--private-key', KEY],
    { env: { ...process.env, PRIVATE_KEY: KEY } },
  )
  expect(stdout).toMatch(/ONCHAIN EXECUTION COMPLETE & SUCCESSFUL/)
}, 120_000)
