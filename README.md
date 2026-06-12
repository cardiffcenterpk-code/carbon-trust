# Carbon-Trust — Phase 1 (Verra registry integrity ledger)

A tamper-evident audit layer for carbon credits. It ingests Verra (VCS) registry data,
snapshots it immutably, detects every change/failure/reversal, anchors cryptographic
fingerprints of those observations on a public blockchain, and serves buyers a search +
dossier + verification experience.

**The thesis:** not preventing bad credits at issuance, but making their failure, reversal,
or double-counting permanently visible and impossible to quietly rewrite — _radical
after-the-fact transparency_.

This is a **normal cloud web platform with a blockchain notary bolted on** — not a dApp.
~95% is a conventional TypeScript backend; the chain stores only Merkle roots.

---

## Why this stack

**TypeScript, end to end (pnpm + Turborepo monorepo).** One language across ingestion, API,
frontend, and contract interaction. Types are shared in `packages/shared`, so the shape of a
"normalized project" cannot drift between the pipeline that writes it and the UI that reads it.
Vercel is TS/Next-native; Render runs Node services cleanly; `viem`, `Prisma`, and `Next` are
all first-class TS. Heavy AI/geospatial work (Phase 3+) will live as separate Python services
behind the same API — the monorepo is ready for that without forcing Python now.

**Blockchain: Base (Ethereum L2), abstracted via `viem`.** For anchoring registry data the
priorities are low cost, reliability, reputability, and — for a _carbon_ product —
low energy. Base is an OP-stack rollup that inherits Ethereum's security, costs cents per
anchor, and is proof-of-stake (no credibility problem of anchoring carbon integrity on a
high-emission chain). The anchor layer is chain-abstracted: switching to **Celo** (carbon-
negative, narrative-aligned), **Arbitrum**, or adding periodic **Ethereum L1** checkpoints for
maximum permanence is a config change (`ANCHOR_CHAIN` + RPC), not a rewrite. Default is
**Base Sepolia** for staging; flip to `base` for mainnet.

---

## Monorepo layout

```
packages/
  shared/    Canonical types, the event taxonomy, deterministic hashing + Merkle tree
  db/        Prisma schema (the canonical data model) + client
  anchor/    RegistryAnchor.sol + the chain-abstracted anchoring/verification service
apps/
  ingestion/ The 6-step pipeline (worker). Runs on Render.
  api/       Fastify read API for buyers. Runs on Render.
  web/       Next.js verification frontend. Runs on Vercel.
data/
  allprojects.csv   Your VCS export — the default source for the first run.
```

---

## The six workflow steps → where they live

| # | Step | Code |
|---|------|------|
| 1 | **Pull Verra data** | `apps/ingestion/src/sources/verra.ts` — projects export (verified 13-column schema) + transactions export. `file` mode reads `data/allprojects.csv`; `http` mode fetches a live export URL. |
| 2 | **Normalize** | Same adapter maps raw rows → `NormalizedProject` / `NormalizedEvent` (`packages/shared/src/types.ts`) and buckets free-text statuses via `categorizeVerraStatus` (`events.ts`). |
| 3 | **Snapshot immutably** | `apps/ingestion/src/snapshot.ts` + `blobstore.ts`. Raw bytes are content-addressed by keccak256 (local FS or S3/R2); a `Snapshot` row fingerprints the whole fetch. Nothing is overwritten. |
| 4 | **Diff & detect** | `apps/ingestion/src/diff.ts`. Compares against current state; appends a `ProjectVersion` for any change, a `CreditEvent` for anything new, and raises `Flag`s for status downgrades, buffer reversals, cancellations, and double-retirements. |
| 5 | **Anchor** | `apps/ingestion/src/pipeline.ts` → `packages/anchor`. All new record hashes for the run become leaves of one Merkle tree; the root is committed via `RegistryAnchor.anchor()`. Per-leaf proofs are stored so any single observation is provable. |
| 6 | **Serve buyers** | `apps/api` (search, dossier with proofs, `/verify/leaf/:hash`, `/verify/serial/:serial`) and `apps/web` (search, project dossier, the proof-receipt verifier). |

The Merkle scheme uses keccak256 with sorted pairs, matching OpenZeppelin's `MerkleProof`, so
proofs verify both off-chain (`verifyProof`) and on-chain (`RegistryAnchor.verify`).

> Normalization note: Verra's transaction export does not cleanly separate retirements from
> cancellations, and issuance vs retirement is inferred from whether a retirement date is
> present. This mirrors CarbonPlan's open-source **OffsetsDB** (`offsets-db-data`) — a good
> reference if you extend the transactions adapter.

---

## Run it locally

Prereqs: Node 20+, pnpm 9+, a local Postgres (or a free Neon/Supabase URL).

```bash
pnpm install                 # also generates the pnpm-lock.yaml to commit
cp .env.example .env         # then set DATABASE_URL

pnpm db:generate
pnpm db:migrate              # creates the initial migration (commit prisma/migrations/)

# Step 1-5 against your CSV, with anchoring disabled (computes the root, skips the tx):
pnpm ingest:once

# Step 6:
pnpm dev:api                 # http://localhost:4000  (try /stats, /projects?q=cook)
pnpm dev:web                 # http://localhost:3000
```

With `ANCHOR_ENABLED=false` the pipeline still builds the Merkle tree and stores proofs —
you get the full audit trail without spending gas. Flip it on once the contract is deployed.

---

## Deploy

**Backend → Render.** Push to GitHub, then Render → New → Blueprint, pointing at `render.yaml`.
It provisions Postgres, the API web service, and the ingestion worker. Set the secret env vars
(`ANCHOR_PRIVATE_KEY`, `ANCHOR_RPC_URL`, `ANCHOR_CONTRACT_ADDRESS`, S3/R2 creds, `VERRA_PROJECTS_URL`)
in the dashboard. The worker runs `prisma migrate deploy` before starting, so commit your
`prisma/migrations/` folder.

**Frontend → Vercel.** Import the repo; set **Root Directory = `apps/web`**, framework Next.js,
and `NEXT_PUBLIC_API_BASE_URL` to your Render API URL. The web app talks to the API only over
HTTP (no workspace imports), so it builds independently.

**Anchor contract → Base.** Deploy `packages/anchor/contracts/RegistryAnchor.sol` with Foundry:

```bash
forge create packages/anchor/contracts/RegistryAnchor.sol:RegistryAnchor \
  --rpc-url $ANCHOR_RPC_URL --private-key $DEPLOYER_KEY \
  --constructor-args $ANCHORER_ADDRESS
# (Requires OpenZeppelin: forge install OpenZeppelin/openzeppelin-contracts)
```

Then set `ANCHOR_CONTRACT_ADDRESS`, `ANCHOR_ENABLED=true`, and `ANCHOR_CHAIN=base` on the worker.

---

## How this scales to the full product

- **Multi-registry** (Gold Standard, ACR, CAR): write a new adapter in `apps/ingestion/src/sources/`
  emitting the same `NormalizedProject`/`NormalizedEvent`. Everything downstream is registry-agnostic.
  This is also what unlocks **cross-registry double-counting** detection.
- **Throughput**: swap the in-process `node-cron` runner for **BullMQ + Redis** (each pipeline step
  is already a discrete unit) and move blobs to S3/R2 (driver already built).
- **AI layer (Phase 3)**: entity resolution, PDD document extraction, and satellite reversal
  detection run as separate services that emit `Flag`s into the same review queue. Bright line:
  **AI proposes (human-reviewed before anything adverse is PUBLISHED), the chain disposes** — we
  never anchor an AI guess, only observed facts.
- **Tokenization / marketplace (Phase 2)**: the commented `TokenizedCredit` / `RetirementCertificate`
  models in `schema.prisma` sketch the path (immobilization model, not retire-then-tokenize).

---

## What's intentionally stubbed in Phase 1

- The transactions adapter's column aliases should be confirmed against a real Verra transaction
  export and extended; `VERRA_TRANSACTIONS_MODE=off` by default.
- Auth for buyer accounts / watchlists (the `WatchlistItem` model exists; wire it to your auth).
- The human-review console for `Flag`s (the data + `PUBLISHED` gate exist; the API only serves
  published flags publicly).
