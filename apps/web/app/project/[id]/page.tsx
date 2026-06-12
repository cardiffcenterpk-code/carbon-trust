import Link from 'next/link';
import { api, chipClass, type Dossier } from '../../../lib/api';

const REGISTRY = 'verra'; // Phase 1 is Verra-only; multi-registry routing arrives with the next adapter.

function shortHash(h: string): string {
  return `${h.slice(0, 10)}…${h.slice(-6)}`;
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let dossier: Dossier | null = null;
  try {
    dossier = await api.dossier(REGISTRY, id);
  } catch {
    return (
      <main className="wrap section">
        <Link href="/" className="eyebrow">
          ← Back to search
        </Link>
        <div className="empty" style={{ marginTop: 20 }}>
          No record for {REGISTRY.toUpperCase()} · {id}. It may not be ingested yet.
        </div>
      </main>
    );
  }

  const { project, timeline, events, flags } = dossier;

  return (
    <main className="wrap section">
      <Link href="/" className="eyebrow">
        ← Back to search
      </Link>

      <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <div>
          <p className="row-id" style={{ marginBottom: 6 }}>
            {project.registry.toUpperCase()} · {project.registryProjectId}
          </p>
          <h1 className="display" style={{ fontSize: 30 }}>
            {project.name}
          </h1>
        </div>
        <span className={chipClass(project.statusCategory)}>{project.status ?? project.statusCategory}</span>
      </div>

      <p className="lede" style={{ marginTop: 4 }}>
        {[project.proponent, project.country, project.methodology].filter(Boolean).join(' · ') || '—'}
      </p>
      {project.sourceUrl && (
        <p className="hash" style={{ marginTop: 6 }}>
          Source:{' '}
          <a href={project.sourceUrl as string} target="_blank" rel="noreferrer">
            {project.sourceUrl as string}
          </a>
        </p>
      )}

      {flags.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <p className="eyebrow">Integrity flags</p>
          {flags.map((f, i) => (
            <div key={i} className="row" style={{ borderColor: 'var(--fail)' }}>
              <div className="row-top">
                <span className="row-id" style={{ color: 'var(--fail)' }}>
                  {f.type} · {f.severity}
                </span>
                <span className="row-id">{new Date(f.createdAt).toISOString().slice(0, 10)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <hr className="divider" />

      <h2 className="display">Observed lifecycle</h2>
      <p className="muted" style={{ marginTop: 0, marginBottom: 16, fontSize: 14 }}>
        Each entry is the project&rsquo;s state at a point we observed it. Anchored entries carry an
        on-chain proof you can verify independently.
      </p>
      {timeline.length === 0 ? (
        <div className="empty">No version history recorded yet.</div>
      ) : (
        <div className="ledger">
          {timeline.map((v, i) => (
            <div className="entry" key={i}>
              <span className="entry-date">{new Date(v.observedAt).toISOString().slice(0, 10)}</span>
              <span>
                <span className={chipClass(v.statusCategory)}>{v.status ?? v.statusCategory}</span>{' '}
                <span className="hash">{shortHash(v.contentHash)}</span>
              </span>
              {v.anchored ? (
                <Link href={`/verify?hash=${v.contentHash}`} className="entry-proof anchored">
                  ✓ anchored · {v.anchor?.chain}
                </Link>
              ) : (
                <span className="entry-proof pending">pending anchor</span>
              )}
            </div>
          ))}
        </div>
      )}

      <hr className="divider" />

      <h2 className="display">Credit events</h2>
      <p className="muted" style={{ marginTop: 0, marginBottom: 16, fontSize: 14 }}>
        Issuances, retirements, and reversals tied to this project.
      </p>
      {events.length === 0 ? (
        <div className="empty">
          No credit events ingested yet. Enable the transactions dataset to populate issuances and
          retirements.
        </div>
      ) : (
        <div className="ledger">
          {events.map((e, i) => (
            <div className="entry" key={i}>
              <span className="entry-date">
                {e.eventDate ? new Date(e.eventDate).toISOString().slice(0, 10) : '—'}
              </span>
              <span>
                <span className="chip pipeline">{e.type}</span>{' '}
                {e.quantity ? `${e.quantity.toLocaleString()} tCO₂e` : ''}{' '}
                {e.beneficiary ? `· ${e.beneficiary}` : ''}
              </span>
              <span className="hash">{e.serialStart ?? shortHash(e.contentHash)}</span>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
