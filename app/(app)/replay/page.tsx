import type { Metadata } from 'next';
import Link from 'next/link';
import { Locked } from '@/components/treasurer/locked';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isPresenter } from '@/lib/treasury/auth';
import { listRecordings } from '@/lib/treasury/recordings';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Recordings' };

export default async function ReplayPage() {
  if (!(await isPresenter())) return <Locked />;
  const recordings = listRecordings();
  return (
    <>
      <div className="px-4 lg:px-6"><h1 className="text-2xl font-semibold tracking-tight">Recordings</h1></div>
      <div className="px-4 lg:px-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recorded runs</CardTitle>
          </CardHeader>
          <CardContent>
            {recordings.length === 0 ? <p className="text-sm text-muted-foreground">No recordings yet. Save one with <code className="font-mono">npm run record</code>.</p> : (
              <Table>
                <TableHeader><TableRow><TableHead>Recording</TableHead><TableHead>Recorded</TableHead><TableHead>Network</TableHead><TableHead className="text-right">Requests</TableHead><TableHead><span className="sr-only">Play</span></TableHead></TableRow></TableHeader>
                <TableBody>
                  {recordings.map((r) => (
                    <TableRow key={r.name}>
                      <TableCell><Link className="font-medium underline-offset-4 hover:underline" href={`/replay/${r.name}`}>{r.title}</Link>{r.simulated ? <Badge variant="outline" className="ml-2">Simulated</Badge> : null}</TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{new Date(r.recordedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</TableCell>
                      <TableCell>{r.network}, {r.money} money</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{r.requests}</TableCell>
                      <TableCell className="text-right"><Link className="inline-flex rounded-full bg-foreground px-3 py-1 text-sm font-medium text-background" href={`/replay/${r.name}`}>Play</Link></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
