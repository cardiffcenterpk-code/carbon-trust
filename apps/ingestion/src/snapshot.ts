import { prisma } from '@carbon-trust/db';
import { hashRecord, type Hex, type SourceBatch } from '@carbon-trust/shared';
import type { BlobStore } from './blobstore.js';

export interface StoredSnapshot {
  id: string;
  registryId: string;
  dataset: string;
  contentHash: Hex;
}

async function registryId(slug: string): Promise<string> {
  const reg = await prisma.registry.upsert({
    where: { slug },
    update: {},
    create: { slug, name: slug[0].toUpperCase() + slug.slice(1) },
  });
  return reg.id;
}

/**
 * Store the raw bytes (content-addressed) and create a Snapshot row. The snapshot's
 * contentHash is keccak256 over the sorted list of its normalized record hashes, giving
 * a single fingerprint for "the registry's state as we saw it this fetch".
 */
export async function storeSnapshot(batch: SourceBatch, blob: BlobStore): Promise<StoredSnapshot> {
  const regId = await registryId(batch.registry);
  const { key, hash: rawHash } = await blob.put(batch.raw);

  const recordHashes = [
    ...batch.projects.map((p) => hashRecord(p)),
    ...batch.events.map((e) => hashRecord(e)),
  ].sort();
  const contentHash = hashRecord(recordHashes);

  const prev = await prisma.snapshot.findFirst({
    where: { registryId: regId, dataset: batch.dataset },
    orderBy: { fetchedAt: 'desc' },
    select: { id: true },
  });

  const snap = await prisma.snapshot.create({
    data: {
      registryId: regId,
      dataset: batch.dataset,
      fetchedAt: batch.fetchedAt,
      rowCount: batch.projects.length + batch.events.length,
      rawHash,
      blobKey: key,
      contentHash,
      prevSnapshotId: prev?.id ?? null,
    },
  });

  return { id: snap.id, registryId: regId, dataset: batch.dataset, contentHash };
}
