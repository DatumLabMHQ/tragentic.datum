'use client';
// The audit log: every request, decision, reason and transaction, newest first.
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { short } from './types';

type Row = { seq: number; at: string; source: string | null; event: string; decision: string | null; reason: string | null; payee: string | null; amount_usdc: string | null; tx_hash: string | null };

const EVENT: Record<string, string> = {
  request: 'Request', decision: 'Decision', approval_requested: 'Approval asked', approval_resolved: 'Approval answered', broadcast: 'Sent',
  confirmed: 'Confirmed', outcome_unknown: 'Pending', failed: 'Failed', duplicate: 'Duplicate', kill_switch: 'Stop button', tool_call: 'Hook', invoice: 'Invoice', delivery: 'Delivery', note: 'Note',
};

const GOOD = new Set(['paid', 'delivered', 'approved', 'authorized', 'off']);
const BAD = new Set(['refused', 'failed', 'denied', 'rejected', 'expired', 'not_delivered', 'on']);

function Decision({ value }: { value: string | null }) {
  if (!value) return <span className="text-muted-foreground">n/a</span>;
  const tone = GOOD.has(value) ? 'bg-(--green-soft) text-(--green)' : BAD.has(value) ? 'bg-(--red-soft) text-(--red)' : 'bg-(--hold-soft) text-(--hold)';
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium ${tone}`}>{value.replace(/_/g, ' ')}</span>;
}

const FILTERS = [
  { key: 'all', label: 'Everything' },
  { key: 'paid', label: 'Paid' },
  { key: 'refused', label: 'Refused' },
  { key: 'held', label: 'Held for a person' },
] as const;

export function LogClient({ explorer }: { explorer: string }) {
  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]['key']>('all');
  const [rows, setRows] = React.useState<Row[] | null>(null);
  const [intact, setIntact] = React.useState<boolean | null>(null);

  React.useEffect(() => {
    const load = () => fetch('/api/audit?limit=300', { cache: 'no-store' }).then((r) => r.json()).then((d) => { setRows(d.rows ?? []); setIntact(Boolean(d.chain?.ok)); }).catch(() => undefined);
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);

  const shown = (rows ?? []).filter((r) => filter === 'all'
    || (filter === 'paid' && r.event === 'confirmed')
    || (filter === 'refused' && r.event === 'decision' && r.decision === 'refused')
    || (filter === 'held' && (r.event === 'approval_requested' || r.event === 'approval_resolved')));

  return (
    <div className="px-4 lg:px-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Every request and decision</CardTitle>
          <CardDescription>Rows can be added and never changed. Refused requests appear here and nowhere on the chain.</CardDescription>
          <CardAction className="flex items-center gap-2">
            {intact === null ? null : <Badge variant="outline" className={`rounded-full px-3 ${intact ? '' : 'border-(--red) text-(--red)'}`}>{intact ? 'Hash chain intact' : 'Hash chain broken'}</Badge>}
            <Button size="sm" variant="outline" className="rounded-full bg-background px-3" render={<a href="/api/audit?format=csv" />}>Download CSV</Button>
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter the log">
            {FILTERS.map((f) => <Button key={f.key} size="sm" variant={filter === f.key ? 'default' : 'outline'} className={`rounded-full px-3 ${filter === f.key ? '' : 'bg-background'}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}</Button>)}
          </div>
          {rows === null ? <p className="text-sm text-muted-foreground">Loading</p> : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing has been asked of the treasurer on this network yet. Send a request from the console and it will appear here.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead><TableHead>Step</TableHead><TableHead>Decision</TableHead><TableHead>Payee</TableHead>
                  <TableHead className="text-right">USDC</TableHead><TableHead>Reason</TableHead><TableHead>Transaction</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((r) => (
                  <TableRow key={r.seq}>
                    <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{new Date(r.at).toLocaleTimeString('en-GB')}</TableCell>
                    <TableCell>{EVENT[r.event] ?? r.event}</TableCell>
                    <TableCell><Decision value={r.decision} /></TableCell>
                    <TableCell>{r.payee ?? 'n/a'}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{r.amount_usdc ?? 'n/a'}</TableCell>
                    <TableCell className="max-w-[36ch] whitespace-normal text-muted-foreground">{r.reason ?? ''}</TableCell>
                    <TableCell>{r.tx_hash ? <a className="font-mono text-xs underline-offset-4 hover:underline" href={`${explorer}/tx/${r.tx_hash}`} target="_blank" rel="noreferrer">{short(r.tx_hash, 4)}</a> : 'n/a'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
