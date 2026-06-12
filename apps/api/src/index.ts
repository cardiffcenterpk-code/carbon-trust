import Fastify from 'fastify';
import cors from '@fastify/cors';
import { prisma, type Prisma } from '@carbon-trust/db';
import { verifyProof, type Hex } from '@carbon-trust/shared';

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

const PAGE = 25;

app.get('/health', async () => ({ ok: true }));

app.get('/stats', async () => {
  const [projects, events, flags, anchors] = await Promise.all([
    prisma.project.count(),
    prisma.creditEvent.count(),
    prisma.flag.count({ where: { status: 'PUBLISHED' } }),
    prisma.anchor.count(),
  ]);
  return { projects, events, publishedFlags: flags, anchors };
});

// --- Search ---
app.get('/projects', async (req) => {
  const q = req.query as Record<string, string>;
  const where: Prisma.ProjectWhereInput = {};
  if (q.q) where.name = { contains: q.q, mode: 'insensitive' };
  if (q.status) where.statusCategory = q.status as Prisma.ProjectWhereInput['statusCategory'];
  if (q.country) where.country = { equals: q.country, mode: 'insensitive' };
  if (q.methodology) where.methodology = { contains: q.methodology, mode: 'insensitive' };
  const page = Math.max(1, Number(q.page) || 1);

  const [total, items] = await Promise.all([
    prisma.project.count({ where }),
    prisma.project.findMany({
      where,
      orderBy: { lastSeenAt: 'desc' },
      skip: (page - 1) * PAGE,
      take: PAGE,
      select: {
        id: true,
        registryProjectId: true,
        name: true,
        proponent: true,
        methodology: true,
        status: true,
        statusCategory: true,
        country: true,
        registrationDate: true,
        registry: { select: { slug: true } },
      },
    }),
  ]);
  return { total, page, pageSize: PAGE, items };
});

// --- Dossier: full tamper-evident timeline for one project ---
app.get('/projects/:registry/:projectId', async (req, reply) => {
  const { registry, projectId } = req.params as { registry: string; projectId: string };
  const project = await prisma.project.findFirst({
    where: { registry: { slug: registry }, registryProjectId: projectId },
    include: {
      registry: true,
      versions: { orderBy: { observedAt: 'desc' }, take: 50 },
      events: { orderBy: { eventDate: 'desc' }, take: 200 },
      flags: { where: { status: 'PUBLISHED' }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!project) return reply.code(404).send({ error: 'Project not found' });

  // attach the on-chain proof for each version, if anchored
  const versionHashes = project.versions.map((v) => v.contentHash);
  const leaves = await prisma.anchorLeaf.findMany({
    where: { leafHash: { in: versionHashes } },
    include: { anchor: true },
  });
  const proofByHash = new Map(leaves.map((l) => [l.leafHash, l]));

  return {
    project: {
      registry: project.registry.slug,
      registryProjectId: project.registryProjectId,
      name: project.name,
      proponent: project.proponent,
      projectType: project.projectType,
      methodology: project.methodology,
      status: project.status,
      statusCategory: project.statusCategory,
      country: project.country,
      region: project.region,
      estAnnualReductions: project.estAnnualReductions,
      registrationDate: project.registrationDate,
      sourceUrl: project.sourceUrl,
      firstSeenAt: project.firstSeenAt,
    },
    timeline: project.versions.map((v) => {
      const leaf = proofByHash.get(v.contentHash);
      return {
        observedAt: v.observedAt,
        status: v.status,
        statusCategory: v.statusCategory,
        contentHash: v.contentHash,
        anchored: Boolean(leaf),
        anchor: leaf
          ? { chain: leaf.anchor.chain, batchId: leaf.anchor.batchId?.toString(), txHash: leaf.anchor.txHash, merkleRoot: leaf.anchor.merkleRoot }
          : null,
      };
    }),
    events: project.events.map((e) => ({
      type: e.type,
      vintageYear: e.vintageYear,
      quantity: e.quantity,
      serialStart: e.serialStart,
      beneficiary: e.beneficiary,
      eventDate: e.eventDate,
      contentHash: e.contentHash,
    })),
    flags: project.flags.map((f) => ({ type: f.type, severity: f.severity, detail: f.detail, createdAt: f.createdAt })),
  };
});

// --- Verify a single observation by its leaf hash (the shareable public proof) ---
app.get('/verify/leaf/:leafHash', async (req, reply) => {
  const { leafHash } = req.params as { leafHash: string };
  const leaf = await prisma.anchorLeaf.findFirst({
    where: { leafHash },
    include: { anchor: true },
  });
  if (!leaf) return reply.code(404).send({ verified: false, reason: 'No anchored proof for this hash' });

  const proof = leaf.proof as Hex[];
  const verified = verifyProof(leafHash as Hex, proof, leaf.anchor.merkleRoot as Hex);
  return {
    verified,
    leafHash,
    merkleRoot: leaf.anchor.merkleRoot,
    proof,
    refType: leaf.refType,
    chain: leaf.anchor.chain,
    batchId: leaf.anchor.batchId?.toString() ?? null,
    txHash: leaf.anchor.txHash,
    contractAddress: leaf.anchor.contractAddress,
    anchoredAt: leaf.anchor.anchoredAt,
  };
});

// --- Verify by credit serial number ---
app.get('/verify/serial/:serial', async (req, reply) => {
  const { serial } = req.params as { serial: string };
  const events = await prisma.creditEvent.findMany({
    where: { serialStart: serial },
    orderBy: { eventDate: 'desc' },
  });
  if (events.length === 0) return reply.code(404).send({ found: false });
  const retirements = events.filter((e) => e.type === 'RETIREMENT');
  return {
    found: true,
    serial,
    retired: retirements.length > 0,
    doubleRetired: retirements.length > 1,
    events: events.map((e) => ({ type: e.type, quantity: e.quantity, beneficiary: e.beneficiary, eventDate: e.eventDate, contentHash: e.contentHash })),
  };
});

app.get('/anchors/latest', async () => {
  const anchor = await prisma.anchor.findFirst({ orderBy: { anchoredAt: 'desc' } });
  return anchor
    ? { merkleRoot: anchor.merkleRoot, leafCount: anchor.leafCount, chain: anchor.chain, batchId: anchor.batchId?.toString(), txHash: anchor.txHash, anchoredAt: anchor.anchoredAt }
    : { merkleRoot: null };
});

const port = Number(process.env.API_PORT ?? process.env.PORT ?? 4000);
app.listen({ port, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err);
  process.exit(1);
});
