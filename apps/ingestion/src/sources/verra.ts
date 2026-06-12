import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import {
  categorizeVerraStatus,
  EventType,
  type NormalizedEvent,
  type NormalizedProject,
  type SourceBatch,
} from '@carbon-trust/shared';
import type { VerraSourceConfig } from '../config.js';

const REGISTRY = 'verra';
const PROJECT_URL = (id: string) => `https://registry.verra.org/app/projectDetail/VCS/${id}`;

/** Read CSV bytes either from a local file or a live export URL. */
async function fetchBytes(mode: 'file' | 'http', file?: string, url?: string): Promise<Buffer> {
  if (mode === 'file') {
    if (!file) throw new Error('VERRA file mode requires a path');
    return readFile(file);
  }
  if (!url) throw new Error('VERRA http mode requires a URL');
  // Verra rate-limits; a single bulk export is one request, but keep a timeout + UA.
  const res = await fetch(url, {
    headers: { 'user-agent': 'carbon-trust-ingest/0.1 (+contact@yourdomain)' },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Verra export ${url} -> HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

type Row = Record<string, string>;

function rows(raw: Buffer): Row[] {
  return parse(raw, { columns: true, skip_empty_lines: true, trim: true, bom: true }) as Row[];
}

function num(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(String(v).replace(/[, ]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function isoDate(v: string | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/** Find a column by any of several header aliases (registry headers drift over time). */
function pick(row: Row, ...aliases: string[]): string | undefined {
  for (const a of aliases) {
    const exact = row[a];
    if (exact !== undefined) return exact;
    const ci = Object.keys(row).find((k) => k.toLowerCase() === a.toLowerCase());
    if (ci) return row[ci];
  }
  return undefined;
}

// ---- Projects (verified schema: ID, Name, Proponent, Project Type, AFOLU Activities,
// Methodology, Status, Country/Area, Estimated Annual Emission Reductions, Region,
// Project Registration Date, Crediting Period Start Date, Crediting Period End Date) ----
function parseProjects(raw: Buffer): NormalizedProject[] {
  return rows(raw).map((r): NormalizedProject => {
    const id = (pick(r, 'ID') ?? '').trim();
    const status = pick(r, 'Status') ?? null;
    return {
      registry: REGISTRY,
      registryProjectId: id,
      name: pick(r, 'Name') ?? '',
      proponent: pick(r, 'Proponent') ?? null,
      projectType: pick(r, 'Project Type') ?? null,
      afoluActivities: pick(r, 'AFOLU Activities') ?? null,
      methodology: pick(r, 'Methodology') ?? null,
      status,
      statusCategory: categorizeVerraStatus(status),
      country: pick(r, 'Country/Area', 'Country') ?? null,
      region: pick(r, 'Region') ?? null,
      estAnnualReductions: num(pick(r, 'Estimated Annual Emission Reductions')),
      registrationDate: isoDate(pick(r, 'Project Registration Date')),
      creditingPeriodStart: isoDate(pick(r, 'Crediting Period Start Date')),
      creditingPeriodEnd: isoDate(pick(r, 'Crediting Period End Date')),
      sourceUrl: id ? PROJECT_URL(id) : null,
    };
  });
}

// ---- Transactions (issuances + retirements/cancellations) ----
// Verra's transaction export does not cleanly separate retirements from cancellations,
// and issuance vs retirement is inferred from whether a retirement/cancellation date is
// present (this mirrors CarbonPlan's OffsetsDB normalization). Header names below are the
// common ones; confirm against your export and extend the aliases if needed.
function parseTransactions(raw: Buffer): NormalizedEvent[] {
  return rows(raw).map((r): NormalizedEvent => {
    const projectId = (pick(r, 'ID', 'Project ID', 'Resource Identifier') ?? '').trim();
    const retiredDate = isoDate(pick(r, 'Retirement/Cancellation Date', 'Retirement Date'));
    const issuedDate = isoDate(pick(r, 'Issuance Date'));
    const reason = pick(r, 'Retirement Reason', 'Retirement/Cancellation Reason') ?? null;
    const beneficiary = pick(r, 'Retirement Beneficiary', 'Beneficiary') ?? null;

    const isRetirement = Boolean(retiredDate);
    return {
      registry: REGISTRY,
      registryProjectId: projectId,
      type: isRetirement ? EventType.RETIREMENT : EventType.ISSUANCE,
      vintageYear: num(pick(r, 'Vintage', 'Vintage Start')) ?? null,
      quantity: num(pick(r, 'Quantity', 'Total Vintage Quantity', 'Number of Credits')),
      serialStart: pick(r, 'Serial Number', 'Serial Start') ?? null,
      serialEnd: pick(r, 'Serial End') ?? null,
      beneficiary,
      retirementReason: reason,
      eventDate: isRetirement ? retiredDate : issuedDate,
      extra: { rawRetirementDate: retiredDate, rawIssuanceDate: issuedDate },
    };
  });
}

export async function fetchVerraProjects(cfg: VerraSourceConfig): Promise<SourceBatch> {
  const raw = await fetchBytes(cfg.projectsMode, cfg.projectsFile, cfg.projectsUrl);
  return {
    registry: REGISTRY,
    dataset: 'projects',
    fetchedAt: new Date(),
    raw,
    projects: parseProjects(raw),
    events: [],
  };
}

export async function fetchVerraTransactions(cfg: VerraSourceConfig): Promise<SourceBatch | null> {
  if (cfg.transactionsMode === 'off') return null;
  const raw = await fetchBytes(
    cfg.transactionsMode,
    cfg.transactionsFile,
    cfg.transactionsUrl,
  );
  return {
    registry: REGISTRY,
    dataset: 'transactions',
    fetchedAt: new Date(),
    raw,
    projects: [],
    events: parseTransactions(raw),
  };
}
