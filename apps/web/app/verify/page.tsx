'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, type LeafProof } from '../../lib/api';

function VerifyInner() {
  const params = useSearchParams();
  const initial = params.get('hash') ?? '';
  const [hash, setHash] = useState(initial);
  const [result, setResult] = useState<LeafProof | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'notfound' | 'error'>('idle');

  async function lookup(h: string) {
    if (!h) return;
    setState('loading');
    setResult(null);
    try {
      const r = await api.verifyLeaf(h.trim());
      setResult(r);
      setState('idle');
    } catch (err) {
      setState((err as Error).message.includes('404') ? 'notfound' : 'error');
    }
  }

  useEffect(() => {
    if (initial) lookup(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  return (
    <main className="wrap section">
      <p className="eyebrow">Independent verification</p>
      <h1 className="display" style={{ fontSize: 34 }}>
        Prove an observation, don&rsquo;t take our word for it.
      </h1>
      <p className="lede">
        Paste a record hash from any dossier. We recompute its Merkle path and check it against the
        root committed on-chain. If it matches, that exact record was anchored and has not changed
        since.
      </p>

      <div style={{ display: 'flex', gap: 10, marginTop: 26, flexWrap: 'wrap' }}>
        <input
          className="field"
          style={{ flex: 1, minWidth: 280 }}
          value={hash}
          onChange={(e) => setHash(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && lookup(hash)}
          placeholder="0x… record hash"
        />
        <button className="btn" onClick={() => lookup(hash)}>
          Verify
        </button>
      </div>

      <div style={{ marginTop: 28 }}>
        {state === 'loading' && <div className="empty">Recomputing proof…</div>}
        {state === 'notfound' && (
          <div className="empty">
            No anchored proof found for that hash. It may not be anchored yet, or the hash is
            mistyped.
          </div>
        )}
        {state === 'error' && (
          <div className="empty">Verification service unreachable. Check the API connection.</div>
        )}
        {result && <Stamp result={result} />}
      </div>
    </main>
  );
}

function Stamp({ result }: { result: LeafProof }) {
  const ok = result.verified;
  return (
    <div className="stamp">
      <div className="stamp-head">
        <span className={`stamp-verdict ${ok ? 'ok' : 'no'}`}>
          <span className="seal" />
          {ok ? 'Verified on-chain' : 'Not verified'}
        </span>
        <span className="row-id">{result.refType}</span>
      </div>
      <div className="stamp-body">
        <div className="kv">
          <span className="k">Record hash</span>
          <span className="hash">{result.leafHash}</span>
        </div>
        <div className="kv">
          <span className="k">Merkle root</span>
          <span className="hash">{result.merkleRoot}</span>
        </div>
        <div className="kv">
          <span className="k">Chain</span>
          <span className="mono" style={{ fontSize: 13 }}>
            {result.chain}
            {result.batchId !== null ? ` · batch #${result.batchId}` : ''}
          </span>
        </div>
        {result.txHash && (
          <div className="kv">
            <span className="k">Anchor tx</span>
            <span className="hash">{result.txHash}</span>
          </div>
        )}
        <div className="kv">
          <span className="k">Anchored</span>
          <span className="mono" style={{ fontSize: 13 }}>
            {new Date(result.anchoredAt).toISOString().replace('T', ' ').slice(0, 16)} UTC
          </span>
        </div>
        <div className="kv">
          <span className="k">Proof path</span>
          <span className="hash">{result.proof.length} sibling hashes</span>
        </div>
      </div>
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<main className="wrap section">Loading…</main>}>
      <VerifyInner />
    </Suspense>
  );
}
