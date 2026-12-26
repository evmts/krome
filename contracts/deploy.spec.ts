import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { parseTransaction, type Hex } from 'viem'
import { afterEach, expect, test } from 'vitest'
import { deployBankV1 } from './deploy.js'

const KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'
const SEPOLIA = 11155111
const ADDRESS = `0x${'33'.repeat(20)}`
const HASH = `0x${'22'.repeat(32)}`
const BLOCK_HASH = `0x${'11'.repeat(32)}`

let server: Server | undefined
afterEach(() => {
  server?.close()
})

/** A minimal JSON-RPC node on Sepolia's chain ID that mines whatever it receives. */
async function fakeNode(status: '0x0' | '0x1') {
  const sent: Hex[] = []
  const reply = ({ id, method, params }: { id: number; method: string; params: Hex[] }) => {
    if (method === 'eth_sendRawTransaction') sent.push(params[0])
    const results: Record<string, unknown> = {
      eth_chainId: `0x${SEPOLIA.toString(16)}`,
      eth_getTransactionCount: '0x0',
      eth_estimateGas: '0x100000',
      eth_maxPriorityFeePerGas: '0x1',
      eth_gasPrice: '0x1',
      eth_blockNumber: '0x10',
      eth_getBlockByNumber: { number: '0x10', hash: BLOCK_HASH, baseFeePerGas: '0x1', timestamp: '0x1', transactions: [] },
      eth_sendRawTransaction: HASH,
      eth_getTransactionReceipt: { transactionHash: HASH, blockHash: BLOCK_HASH, blockNumber: '0x10', contractAddress: ADDRESS, status, logs: [] },
    }
    return { jsonrpc: '2.0', id, result: results[method] ?? null }
  }
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => res.setHeader('content-type', 'application/json').end(JSON.stringify(reply(JSON.parse(body)))))
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, sent }
}

test('deploys to networks other than Anvil', async () => {
  const node = await fakeNode('0x1')
  expect((await deployBankV1(node.url, KEY)).toLowerCase()).toBe(ADDRESS)
  expect(node.sent.map((tx) => parseTransaction(tx).chainId)).toEqual([SEPOLIA])
})

test('reports a reverted deployment', async () => {
  const node = await fakeNode('0x0')
  await expect(deployBankV1(node.url, KEY)).rejects.toThrow(`Deployment failed: ${HASH}`)
})
