import { beforeEach, expect, test, vi } from 'vitest'
import { createPublicClient, createWalletClient } from 'viem'
import { foundry } from 'viem/chains'
import { deployBankV1 } from './deploy.js'

const rpc = vi.hoisted(() => ({
  getChainId: vi.fn(),
  deployContract: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}))
vi.mock('./BankV1.s.sol', () => ({ BankV1: { deploy: () => ({}) } }))
vi.mock('viem/accounts', () => ({ privateKeyToAccount: () => ({}) }))
vi.mock('viem', () => ({
  http: (url: string) => url,
  createPublicClient: vi.fn(() => rpc),
  createWalletClient: vi.fn(() => rpc),
}))

const url = 'http://rpc.test'
const chain = { ...foundry, id: 12345 }

beforeEach(() => {
  vi.clearAllMocks()
  rpc.getChainId.mockResolvedValue(chain.id)
  rpc.deployContract.mockResolvedValue('0x123')
})

test('both clients use the selected chain, and a successful creation returns its address', async () => {
  rpc.waitForTransactionReceipt.mockResolvedValue({ status: 'success', contractAddress: '0xabc' })
  await expect(deployBankV1(url, '0x00', chain)).resolves.toBe('0xabc')
  expect(createPublicClient).toHaveBeenCalledWith({ chain, transport: url })
  expect(createWalletClient).toHaveBeenCalledWith(expect.objectContaining({ chain, transport: url }))
  expect(rpc.waitForTransactionReceipt).toHaveBeenCalledWith({ hash: '0x123' })
})

test('a mismatch with the default Foundry chain stops before sending', async () => {
  await expect(deployBankV1(url, '0x00')).rejects.toThrow('Expected chain ID 31337, RPC returned 12345')
  expect(createWalletClient).not.toHaveBeenCalled()
  expect(rpc.deployContract).not.toHaveBeenCalled()
})

test.each([
  { status: 'reverted', contractAddress: '0xabc' },
  { status: 'success', contractAddress: null },
])('rejects an unsuccessful creation ($status, $contractAddress)', async (receipt) => {
  rpc.waitForTransactionReceipt.mockResolvedValue(receipt)
  await expect(deployBankV1(url, '0x00', chain)).rejects.toThrow('Deployment failed: 0x123')
})
