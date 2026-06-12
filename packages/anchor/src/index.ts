import {
  createPublicClient,
  createWalletClient,
  http,
  getContract,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base, baseSepolia, mainnet } from 'viem/chains';
import { MerkleTree, verifyProof } from '@carbon-trust/shared';

export const REGISTRY_ANCHOR_ABI = [
  {
    type: 'function',
    name: 'anchor',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'root', type: 'bytes32' },
      { name: 'leafCount', type: 'uint64' },
      { name: 'meta', type: 'string' },
    ],
    outputs: [{ name: 'batchId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'verify',
    stateMutability: 'view',
    inputs: [
      { name: 'batchId', type: 'uint256' },
      { name: 'leaf', type: 'bytes32' },
      { name: 'proof', type: 'bytes32[]' },
    ],
    outputs: [{ type: 'bool' }],
  },
  {
    type: 'function',
    name: 'rootOf',
    stateMutability: 'view',
    inputs: [{ name: 'batchId', type: 'uint256' }],
    outputs: [{ type: 'bytes32' }],
  },
  {
    type: 'event',
    name: 'Anchored',
    inputs: [
      { name: 'batchId', type: 'uint256', indexed: true },
      { name: 'root', type: 'bytes32', indexed: true },
      { name: 'leafCount', type: 'uint64', indexed: false },
      { name: 'meta', type: 'string', indexed: false },
    ],
  },
] as const;

const CHAINS = { base, 'base-sepolia': baseSepolia, ethereum: mainnet } as const;
export type SupportedChain = keyof typeof CHAINS;

export interface AnchorConfig {
  enabled: boolean; // when false, computes the root but skips the on-chain tx (dev/CI)
  chain: SupportedChain;
  rpcUrl: string;
  privateKey?: Hex;
  contractAddress?: Address;
}

export interface AnchorResult {
  merkleRoot: Hex;
  leafCount: number;
  /** leafHash -> proof, so each observation can be stored and proven independently */
  proofs: Map<Hex, Hex[]>;
  chain: SupportedChain;
  contractAddress?: Address;
  batchId?: bigint;
  txHash?: Hex;
  blockNumber?: bigint;
  submitted: boolean;
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): AnchorConfig {
  return {
    enabled: env.ANCHOR_ENABLED === 'true',
    chain: (env.ANCHOR_CHAIN as SupportedChain) ?? 'base-sepolia',
    rpcUrl: env.ANCHOR_RPC_URL ?? '',
    privateKey: env.ANCHOR_PRIVATE_KEY as Hex | undefined,
    contractAddress: env.ANCHOR_CONTRACT_ADDRESS as Address | undefined,
  };
}

/**
 * Build the Merkle tree from leaf hashes and (if enabled) commit the root on-chain.
 * Always returns the root + per-leaf proofs so callers can persist provability even
 * when on-chain submission is disabled.
 */
export async function anchorBatch(
  leaves: Hex[],
  meta: string,
  config: AnchorConfig,
): Promise<AnchorResult> {
  const tree = new MerkleTree(leaves);
  const proofs = new Map<Hex, Hex[]>();
  for (const leaf of tree.leaves) {
    const p = tree.proof(leaf);
    if (p) proofs.set(leaf, p);
  }

  const base: AnchorResult = {
    merkleRoot: tree.root,
    leafCount: tree.leaves.length,
    proofs,
    chain: config.chain,
    contractAddress: config.contractAddress,
    submitted: false,
  };

  if (!config.enabled) return base;
  if (!config.rpcUrl || !config.privateKey || !config.contractAddress) {
    throw new Error('Anchoring enabled but ANCHOR_RPC_URL / PRIVATE_KEY / CONTRACT_ADDRESS missing');
  }

  const chain = CHAINS[config.chain];
  const account = privateKeyToAccount(config.privateKey);
  const wallet = createWalletClient({ account, chain, transport: http(config.rpcUrl) });
  const publicClient = createPublicClient({ chain, transport: http(config.rpcUrl) });

  const txHash = await wallet.writeContract({
    address: config.contractAddress,
    abi: REGISTRY_ANCHOR_ABI,
    functionName: 'anchor',
    args: [tree.root, BigInt(tree.leaves.length), meta],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });

  // batchId is emitted in the Anchored event (topic order: batchId, root)
  let batchId: bigint | undefined;
  for (const log of receipt.logs) {
    if (log.topics[0] && log.topics[1]) {
      try {
        batchId = BigInt(log.topics[1]);
      } catch {
        /* not our event */
      }
    }
  }

  return {
    ...base,
    submitted: true,
    txHash,
    blockNumber: receipt.blockNumber,
    batchId,
  };
}

/** Independently verify an observation against an on-chain anchored root. */
export async function verifyOnChain(
  config: AnchorConfig,
  batchId: bigint,
  leaf: Hex,
  proof: Hex[],
): Promise<boolean> {
  if (!config.contractAddress || !config.rpcUrl) throw new Error('Missing chain config');
  const chain = CHAINS[config.chain];
  const publicClient = createPublicClient({ chain, transport: http(config.rpcUrl) });
  const contract = getContract({
    address: config.contractAddress,
    abi: REGISTRY_ANCHOR_ABI,
    client: publicClient,
  });
  return contract.read.verify([batchId, leaf, proof]) as Promise<boolean>;
}

/** Off-chain verification (no RPC needed) — recompute against a known root. */
export { verifyProof };
