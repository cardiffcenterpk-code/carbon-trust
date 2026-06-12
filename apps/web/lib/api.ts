const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000';

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`API ${path} -> ${res.status}`);
  return res.json() as Promise<T>;
}

export interface Stats {
  projects: number;
  events: number;
  publishedFlags: number;
  anchors: number;
}

export interface ProjectRow {
  id: string;
  registryProjectId: string;
  name: string;
  proponent: string | null;
  methodology: string | null;
  status: string | null;
  statusCategory: string;
  country: string | null;
  registrationDate: string | null;
  registry: { slug: string };
}

export interface SearchResult {
  total: number;
  page: number;
  pageSize: number;
  items: ProjectRow[];
}

export interface Dossier {
  project: Record<string, unknown> & {
    registry: string;
    registryProjectId: string;
    name: string;
    status: string | null;
    statusCategory: string;
    methodology: string | null;
    country: string | null;
    proponent: string | null;
    sourceUrl: string | null;
  };
  timeline: Array<{
    observedAt: string;
    status: string | null;
    statusCategory: string;
    contentHash: string;
    anchored: boolean;
    anchor: { chain: string; batchId?: string; txHash: string | null; merkleRoot: string } | null;
  }>;
  events: Array<{
    type: string;
    vintageYear: number | null;
    quantity: number | null;
    serialStart: string | null;
    beneficiary: string | null;
    eventDate: string | null;
    contentHash: string;
  }>;
  flags: Array<{ type: string; severity: string; detail: unknown; createdAt: string }>;
}

export interface LeafProof {
  verified: boolean;
  leafHash: string;
  merkleRoot: string;
  proof: string[];
  refType: string;
  chain: string;
  batchId: string | null;
  txHash: string | null;
  contractAddress: string;
  anchoredAt: string;
  reason?: string;
}

export const api = {
  stats: () => get<Stats>('/stats').catch(() => ({ projects: 0, events: 0, publishedFlags: 0, anchors: 0 })),
  search: (q: string, page = 1) =>
    get<SearchResult>(`/projects?q=${encodeURIComponent(q)}&page=${page}`),
  dossier: (registry: string, projectId: string) =>
    get<Dossier>(`/projects/${registry}/${projectId}`),
  verifyLeaf: (leafHash: string) => get<LeafProof>(`/verify/leaf/${leafHash}`),
};

export function chipClass(statusCategory: string): string {
  switch (statusCategory) {
    case 'ACTIVE':
      return 'chip active';
    case 'PIPELINE':
      return 'chip pipeline';
    case 'ON_HOLD':
    case 'LATE_TO_VERIFY':
      return 'chip warn';
    case 'WITHDRAWN':
    case 'REJECTED':
    case 'INACTIVE':
      return 'chip fail';
    default:
      return 'chip pipeline';
  }
}
