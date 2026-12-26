/** Deploy Tevm-compiled BankV1 bytecode to an explicitly selected chain. */
import { BankV1 } from './BankV1.s.sol'
import { createWalletClient, createPublicClient, http, type Chain, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { foundry } from 'viem/chains'

export async function deployBankV1(rpcUrl: string, privateKey: Hex, chain: Chain = foundry) {
  const transport = http(rpcUrl)
  const pub = createPublicClient({ chain, transport })
  const actualId = await pub.getChainId()
  if (actualId !== chain.id) {
    throw new Error(`Expected chain ID ${chain.id}, RPC returned ${actualId}`)
  }

  const account = privateKeyToAccount(privateKey)
  const wallet = createWalletClient({ account, chain, transport })
  const hash = await wallet.deployContract(BankV1.deploy())
  const receipt = await pub.waitForTransactionReceipt({ hash })
  if (receipt.status !== 'success' || !receipt.contractAddress) {
    throw new Error(`Deployment failed: ${hash} (${receipt.status})`)
  }
  return receipt.contractAddress
}
