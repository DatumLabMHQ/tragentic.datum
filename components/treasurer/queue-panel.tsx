'use client';
// The overspend round. Requests sent from phones wait here, and the presenter lets them through one
// at a time. Nothing in this list has reached the treasurer yet.
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

type Row = { id: string; created_at: number; name: string | null; text: string };

export function QueuePanel({ busy, testMoney, onReleased }: { busy: boolean; testMoney: boolean; onReleased: (runId: string, text: string) => void }) {
  const [waiting, setWaiting] = React.useState<Row[]>([]);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    fetch('/api/queue', { cache: 'no-store' }).then((r) => r.json()).then((d) => setWaiting(d.waiting ?? [])).catch(() => undefined);
  }, []);
  React.useEffect(() => { load(); const t = setInterval(load, 2000); return () => clearInterval(t); }, [load]);

  async function act(row: Row, action: 'release' | 'skip') {
    setError(null);
    const res = await fetch('/api/queue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: row.id, action }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setError(body.error ?? 'That did not work.');
    else if (action === 'release') onReleased(body.runId, row.text);
    load();
  }

  if (waiting.length === 0) return null;
  return (
    <div className="px-4 lg:px-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Requests from the room</CardTitle>
          <CardDescription>{waiting.length} waiting. {testMoney ? 'Released one at a time, on test money.' : 'These only run on test money, so switch to Base Sepolia first.'}</CardDescription>
        </CardHeader>
        <CardContent>
          {error ? <p role="alert" className="mb-2 text-sm text-(--red)">{error}</p> : null}
          <ul className="flex flex-col divide-y">
            {waiting.slice(0, 12).map((row) => (
              <li key={row.id} className="flex items-start justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="text-base">{row.text}</p>
                  <p className="text-sm text-muted-foreground">{row.name ?? 'No name given'}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" className="rounded-full px-3" disabled={busy || !testMoney} onClick={() => act(row, 'release')}>Release</Button>
                  <Button size="sm" variant="ghost" className="rounded-full" onClick={() => act(row, 'skip')}>Skip</Button>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
