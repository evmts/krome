/**
 * Verified reads from an untrusted JSON-RPC node, anchored on one trusted header.
 *
 * Hashing, RLP and Merkle-Patricia verification come from viem and
 * @ethereumjs/mpt. This file only decides which facts must be checked.
 */
import { createMPT, verifyMPTWithMerkleProof } from "@ethereumjs/mpt";
import { bytesToHex, fromRlp, hexToBytes, keccak256, numberToHex, pad, toRlp, type Hex } from "viem";

export class ProofError extends Error {}

/** Sends one JSON-RPC batch. Results are in call order; an RPC error rejects. */
export type Rpc = (calls: { method: string; params: unknown[] }[]) => Promise<any[]>;

export interface Header {
  number: number;
  hash: Hex;
  stateRoot: Hex;
  timestamp: number;
}

export interface Account {
  balance: bigint;
  nonce: bigint;
  hasCode: boolean;
}

const EMPTY_CODE = "0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470";
/** EIP-2935 system contract: slot n % 8191 holds the hash of block n. */
export const HISTORY_ADDRESS: Hex = "0x0000f90827f1c53a10cb7a02335b175320002935";
export const HISTORY_WINDOW = 8191;

const quantity = (v: string): Hex => (BigInt(v) === 0n ? "0x" : numberToHex(BigInt(v)));

/** Header fields in consensus order. The optional tail grows with each fork. */
const REQUIRED: [string, "data" | "quantity"][] = [
  ["parentHash", "data"], ["sha3Uncles", "data"], ["miner", "data"], ["stateRoot", "data"],
  ["transactionsRoot", "data"], ["receiptsRoot", "data"], ["logsBloom", "data"],
  ["difficulty", "quantity"], ["number", "quantity"], ["gasLimit", "quantity"],
  ["gasUsed", "quantity"], ["timestamp", "quantity"], ["extraData", "data"],
  ["mixHash", "data"], ["nonce", "data"],
];
const OPTIONAL: typeof REQUIRED = [
  ["baseFeePerGas", "quantity"], ["withdrawalsRoot", "data"], ["blobGasUsed", "quantity"],
  ["excessBlobGas", "quantity"], ["parentBeaconBlockRoot", "data"], ["requestsHash", "data"],
  ["blockAccessListHash", "data"], ["slotNumber", "quantity"],
];

export function hashHeader(block: Record<string, any>): Hex {
  const fields = REQUIRED.map(([k, t]) => (t === "data" ? block[k] : quantity(block[k])) as Hex);
  for (const [k, t] of OPTIONAL) {
    if (block[k] === undefined || block[k] === null) break;
    fields.push(t === "data" ? block[k] : quantity(block[k]));
  }
  return keccak256(toRlp(fields));
}

/** Accepts an RPC block only if it hashes to `expected`. */
export function verifyHeader(block: any, number: number, expected: Hex): Header {
  if (!block) throw new ProofError(`node has no block ${number}`);
  let hash: Hex;
  try {
    hash = hashHeader(block);
  } catch {
    throw new ProofError(`block ${number}: malformed header`);
  }
  if (hash !== expected || Number(block.number) !== number) {
    throw new ProofError(`block ${number}: header does not match the trusted chain`);
  }
  return { number, hash, stateRoot: block.stateRoot, timestamp: Number(block.timestamp) };
}

const hashedTrie = await createMPT({ useKeyHashing: true });

async function prove(root: Hex, key: Hex, nodes: Hex[], what: string): Promise<Hex | null> {
  try {
    const value = await verifyMPTWithMerkleProof(
      hashedTrie, hexToBytes(root), hexToBytes(key), nodes.map((n) => hexToBytes(n)));
    return value ? bytesToHex(value) : null;
  } catch {
    throw new ProofError(`${what}: proof does not match the state root`);
  }
}

async function provenLeaf(address: Hex, proof: any, header: Header): Promise<Hex[] | null> {
  if (!Array.isArray(proof?.accountProof)) throw new ProofError(`block ${header.number}: no proof returned`);
  const leaf = await prove(header.stateRoot, address, proof.accountProof, `account at ${header.number}`);
  return leaf === null ? null : (fromRlp(leaf, "hex") as Hex[]);
}

/** Decodes the account from the proven leaf. The node's own summary is ignored. */
export async function verifyAccount(address: Hex, proof: any, header: Header): Promise<Account> {
  const leaf = await provenLeaf(address, proof, header);
  if (leaf === null) return { balance: 0n, nonce: 0n, hasCode: false };
  const [nonce, balance, , codeHash] = leaf;
  return {
    nonce: nonce === "0x" ? 0n : BigInt(nonce!),
    balance: balance === "0x" ? 0n : BigInt(balance!),
    hasCode: codeHash !== EMPTY_CODE,
  };
}

export const historySlot = (n: number): Hex => pad(numberToHex(n % HISTORY_WINDOW), { size: 32 });

export function historyCall(numbers: number[], anchor: Header) {
  return { method: "eth_getProof", params: [HISTORY_ADDRESS, numbers.map(historySlot), numberToHex(anchor.number)] };
}

/** Block hashes for `numbers`, proven from the state of one trusted anchor. */
export async function verifyHistory(numbers: number[], proof: any, anchor: Header): Promise<Map<number, Hex>> {
  const out = new Map<number, Hex>();
  if (numbers.length === 0) return out;
  const leaf = await provenLeaf(HISTORY_ADDRESS, proof, anchor);
  if (leaf === null) throw new ProofError("chain has no block-hash history contract (pre-Prague)");
  for (const n of numbers) {
    if (n >= anchor.number || n < anchor.number - HISTORY_WINDOW) {
      throw new ProofError(`block ${n} is outside the history window of ${anchor.number}`);
    }
    const slot = historySlot(n);
    const entry = proof.storageProof?.find((s: any) => pad(s.key as Hex, { size: 32 }) === slot);
    if (!entry) throw new ProofError(`no history proof for block ${n}`);
    const raw = await prove(leaf[2]!, slot, entry.proof, `hash of block ${n}`);
    if (raw === null) throw new ProofError(`block ${n} predates the history contract`);
    out.set(n, pad(fromRlp(raw, "hex") as Hex, { size: 32 }));
  }
  return out;
}
