import Link from 'next/link';
import { api, chipClass, type SearchResult } from '../lib/api';

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { q = '', page = '1' } = await searchParams;
  const stats = await api.stats();
  let results: SearchResult | null = null;
  let error: string | null = null;
  if (q) {
    try {
      results = await api.search(q, Number(page) || 1);
    } catch {
      error = 'The index is unreachable. Confirm the API is running and NEXT_PUBLIC_API_BASE_URL is set.';
    }
  }

  return (
    <main className="wrap section">
      <p className="eyebrow">Registry integrity ledger · Verra VCS</p>
      <h1 className="display">
        Every credit&rsquo;s history, made permanent and impossible to quietly rewrite.
      </h1>
      <p className="lede">
        Search any Verra project. See its full observed lifecycle &mdash; status changes, issuances,
        retirements, reversals &mdash; each one fingerprinted and anchored on-chain so a buyer or
        auditor can prove what was true, and when.
      </p>

      <form action="/" method="get" className="search" style={{ marginTop: 28 }}>
        <input
          type="text"
          name="q"
          defaultValue={q}
          placeholder="Project name, e.g. cookstove, REDD+, wind…"
          aria-label="Search projects"
        />
        <button type="submit">Search</button>
      </form>

      <div className="stats">
        <span>
          <b>{stats.projects.toLocaleString()}</b> projects indexed
        </span>
        <span>
          <b>{stats.events.toLocaleString()}</b> credit events
        </span>
        <span>
          <b>{stats.anchors.toLocaleString()}</b> anchored batches
        </span>
      </div>

      <hr className="divider" />

      {error && <div className="empty">{error}</div>}

      {!q && !error && (
        <div className="empty">
          Start by searching a project, or go to <Link href="/verify">Verify</Link> to check a
          retirement claim or proof hash.
        </div>
      )}

      {results && (
        <>
          <p className="eyebrow">
            {results.total.toLocaleString()} result{results.total === 1 ? '' : 's'} for &ldquo;{q}&rdquo;
          </p>
          {results.items.map((p) => (
            <Link key={p.id} href={`/project/${p.registryProjectId}`} className="row">
              <div className="row-top">
                <span className="row-id">
                  {p.registry.slug.toUpperCase()} · {p.registryProjectId}
                </span>
                <span className={chipClass(p.statusCategory)}>{p.status ?? p.statusCategory}</span>
              </div>
              <div className="row-name">{p.name}</div>
              <div className="row-meta">
                {[p.proponent, p.country, p.methodology].filter(Boolean).join(' · ') || '—'}
              </div>
            </Link>
          ))}
          {results.items.length === 0 && <div className="empty">No projects match that search.</div>}
        </>
      )}
    </main>
  );
}
