import { prisma, AnchorStatus } from '@carbon-trust/db';
import { anchorBatch, type AnchorConfig } from '@carbon-trust/anchor';
import type { Hex, SourceBatch } from '@carbon-trust/shared';
import type { IngestConfig } from './config.js';
import { createBlobStore } from './blobstore.js';
import { fetchVerraProjects, fetchVerraTransactions } from './sources/verra.js';
import { storeSnapshot } from './snapshot.js';
import { diffAndDetect, type Leaf } from './diff.js';

export interface RunSummary {
  newProjects: number;
  changedProjects: number;
  newEvents: number;
  flags: number;
  anchoredLeaves: number;
  merkleRoot?: string;
  txHash?: string;
}

export async function runPipeline(config: IngestConfig): Promise<RunSummary> {
  const blob = createBlobStore(config.blob);
  const summary: RunSummary = {
    newProjects: 0,
    changedProjects: 0,
    newEvents: 0,
    flags: 0,
    anchoredLeaves: 0,
  };
  const allLeaves: Array<Leaf & { snapshotId: string }> = [];

  // --- Steps 1-4 for each Verra dataset ---
  const batches: SourceBatch[] = [];
  batches.push(await fetchVerraProjects(config.verra)); // step 1+2 projects
  const tx = await fetchVerraTransactions(config.verra); // step 1+2 transactions
  if (tx) batches.push(tx);

  for (const batch of batches) {
    const snap = await storeSnapshot(batch, blob); // step 3
    const diff = await diffAndDetect(batch, snap.id, snap.registryId); // step 4
    summary.newProjects += diff.newProjects;
    summary.changedProjects += diff.changedProjects;
    summary.newEvents += diff.newEvents;
    summary.flags += diff.flags;
    for (const leaf of diff.leaves) allLeaves.push({ ...leaf, snapshotId: snap.id });
  }

  // --- Step 5: anchor everything new in one Merkle batch ---
  if (allLeaves.length > 0) {
    await anchorLeaves(allLeaves, config.anchor);
    summary.anchoredLeaves = allLeaves.length;
    const latest = await prisma.anchor.findFirst({ orderBy: { anchoredAt: 'desc' } });
    summary.merkleRoot = latest?.merkleRoot;
    summary.txHash = latest?.txHash ?? undefined;
  }

  return summary;
}

async function anchorLeaves(
  leaves: Array<Leaf & { snapshotId: string }>,
  anchorConfig: AnchorConfig,
): Promise<void> {
  const leafHashes = leaves.map((l) => l.hash as Hex);
  const meta = `verra:batch:${new Date().toISOString()}`;
  const result = await anchorBatch(leafHashes, meta, anchorConfig);

  const anchor = await prisma.anchor.create({
    data: {
      chain: result.chain,
      contractAddress: result.contractAddress ?? '0x0',
      batchId: result.batchId ?? null,
      merkleRoot: result.merkleRoot,
      leafCount: result.leafCount,
      txHash: result.txHash ?? null,
      blockNumber: result.blockNumber ?? null,
      status: result.submitted ? AnchorStatus.CONFIRMED : AnchorStatus.PENDING,
      confirmedAt: result.submitted ? new Date() : null,
      meta,
    },
  });

  // Persist a proof per leaf so any single observation can be proven later.
  await prisma.anchorLeaf.createMany({
    data: leaves.map((l) => ({
      anchorId: anchor.id,
      leafHash: l.hash,
      proof: (result.proofs.get(l.hash as Hex) ?? []) as unknown as object,
      refType: l.refType,
      refId: l.refId,
      snapshotId: l.snapshotId,
    })),
  });
}
