import type { Metadata } from 'next';
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr';
import { Locked } from '@/components/treasurer/locked';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { isPresenter } from '@/lib/treasury/auth';
import { chainFor } from '@/lib/treasury/chain';
import { addressUrl, NETWORKS } from '@/lib/treasury/config';
import { LIMITS } from '@/lib/treasury/rules';
import { treasuryStatus } from '@/lib/treasury/status';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Account' };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const set = (name: string) => Boolean(process.env[name]?.trim());

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b py-3 text-sm last:border-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

function State({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return (
    <Badge variant="outline" className={`rounded-full px-2.5 ${ok ? 'border-(--green) text-(--green)' : 'text-muted-foreground'}`}>
      <span className={`mr-1.5 inline-block size-1.5 rounded-full ${ok ? 'bg-(--green)' : 'bg-muted-foreground'}`} aria-hidden />
      {ok ? yes : no}
    </Badge>
  );
}

export default async function AccountPage() {
  if (!(await isPresenter())) return <Locked />;
  const s = await treasuryStatus();
  const net = NETWORKS[s.network.key];
  const real = s.network.money === 'real';
  const used = Number(s.spent24h);
  const budget = Number(s.budget);
  const wallets = Object.values(NETWORKS).map((n) => ({ net: n, address: chainFor(n).address() }));
  const model = process.env.AGENT_MODEL?.trim() || 'claude-opus-5-5';
  const approvalMinutes = Math.round(LIMITS.approvalWindowMs / 60000);

  return (
    <>
      <div className="flex flex-wrap items-center gap-4 px-4 lg:px-6">
        <div className="flex size-14 items-center justify-center rounded-full bg-(--brand-blue) text-lg font-semibold text-white" aria-hidden>ST</div>
        <div className="flex min-w-0 flex-col">
          <h1 className="text-2xl font-semibold tracking-tight">Society treasury</h1>
          <p className="text-sm text-muted-foreground">Run by the treasurer, an AI agent, inside fixed limits</p>
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <Badge variant="outline" className={`rounded-full bg-card px-3 text-sm ${real ? 'border-(--red) text-(--red)' : ''}`}>
            <span className={`mr-1.5 inline-block size-2 rounded-full ${real ? 'bg-(--red)' : 'bg-(--green)'}`} aria-hidden />{s.network.label}, {real ? 'real money' : 'test money'}
          </Badge>
          <Badge variant="outline" className={`rounded-full bg-card px-3 text-sm ${s.stopped ? 'border-(--red) text-(--red)' : ''}`}>{s.stopped ? 'Spending stopped' : 'Spending on'}</Badge>
        </div>
      </div>

      <div className="grid gap-4 px-4 lg:px-6 @3xl/main:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Account details</CardTitle></CardHeader>
          <CardContent className="flex flex-col">
            <Row label="Account name">Society treasury</Row>
            <Row label="Wallet address">
              {s.address && s.addressUrl ? (
                <a href={s.addressUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-mono hover:underline">{short(s.address)}<ArrowUpRightIcon className="size-3.5" aria-hidden /></a>
              ) : 'No key set'}
            </Row>
            <Row label="Network">{s.network.label}</Row>
            <Row label="Currency">USDC</Row>
            <Row label="Balance">{s.usdc ?? '...'} USDC</Row>
            <Row label="Network fees">{s.eth ?? '...'} ETH</Row>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Limits</CardTitle></CardHeader>
          <CardContent className="flex flex-col">
            <Row label="Each payment">Up to {s.cap} USDC on its own</Row>
            <Row label="Daily budget">{s.budget} USDC, rolling 24 hours</Row>
            <Row label={`Over ${s.cap} USDC`}>Waits up to {approvalMinutes} minutes for a person</Row>
            <div className="flex flex-col gap-2 pt-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Used in the last 24 hours</span><span className="font-medium tabular-nums">{s.spent24h} of {s.budget}</span></div>
              <Progress value={budget ? Math.min(100, (used / budget) * 100) : 0} aria-label="Daily budget used" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Wallets</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Network</TableHead><TableHead>Address</TableHead><TableHead className="text-right">Status</TableHead></TableRow></TableHeader>
              <TableBody>
                {wallets.map(({ net: n, address }) => (
                  <TableRow key={n.key}>
                    <TableCell><div className="font-medium">{n.label}</div><div className="text-xs text-muted-foreground">{n.money === 'real' ? 'Real money' : 'Test money'}</div></TableCell>
                    <TableCell className="font-mono text-sm">{address ? <a href={addressUrl(n, address)} target="_blank" rel="noreferrer" className="hover:underline">{short(address)}</a> : <span className="text-muted-foreground">None</span>}</TableCell>
                    <TableCell className="text-right"><State ok={Boolean(address)} yes={n.key === s.network.key ? 'In use' : 'Ready'} no="No key" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Connected services</CardTitle></CardHeader>
          <CardContent className="flex flex-col">
            <Row label={s.shop === 'live' ? 'Bitrefill' : 'Gift card shop'}>
              {s.shop === 'live' ? <State ok={set('BITREFILL_API_KEY')} yes="Connected" no="No key" /> : <span>Practice shop</span>}
            </Row>
            {s.shop === 'practice' ? <Row label="Bitrefill key"><State ok={set('BITREFILL_API_KEY')} yes="Added" no="Not added" /></Row> : null}
            <Row label="AI model"><span className="font-mono text-sm">{model}</span></Row>
            <Row label="Network node"><State ok={set(net.rpcEnv)} yes="Own node" no="Public node" /></Row>
            <Row label="Phone approvals"><State ok={set('APPROVER_TOKEN')} yes="Set up" no="Not set up" /></Row>
          </CardContent>
        </Card>

        <Card className="@3xl/main:col-span-2">
          <CardHeader><CardTitle className="text-base">Who it may pay</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead className="hidden sm:table-cell">Role</TableHead><TableHead className="text-right">On {s.network.label}</TableHead></TableRow></TableHeader>
              <TableBody>
                {s.payees.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">{p.role}</TableCell>
                    <TableCell className="text-right"><State ok={p.payable} yes="Can be paid" no="No address" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
