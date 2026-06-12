import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { hashBytes, type Hex } from '@carbon-trust/shared';
import type { BlobConfig } from './config.js';

/**
 * Step 3 storage primitive. Raw source bytes are written under their own content hash,
 * so a snapshot can never be silently altered (the key would change) and identical
 * fetches de-duplicate for free.
 */
export interface BlobStore {
  put(bytes: Buffer): Promise<{ key: string; hash: Hex }>;
  get(key: string): Promise<Buffer>;
}

export function createBlobStore(config: BlobConfig): BlobStore {
  return config.driver === 's3' ? new S3BlobStore(config) : new LocalBlobStore(config.localDir);
}

function keyFor(hash: Hex): string {
  // shard by first 2 bytes to avoid huge flat directories
  const h = hash.slice(2);
  return `${h.slice(0, 2)}/${h.slice(2, 4)}/${h}`;
}

class LocalBlobStore implements BlobStore {
  constructor(private readonly dir: string) {}

  async put(bytes: Buffer) {
    const hash = hashBytes(bytes);
    const key = keyFor(hash);
    const path = join(this.dir, key);
    if (!existsSync(path)) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    }
    return { key, hash };
  }

  async get(key: string) {
    return readFile(join(this.dir, key));
  }
}

class S3BlobStore implements BlobStore {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: BlobConfig) {
    const s3 = config.s3!;
    this.bucket = s3.bucket;
    this.client = new S3Client({
      region: s3.region,
      endpoint: s3.endpoint,
      forcePathStyle: Boolean(s3.endpoint), // R2 / MinIO compatibility
      credentials: { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey },
    });
  }

  async put(bytes: Buffer) {
    const hash = hashBytes(bytes);
    const key = keyFor(hash);
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes }),
    );
    return { key, hash };
  }

  async get(key: string) {
    const res = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    const arr = await res.Body!.transformToByteArray();
    return Buffer.from(arr);
  }
}
