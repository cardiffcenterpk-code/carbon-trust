import { configFromEnv as anchorConfigFromEnv, type AnchorConfig } from '@carbon-trust/anchor';

export interface VerraSourceConfig {
  /** "file" reads a local CSV (great for first run with allprojects.csv); "http" fetches the live export. */
  projectsMode: 'file' | 'http';
  projectsFile?: string;
  projectsUrl?: string;
  transactionsMode: 'file' | 'http' | 'off';
  transactionsFile?: string;
  transactionsUrl?: string;
}

export interface BlobConfig {
  driver: 'local' | 's3';
  localDir: string;
  s3?: {
    endpoint?: string;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
  };
}

export interface IngestConfig {
  verra: VerraSourceConfig;
  blob: BlobConfig;
  anchor: AnchorConfig;
  cron: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): IngestConfig {
  return {
    verra: {
      projectsMode: (env.VERRA_PROJECTS_MODE as 'file' | 'http') ?? 'file',
      projectsFile: env.VERRA_PROJECTS_FILE ?? './data/allprojects.csv',
      projectsUrl: env.VERRA_PROJECTS_URL,
      transactionsMode: (env.VERRA_TRANSACTIONS_MODE as 'file' | 'http' | 'off') ?? 'off',
      transactionsFile: env.VERRA_TRANSACTIONS_FILE,
      transactionsUrl: env.VERRA_TRANSACTIONS_URL,
    },
    blob: {
      driver: (env.BLOB_DRIVER as 'local' | 's3') ?? 'local',
      localDir: env.BLOB_LOCAL_DIR ?? './data/snapshots',
      s3:
        env.BLOB_DRIVER === 's3'
          ? {
              endpoint: env.S3_ENDPOINT,
              region: env.S3_REGION ?? 'auto',
              bucket: env.S3_BUCKET ?? '',
              accessKeyId: env.S3_ACCESS_KEY_ID ?? '',
              secretAccessKey: env.S3_SECRET_ACCESS_KEY ?? '',
            }
          : undefined,
    },
    anchor: anchorConfigFromEnv(env),
    cron: env.INGEST_CRON ?? '0 */6 * * *', // every 6 hours
  };
}
