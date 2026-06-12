import { prisma, type Prisma } from '@carbon-trust/db';
import {
  EventType,
  FlagSeverity,
  StatusCategory,
  categorizeVerraStatus,
  hashRecord,
  isRiskTransition,
  type Hex,
  type NormalizedEvent,
  type NormalizedProject,
  type SourceBatch,
} from '@carbon-trust/shared';

export interface Leaf {
  hash: Hex;
  refType: 'projectVersion' | 'creditEvent';
  refId: string;
}

export interface DiffResult {
  newProjects: number;
  changedProjects: number;
  newEvents: number;
  flags: number;
  leaves: Leaf[];
}

function toDate(iso: string | null | undefined): Date | null {
  return iso ? new Date(iso) : null;
}

/**
 * Compare a freshly-normalized batch to current state. Anything new or changed becomes
 * an append-only record (ProjectVersion / CreditEvent) whose contentHash is a Merkle leaf.
 * Risky status downgrades and reversals/cancellations raise Flags for human review.
 */
export async function diffAndDetect(
  batch: SourceBatch,
  snapshotId: string,
  registryId: string,
): Promise<DiffResult> {
  const leaves: Leaf[] = [];
  let newProjects = 0;
  let changedProjects = 0;
  let newEvents = 0;
  let flags = 0;

  for (const p of batch.projects) {
    const res = await applyProject(p, snapshotId, registryId);
    if (res.created) newProjects++;
    if (res.changed) changedProjects++;
    if (res.leaf) leaves.push(res.leaf);
    if (res.flagged) flags++;
  }

  for (const e of batch.events) {
    const res = await applyEvent(e, snapshotId, registryId);
    if (res.created) {
      newEvents++;
      if (res.leaf) leaves.push(res.leaf);
      if (res.flagged) flags++;
    }
  }

  return { newProjects, changedProjects, newEvents, flags, leaves };
}

async function applyProject(p: NormalizedProject, snapshotId: string, registryId: string) {
  const contentHash = hashRecord(p);
  const existing = await prisma.project.findUnique({
    where: { registryId_registryProjectId: { registryId, registryProjectId: p.registryProjectId } },
    select: { id: true, contentHash: true, statusCategory: true },
  });

  const data: Prisma.ProjectUncheckedCreateInput = {
    registryId,
    registryProjectId: p.registryProjectId,
    name: p.name,
    proponent: p.proponent ?? null,
    projectType: p.projectType ?? null,
    afoluActivities: p.afoluActivities ?? null,
    methodology: p.methodology ?? null,
    status: p.status ?? null,
    statusCategory: p.statusCategory,
    country: p.country ?? null,
    region: p.region ?? null,
    estAnnualReductions: p.estAnnualReductions ?? null,
    registrationDate: toDate(p.registrationDate),
    creditingPeriodStart: toDate(p.creditingPeriodStart),
    creditingPeriodEnd: toDate(p.creditingPeriodEnd),
    sourceUrl: p.sourceUrl ?? null,
    contentHash,
    lastSeenAt: new Date(),
  };

  // Unchanged: just touch lastSeenAt, no new version/leaf.
  if (existing && existing.contentHash === contentHash) {
    await prisma.project.update({ where: { id: existing.id }, data: { lastSeenAt: new Date() } });
    return { created: false, changed: false, flagged: false, leaf: null as Leaf | null };
  }

  const project = existing
    ? await prisma.project.update({ where: { id: existing.id }, data })
    : await prisma.project.create({ data });

  const version = await prisma.projectVersion.create({
    data: {
      projectId: project.id,
      snapshotId,
      status: p.status ?? null,
      statusCategory: p.statusCategory,
      contentHash,
      payload: p as unknown as Prisma.InputJsonValue,
    },
  });

  let flagged = false;
  if (existing) {
    const from = existing.statusCategory as StatusCategory;
    const to = p.statusCategory;
    if (isRiskTransition(from, to)) {
      await prisma.flag.create({
        data: {
          projectId: project.id,
          type: 'STATUS_DOWNGRADE',
          severity: to === StatusCategory.REJECTED ? FlagSeverity.CRITICAL : FlagSeverity.WARN,
          detail: { from, to, rawStatus: p.status } as Prisma.InputJsonValue,
        },
      });
      flagged = true;
    }
  }

  return {
    created: !existing,
    changed: Boolean(existing),
    flagged,
    leaf: { hash: contentHash, refType: 'projectVersion', refId: version.id } as Leaf,
  };
}

async function applyEvent(e: NormalizedEvent, snapshotId: string, registryId: string) {
  const contentHash = hashRecord(e);
  // contentHash is unique; a duplicate fetch of the same event is a no-op.
  const exists = await prisma.creditEvent.findUnique({
    where: { contentHash },
    select: { id: true },
  });
  if (exists) return { created: false, flagged: false, leaf: null as Leaf | null };

  const project = await prisma.project.findUnique({
    where: {
      registryId_registryProjectId: { registryId, registryProjectId: e.registryProjectId },
    },
    select: { id: true },
  });

  const event = await prisma.creditEvent.create({
    data: {
      registryId,
      projectId: project?.id ?? null,
      registryProjectId: e.registryProjectId,
      type: e.type,
      vintageYear: e.vintageYear ?? null,
      quantity: e.quantity ?? null,
      serialStart: e.serialStart ?? null,
      serialEnd: e.serialEnd ?? null,
      beneficiary: e.beneficiary ?? null,
      retirementReason: e.retirementReason ?? null,
      eventDate: toDate(e.eventDate),
      snapshotId,
      contentHash,
      payload: e as unknown as Prisma.InputJsonValue,
    },
  });

  let flagged = false;

  // Reversal / cancellation are first-class failure signals.
  if (e.type === EventType.BUFFER_REVERSAL || e.type === EventType.CANCELLATION) {
    await prisma.flag.create({
      data: {
        projectId: project?.id ?? null,
        type: e.type,
        severity: FlagSeverity.CRITICAL,
        detail: { serialStart: e.serialStart, quantity: e.quantity } as Prisma.InputJsonValue,
      },
    });
    flagged = true;
  }

  // Cheap double-retirement heuristic: same serialStart retired more than once.
  if (e.type === EventType.RETIREMENT && e.serialStart) {
    const priorRetirements = await prisma.creditEvent.count({
      where: { type: EventType.RETIREMENT, serialStart: e.serialStart, id: { not: event.id } },
    });
    if (priorRetirements > 0) {
      await prisma.flag.create({
        data: {
          projectId: project?.id ?? null,
          type: 'DOUBLE_RETIREMENT',
          severity: FlagSeverity.CRITICAL,
          detail: { serialStart: e.serialStart } as Prisma.InputJsonValue,
        },
      });
      flagged = true;
    }
  }

  return {
    created: true,
    flagged,
    leaf: { hash: contentHash, refType: 'creditEvent', refId: event.id } as Leaf,
  };
}
