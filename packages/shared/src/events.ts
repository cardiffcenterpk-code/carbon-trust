/**
 * Canonical event taxonomy and status normalization.
 *
 * These enums are registry-agnostic on purpose. Each registry adapter maps its
 * own vocabulary onto these so that everything downstream (diffing, dossiers,
 * cross-registry double-counting) speaks one language. Adding Gold Standard /
 * ACR / CAR later means writing a new adapter, not changing these.
 */

/** The typed lifecycle events we record against a project or a block of credits. */
export enum EventType {
  PROJECT_LISTED = 'PROJECT_LISTED',
  STATUS_CHANGE = 'STATUS_CHANGE',
  ISSUANCE = 'ISSUANCE',
  RETIREMENT = 'RETIREMENT',
  CANCELLATION = 'CANCELLATION',
  BUFFER_RESERVE = 'BUFFER_RESERVE',
  /** A credited reduction that was later reversed (e.g. forest loss) and pulled from the buffer pool. */
  BUFFER_REVERSAL = 'BUFFER_REVERSAL',
  TRANSFER = 'TRANSFER',
  OTHER = 'OTHER',
}

/**
 * Normalized status bucket. Registries use dozens of free-text statuses; we keep
 * the raw string AND map it to one of these so buyers can filter consistently and
 * so failure signals are comparable across registries.
 */
export enum StatusCategory {
  ACTIVE = 'ACTIVE', // registered / issuing
  PIPELINE = 'PIPELINE', // under development / validation / requested
  ON_HOLD = 'ON_HOLD',
  LATE_TO_VERIFY = 'LATE_TO_VERIFY',
  INACTIVE = 'INACTIVE',
  WITHDRAWN = 'WITHDRAWN',
  REJECTED = 'REJECTED',
  OTHER = 'OTHER',
}

/** Severity for a detected anomaly / failure flag. */
export enum FlagSeverity {
  INFO = 'INFO',
  WARN = 'WARN',
  CRITICAL = 'CRITICAL',
}

/**
 * Map a raw Verra project status string to a normalized category.
 * Source of values: the Status column of the VCS project registry export.
 * Unknown values fall through to OTHER (and should be logged for review).
 */
export function categorizeVerraStatus(raw: string | null | undefined): StatusCategory {
  const s = (raw ?? '').trim().toLowerCase();
  if (!s) return StatusCategory.OTHER;
  if (s === 'registered') return StatusCategory.ACTIVE;
  if (s === 'units transferred from approved ghg program') return StatusCategory.ACTIVE;
  if (s.includes('late to verify')) return StatusCategory.LATE_TO_VERIFY;
  if (s.includes('on hold')) return StatusCategory.ON_HOLD;
  if (s === 'inactive') return StatusCategory.INACTIVE;
  if (s === 'withdrawn') return StatusCategory.WITHDRAWN;
  if (s.includes('denied') || s.includes('rejected')) return StatusCategory.REJECTED;
  if (
    s.includes('under development') ||
    s.includes('under validation') ||
    s.includes('requested')
  ) {
    return StatusCategory.PIPELINE;
  }
  return StatusCategory.OTHER;
}

/** Status transitions we treat as material failure / risk signals worth a flag. */
const RISK_CATEGORIES = new Set<StatusCategory>([
  StatusCategory.ON_HOLD,
  StatusCategory.LATE_TO_VERIFY,
  StatusCategory.INACTIVE,
  StatusCategory.WITHDRAWN,
  StatusCategory.REJECTED,
]);

export function isRiskTransition(from: StatusCategory, to: StatusCategory): boolean {
  return from !== to && RISK_CATEGORIES.has(to);
}
