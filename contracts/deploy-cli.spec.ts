import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { foundry, mainnet } from 'viem/chains'
import { deployBankV1 } from './deploy.js'
import manifest from '../package.json'

vi.mock('./deploy.js', () => ({ deployBankV1: vi.fn(async () => '0xabc') }))

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  for (const name of ['CHAIN_ID', 'RPC_URL', 'PRIVATE_KEY']) vi.stubEnv(name, undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

test('the package command runs the CLI without shell-specific environment assignment', async () => {
  expect(manifest.scripts['contracts:deploy']).toBe('vite-node -c vitest.config.ts contracts/deploy-cli.ts')
  await import('./deploy-cli.js')
  expect(deployBankV1).toHaveBeenCalledWith('http://127.0.0.1:8545', expect.any(String), foundry)
  expect(console.log).toHaveBeenCalledWith('BankV1 deployed at 0xabc')
})

test('passes the selected network and settings to the helper', async () => {
  vi.stubEnv('CHAIN_ID', '1')
  vi.stubEnv('RPC_URL', 'https://rpc.test')
  vi.stubEnv('PRIVATE_KEY', '0x00')
  await import('./deploy-cli.js')
  expect(deployBankV1).toHaveBeenCalledWith('https://rpc.test', '0x00', mainnet)
})

test.each(['', 'invalid', '0', '-1'])('rejects invalid CHAIN_ID %j', async (id) => {
  vi.stubEnv('CHAIN_ID', id)
  await expect(import('./deploy-cli.js')).rejects.toThrow('Unknown CHAIN_ID')
  expect(deployBankV1).not.toHaveBeenCalled()
})

test('does not inherit the local development defaults for a different chain', async () => {
  vi.stubEnv('CHAIN_ID', '1')
  await expect(import('./deploy-cli.js')).rejects.toThrow('Set RPC_URL and PRIVATE_KEY')
  expect(deployBankV1).not.toHaveBeenCalled()
})

test('a failed deployment cannot print a success message', async () => {
  vi.mocked(deployBankV1).mockRejectedValueOnce(new Error('Deployment failed'))
  await expect(import('./deploy-cli.js')).rejects.toThrow('Deployment failed')
  expect(console.log).not.toHaveBeenCalled()
})
