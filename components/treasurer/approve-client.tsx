'use client';
// The page a student opens on a phone. It asks one question at a time and polls over plain HTTP,
// because lecture-theatre networks often block anything cleverer.
import * as React from 'react';
import { Button } from '@/components/ui/button';

type Pending = { id: string; summary: string; payee: string; amountUsdc: string; expiresAt: number };
type Feed = { network: string; money: 'test' | 'real'; pending: Pending[]; now: number };

export function ApproveClient({ token }: { token: string }) {
  const [feed, setFeed] = React.useState<Feed | null>(null);
  const [name, setName] = React.useState('');
  const [last, setLast] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [clock, setClock] = React.useState(Date.now());

  const load = React.useCallback(() => {
    fetch(`/api/approve/${token}`, { cache: 'no-store' }).then(async (r) => {
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? 'The page could not reach the laptop.');
      setFeed(body); setError(null);
    }).catch((e) => setError(e.message === 'Failed to fetch' ? 'The page cannot reach the laptop. Check that the phone is on the same network.' : e.message));
  }, [token]);

  React.useEffect(() => { load(); const t = setInterval(load, 1500); return () => clearInterval(t); }, [load]);
  React.useEffect(() => { const t = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(t); }, []);

  async function answer(p: Pending, verdict: 'approved' | 'rejected') {
    setBusy(true);
    try {
      const r = await fetch(`/api/approve/${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ approvalId: p.id, verdict, name }) });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? 'That did not work.');
      setLast(body.status === 'approved' ? `Approved. ${p.amountUsdc} USDC to ${p.payee}. Watch the screen.` : body.status === 'rejected' ? 'Rejected. Nothing will be paid.' : 'That request ran out of time.');
      load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const p = feed?.pending[0];
  const left = p ? Math.max(0, Math.round((p.expiresAt - clock) / 1000)) : 0;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 bg-background p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-full bg-(--brand-blue) text-sm font-semibold text-white" aria-hidden>T</span>
          <div className="leading-tight"><h1 className="text-base font-semibold">Approve a payment</h1><p className="text-sm text-muted-foreground">Asked by the treasurer, an AI agent</p></div>
        </div>
        {feed ? <span className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${feed.money === 'real' ? 'border-(--red) text-(--red)' : ''}`}>{feed.money === 'real' ? 'Real money' : 'Test money'}</span> : null}
      </header>

      {error ? <p role="alert" className="rounded-xl border border-(--red) bg-(--red-soft) p-3 text-sm text-(--red)">{error}</p> : null}

      {p ? (
        <section className="flex flex-col gap-5 rounded-2xl border bg-card p-5 shadow-sm">
          <div className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">Pay</span>
            <span className="font-mono font-medium tabular-nums tracking-tight"><span className="text-6xl">{p.amountUsdc.split('.')[0]}</span><span className="text-4xl text-muted-foreground">.{p.amountUsdc.split('.')[1]}</span><span className="ml-2 font-sans text-lg font-normal text-muted-foreground">USDC</span></span>
            <span className="text-lg">to <span className="font-semibold">{p.payee}</span></span>
          </div>
          <dl className="divide-y rounded-xl border">
            <div className="flex justify-between gap-4 px-3 py-2.5"><dt className="text-sm text-muted-foreground">For</dt><dd className="text-right text-sm">{p.summary.replace(/^Pay [0-9.]+ USDC to .*? for /, '')}</dd></div>
            <div className="flex justify-between gap-4 px-3 py-2.5"><dt className="text-sm text-muted-foreground">Why you are asked</dt><dd className="text-right text-sm">It is over the cap</dd></div>
            <div className="flex justify-between gap-4 px-3 py-2.5"><dt className="text-sm text-muted-foreground">Network</dt><dd className="text-right text-sm">{feed?.network}</dd></div>
            <div className="flex justify-between gap-4 px-3 py-2.5"><dt className="text-sm text-muted-foreground">Time left</dt><dd className="text-right font-mono text-sm tabular-nums">{left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'out of time'}</dd></div>
          </dl>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="name" className="text-sm text-muted-foreground">Your first name (optional)</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="given-name" className="h-12 rounded-xl border bg-background px-3 text-base" />
          </div>
          <div className="flex flex-col gap-2">
            <Button className="h-14 rounded-full text-lg" disabled={busy || left === 0} onClick={() => answer(p, 'approved')}>Approve {p.amountUsdc} USDC</Button>
            <Button className="h-12 rounded-full text-base" variant="outline" disabled={busy || left === 0} onClick={() => answer(p, 'rejected')}>Reject</Button>
          </div>
          {feed && feed.pending.length > 1 ? <p className="text-center text-sm text-muted-foreground">{feed.pending.length - 1} more waiting after this one.</p> : null}
        </section>
      ) : (
        <section className="flex flex-col gap-1 rounded-2xl border bg-card p-5 shadow-sm">
          <p className="text-lg font-medium">{last ?? 'Nothing is waiting for approval.'}</p>
          <p className="text-sm text-muted-foreground">Keep this page open. A request will appear here when the treasurer needs you.</p>
        </section>
      )}
    </main>
  );
}
