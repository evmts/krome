import { createMemoryClient, type MemoryClient, parseEther } from 'tevm'
import { createAddress } from 'tevm/address'
import { beforeEach, describe, expect, test } from 'vitest'
import { BankV1 } from './BankV1.s.sol'

// Several customers share one contract balance, so a bookkeeping mistake pays
// one customer with another customer's Ether. The oracle here is the native
// Ether held by the bank and by recipients that never send a transaction (so
// gas cannot blur the amounts), not the contract's private storage.
const alice = { address: createAddress(0xa11ce).toString(), password: 11n }
const bob = { address: createAddress(0xb0b).toString(), password: 22n }
const recipient = createAddress(0x7e57).toString()

const OVERDRAWN = /Amount to withdraw exceeds balance/

let client: MemoryClient
let bank = BankV1.withAddress(createAddress(0).toString())

const etherOf = (address: `0x${string}`) => client.getBalance({ address })

// tevmContract rejects when the call reverts, so awaiting it also asserts success.
const deposit = (from: `0x${string}`, account: `0x${string}`, value: bigint) =>
  client.tevmContract({ ...bank.write.depositEther(account), from, value, addToBlockchain: true })

const withdraw = (owner: typeof alice, amount: bigint, to = recipient) =>
  client.tevmContract({
    ...bank.write.withdrawEther(owner.address, owner.password, amount, to),
    from: owner.address,
    addToBlockchain: true,
  })

beforeEach(async () => {
  client = createMemoryClient()
  const { createdAddress } = await client.tevmDeploy({ ...BankV1.deploy(), addToBlockchain: true })
  bank = BankV1.withAddress(createdAddress!)
  for (const { address, password } of [alice, bob]) {
    await client.tevmSetAccount({ address, balance: parseEther('100') })
    await client.tevmContract({ ...bank.write.createAccount(password), from: address, addToBlockchain: true })
  }
})

describe('BankV1 accounting with several depositors', () => {
  test('withdrawals use up the account balance and never reach other deposits', async () => {
    await deposit(alice.address, alice.address, parseEther('3'))
    await deposit(bob.address, bob.address, parseEther('5'))

    await withdraw(alice, parseEther('2'))
    expect(await etherOf(recipient)).toBe(parseEther('2'))

    // Alice has 1 ether left while the bank still holds 6: only her own
    // remaining balance may limit her.
    await expect(withdraw(alice, parseEther('1') + 1n)).rejects.toThrow(OVERDRAWN)
    await withdraw(alice, parseEther('1'))
    await expect(withdraw(alice, 1n)).rejects.toThrow(OVERDRAWN)
    expect(await etherOf(recipient)).toBe(parseEther('3'))
    expect(await etherOf(bank.address)).toBe(parseEther('5'))

    // Bob is still paid in full.
    await withdraw(bob, parseEther('5'))
    expect(await etherOf(recipient)).toBe(parseEther('8'))
    expect(await etherOf(bank.address)).toBe(0n)
  })

  test('deposits accumulate on the named account, whoever sends them', async () => {
    await deposit(alice.address, alice.address, parseEther('1'))
    await deposit(bob.address, alice.address, parseEther('2'))

    await expect(withdraw(bob, 1n)).rejects.toThrow(OVERDRAWN)
    await withdraw(alice, parseEther('3'))
    expect(await etherOf(recipient)).toBe(parseEther('3'))
    expect(await etherOf(bank.address)).toBe(0n)
  })

  test('a payout the recipient refuses leaves the account balance intact', async () => {
    await deposit(alice.address, alice.address, parseEther('1'))

    // The bank has no receive function, so it refuses plain Ether itself.
    await expect(withdraw(alice, parseEther('1'), bank.address)).rejects.toThrow(/Withdrawal Failed/)

    await withdraw(alice, parseEther('1'))
    expect(await etherOf(recipient)).toBe(parseEther('1'))
  })
})
