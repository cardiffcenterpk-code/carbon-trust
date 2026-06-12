import { z } from 'zod';
import { EventType, StatusCategory } from './events.js';

/**
 * The canonical shapes. A registry adapter's only job is to turn raw registry
 * data into `NormalizedProject` + `NormalizedEvent` records. Everything else in
 * the pipeline depends only on these, never on a registry's native format.
 */

export const NormalizedProjectSchema = z.object({
  /** Registry slug, e.g. "verra". */
  registry: z.string(),
  /** Registry-native project id as a string, e.g. "VCS1234" or "1234". */
  registryProjectId: z.string(),
  name: z.string(),
  proponent: z.string().nullable().optional(),
  projectType: z.string().nullable().optional(),
  afoluActivities: z.string().nullable().optional(),
  methodology: z.string().nullable().optional(),
  /** Raw status text exactly as the registry reports it. */
  status: z.string().nullable().optional(),
  /** Our normalized bucket, derived from `status`. */
  statusCategory: z.nativeEnum(StatusCategory),
  country: z.string().nullable().optional(),
  region: z.string().nullable().optional(),
  estAnnualReductions: z.number().nullable().optional(),
  registrationDate: z.string().nullable().optional(), // ISO date (YYYY-MM-DD) or null
  creditingPeriodStart: z.string().nullable().optional(),
  creditingPeriodEnd: z.string().nullable().optional(),
  /** Canonical public URL on the registry, for provenance. */
  sourceUrl: z.string().nullable().optional(),
});
export type NormalizedProject = z.infer<typeof NormalizedProjectSchema>;

export const NormalizedEventSchema = z.object({
  registry: z.string(),
  registryProjectId: z.string(),
  type: z.nativeEnum(EventType),
  vintageYear: z.number().int().nullable().optional(),
  quantity: z.number().nullable().optional(), // tonnes CO2e
  serialStart: z.string().nullable().optional(),
  serialEnd: z.string().nullable().optional(),
  beneficiary: z.string().nullable().optional(),
  retirementReason: z.string().nullable().optional(),
  /** Date the event occurred per the registry (ISO), distinct from when we observed it. */
  eventDate: z.string().nullable().optional(),
  /** Free-form extra fields preserved from the source for auditability. */
  extra: z.record(z.string(), z.unknown()).optional(),
});
export type NormalizedEvent = z.infer<typeof NormalizedEventSchema>;

/** A single fetch from a registry dataset, before diffing. */
export interface SourceBatch {
  registry: string;
  /** Logical dataset name, e.g. "projects" | "transactions". */
  dataset: string;
  fetchedAt: Date;
  /** Raw bytes exactly as retrieved (CSV/JSON), preserved for the snapshot store. */
  raw: Buffer;
  projects: NormalizedProject[];
  events: NormalizedEvent[];
}
