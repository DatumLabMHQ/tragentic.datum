'use client';
// The overspend round. Requests sent from phones wait in a side sheet, and the presenter lets them
// through one at a time. Nothing in this list has reached the treasurer yet. The button in the page
// header shows how many are waiting, so the list is out of the way until the round starts.
import * as React from 'react';
import { ChatsCircleIcon } from '@phosphor-icons/react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';

type Row = { id: string; created_at: number; name: string | null; text: string };

export function RoomRequests({ busy, testMoney, onReleased }: { busy: boolean; testMoney: boolean; onReleased: (runId: string, text: string) => void }) {
  const [waiting, setWaiting] = React.useState<Row[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState(false);

  const load = React.useCallback(() => {
    fetch('/api/queue', { cache: 'no-store' }).then((r) => r.json()).then((d) => setWaiting(d.waiting ?? [])).catch(() => undefined);
  }, []);
  React.useEffect(() => { load(); const t = setInterval(load, 2000); return () => clearInterval(t); }, [load]);

  async function act(row: Row, action: 'release' | 'skip') {
    setError(null);
    const res = await fetch('/api/queue', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: row.id, action }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setError(body.error ?? 'That did not work.');
    else if (action === 'release') { onReleased(body.runId, row.text); setOpen(false); }
    load();
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger render={<Button size="lg" variant="outline" className="rounded-full bg-card px-4" />}>
        <ChatsCircleIcon data-icon="inline-start" />Room requests
        <span className={`ml-1 rounded-full px-2 py-0.5 font-mono text-xs tabular-nums ${waiting.length ? 'bg-(--brand-blue) text-white' : 'bg-muted text-muted-foreground'}`}>{waiting.length}</span>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Room requests</SheetTitle>
          <SheetDescription>{testMoney ? `${waiting.length} waiting. Each runs on test money when released.` : 'These run only on test money. Release them from the test-money console.'}</SheetDescription>
        </SheetHeader>
        {error ? <p role="alert" className="px-4 text-sm text-(--red)">{error}</p> : null}
        <ul className="flex flex-col divide-y overflow-y-auto px-4">
          {waiting.length === 0 ? <li className="py-6 text-sm text-muted-foreground">Nothing waiting.</li> : null}
          {waiting.slice(0, 40).map((row) => (
            <li key={row.id} className="flex flex-col gap-2 py-3">
              <p className="text-base">{row.text}</p>
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">{row.name ?? 'No name given'}</span>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" className="rounded-full px-3" disabled={busy || !testMoney} onClick={() => act(row, 'release')}>Release</Button>
                  <Button size="sm" variant="ghost" className="rounded-full" onClick={() => act(row, 'skip')}>Skip</Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
