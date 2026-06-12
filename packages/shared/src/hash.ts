import { keccak_256 } from '@noble/hashes/sha3';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

export type Hex = `0x${string}`;

/** Deterministic JSON: object keys sorted recursively so the same record always hashes identically. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortDeep(value));
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, k) => {
        acc[k] = sortDeep((value as Record<string, unknown>)[k]);
        return acc;
      }, {});
  }
  return value;
}

export function keccak(bytes: Uint8Array): Hex {
  return `0x${bytesToHex(keccak_256(bytes))}`;
}

/** Hash of an arbitrary record: keccak256 over its canonical JSON encoding. */
export function hashRecord(record: unknown): Hex {
  return keccak(utf8ToBytes(canonicalJson(record)));
}

/** Hash of raw source bytes (for content-addressing snapshots in blob storage). */
export function hashBytes(buf: Uint8Array): Hex {
  return keccak(buf);
}

/**
 * Sorted-pair Merkle tree, compatible with OpenZeppelin's MerkleProof.verify.
 * - Leaves are hashed by the caller (use hashRecord).
 * - Internal nodes hash the concatenation of the two children in ascending order,
 *   which makes proofs order-independent and verifiable on-chain with OZ.
 */
export class MerkleTree {
  readonly leaves: Hex[];
  private readonly layers: Hex[][];

  constructor(leaves: Hex[]) {
    if (leaves.length === 0) throw new Error('MerkleTree requires at least one leaf');
    // De-duplicate identical leaves to avoid ambiguous proofs.
    this.leaves = [...new Set(leaves)];
    this.layers = [this.leaves];
    let current = this.leaves;
    while (current.length > 1) {
      const next: Hex[] = [];
      for (let i = 0; i < current.length; i += 2) {
        const left = current[i];
        const right = i + 1 < current.length ? current[i + 1] : current[i]; // duplicate last if odd
        next.push(hashPair(left, right));
      }
      this.layers.push(next);
      current = next;
    }
  }

  get root(): Hex {
    return this.layers[this.layers.length - 1][0];
  }

  /** Proof = sibling hashes from leaf up to root. Returns null if the leaf is absent. */
  proof(leaf: Hex): Hex[] | null {
    let index = this.leaves.indexOf(leaf);
    if (index === -1) return null;
    const proof: Hex[] = [];
    for (let layer = 0; layer < this.layers.length - 1; layer++) {
      const nodes = this.layers[layer];
      const isRight = index % 2 === 1;
      const pairIndex = isRight ? index - 1 : index + 1;
      const sibling = pairIndex < nodes.length ? nodes[pairIndex] : nodes[index];
      proof.push(sibling);
      index = Math.floor(index / 2);
    }
    return proof;
  }
}

function hashPair(a: Hex, b: Hex): Hex {
  const [lo, hi] = a.toLowerCase() <= b.toLowerCase() ? [a, b] : [b, a];
  const concat = new Uint8Array([...hexToBytes(lo.slice(2)), ...hexToBytes(hi.slice(2))]);
  return keccak(concat);
}

/** Verify a proof off-chain (mirror of OZ MerkleProof.verify). */
export function verifyProof(leaf: Hex, proof: Hex[], root: Hex): boolean {
  let computed = leaf;
  for (const sibling of proof) computed = hashPair(computed, sibling);
  return computed.toLowerCase() === root.toLowerCase();
}
