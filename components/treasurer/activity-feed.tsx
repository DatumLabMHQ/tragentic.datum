'use client';
// The latest requests, newest first: what was asked, who for, and how it ended. Refused requests sit
// in the same list as paid ones, because the list is the treasurer's record and not the chain's.
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { short } from './types';

type Row = { requestId: string; at: number; kind: 'transfer' | 'purchase' | 'x402'; payee: string; amountUsdc: string; memo: string; status: string; reason: string; txHash: string | null };

function Pill({ status }: { status: string }) {
  if (status === 'confirmed') return <Badge className="rounded-full bg-(--green-soft) text-(--green)">Paid</Badge>;
  if (status === 'awaiting_approval') return <Badge className="rounded-full bg-(--hold-soft) text-(--hold)">Held</Badge>;
  if (status === 'unknown' || status === 'broadcast' || status === 'reserved') return <Badge className="rounded-full bg-(--hold-soft) text-(--hold)">Pending</Badge>;
  if (status === 'authorized') return <Badge variant="secondary" className="rounded-full">Working</Badge>;
  return <Badge className="rounded-full bg-(--red-soft) text-(--red)">Refused</Badge>;
}

export function ActivityFeed({ explorer, tick }: { explorer: string; tick: number }) {
  const [rows, setRows] = React.useState<Row[]>([]);
  React.useEffect(() => {
    fetch('/api/activity', { cache: 'no-store' }).then((r) => r.json()).then((d) => setRows(d.activity ?? [])).catch(() => undefined);
  }, [tick]);
  if (rows.length === 0) return null;
  return (
    <div className="px-4 lg:px-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent activity</CardTitle>
          <CardDescription>Every request, paid or refused, newest first</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col divide-y">
            {rows.map((r) => (
              <li key={r.requestId} className="flex items-center gap-3 py-3">
                <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-medium ${r.status === 'confirmed' ? 'bg-(--green-soft) text-(--green)' : r.status === 'awaiting_approval' ? 'bg-(--hold-soft) text-(--hold)' : 'bg-muted text-muted-foreground'}`} aria-hidden>{r.kind === 'purchase' ? '£' : r.kind === 'x402' ? '¢' : '↗'}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-medium">{r.kind === 'purchase' ? 'Gift card from' : r.kind === 'x402' ? 'Data from' : 'Transfer to'} {r.payee}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                    {r.memo ? `, ${r.memo}` : ''}
                    {r.status !== 'confirmed' && r.reason ? `. ${r.reason}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {r.txHash ? <a className="hidden font-mono text-sm text-muted-foreground underline-offset-4 hover:underline @3xl/main:inline" href={`${explorer}/tx/${r.txHash}`} target="_blank" rel="noreferrer">{short(r.txHash, 4)}</a> : null}
                  <span className="font-mono text-base font-medium tabular-nums">{r.status === 'confirmed' ? '-' : ''}{r.amountUsdc} <span className="font-sans text-sm font-normal text-muted-foreground">USDC</span></span>
                  <Pill status={r.status} />
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
