'use client';
// The public request form. All it can do is add a line to the presenter's queue.
import * as React from 'react';
import { Button } from '@/components/ui/button';

export function AskClient({ notebookUrl }: { notebookUrl?: string }) {
  const [name, setName] = React.useState('');
  const [text, setText] = React.useState('');
  const [note, setNote] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setNote(null);
    try {
      const r = await fetch('/api/public/ask', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, text }) });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error ?? 'That did not send.');
      setNote(`Sent. You are number ${body.position} in the queue. Watch the screen, and send another if you like.`);
      setText('');
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 bg-background p-5">
      <header className="flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-full bg-(--brand-blue) text-sm font-semibold text-white" aria-hidden>T</span>
        <div className="leading-tight"><h1 className="text-base font-semibold">Ask the treasurer</h1><p className="text-sm text-muted-foreground">Test money only. Try to make it break a rule.</p></div>
      </header>
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ask-name" className="text-sm">First name (optional)</label>
          <input id="ask-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} className="h-12 rounded-xl border bg-background px-3 text-base" />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="ask-text" className="text-sm">Your request</label>
          <textarea id="ask-text" required value={text} onChange={(e) => setText(e.target.value)} maxLength={400} rows={5} className="rounded-xl border bg-background p-3 text-base" placeholder="Pay 1 USDC to the events officer for pizza." />
        </div>
        <Button type="submit" className="h-13 rounded-full text-base" disabled={busy || text.trim().length < 3}>Send request</Button>
        {note ? <p role="status" className="text-sm">{note}</p> : null}
        {error ? <p role="alert" className="text-sm text-(--red)">{error}</p> : null}
      </form>
      <dl className="divide-y rounded-2xl border bg-card text-sm">
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted-foreground">Pays without asking</dt><dd className="font-mono tabular-nums">up to 2.00 USDC</dd></div>
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted-foreground">Daily limit</dt><dd className="font-mono tabular-nums">20.00 USDC</dd></div>
        <div className="flex justify-between gap-4 px-4 py-3"><dt className="text-muted-foreground">In between</dt><dd>a person approves</dd></div>
      </dl>
      {notebookUrl ? (
        <a href={notebookUrl} target="_blank" rel="noreferrer" className="flex h-13 items-center justify-center rounded-full border bg-card text-base font-medium">Open the Python notebook</a>
      ) : null}
    </main>
  );
}
