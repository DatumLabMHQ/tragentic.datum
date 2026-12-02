import type { Metadata } from 'next';
import os from 'node:os';
import QRCode from 'qrcode';
import { Locked } from '@/components/treasurer/locked';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { isPresenter } from '@/lib/treasury/auth';
import { network } from '@/lib/treasury/config';
import { chainFor } from '@/lib/treasury/chain';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Settings' };

function lanAddress(): string | null {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list ?? []) if (i.family === 'IPv4' && !i.internal) return i.address;
  }
  return null;
}

async function Qr({ url, label }: { url: string; label: string }) {
  const svg = await QRCode.toString(url, { type: 'svg', margin: 1, width: 240 });
  return (
    <div className="flex flex-col gap-2">
      <div role="img" aria-label={label} className="w-60 rounded-2xl border bg-white p-3" dangerouslySetInnerHTML={{ __html: svg }} />
      <code className="break-all font-mono text-xs text-muted-foreground">{url}</code>
    </div>
  );
}

export default async function SetupPage() {
  if (!(await isPresenter())) return <Locked />;
  const port = process.env.PORT ?? '4580';
  const lan = lanAddress();
  const base = (process.env.PUBLIC_URL?.trim() || (lan ? `http://${lan}:${port}` : `http://localhost:${port}`)).replace(/\/$/, '');
  const approve = `${base}/approve/${process.env.APPROVER_TOKEN ?? ''}`;
  const ask = `${base}/ask`;
  const net = network();
  const treasurer = chainFor(net).address();
  return (
    <>
      <div className="px-4 lg:px-6">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Keep this page off the projector. The approval link lets its holder approve payments.</p>
      </div>
      <div className="grid gap-4 px-4 lg:px-6 @3xl/main:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Approval page</CardTitle>
            <CardDescription>Open this on the nominated student&apos;s phone before the session and leave it open.</CardDescription>
          </CardHeader>
          <CardContent><Qr url={approve} label="QR code for the approval page" /></CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Request form</CardTitle>
            <CardDescription>For the room, in the overspend round. This QR code is safe to put on a slide.</CardDescription>
          </CardHeader>
          <CardContent><Qr url={ask} label="QR code for the request form" /></CardContent>
        </Card>
      </div>
      <div className="px-4 lg:px-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Addresses in use</CardTitle>
            <CardDescription>Phones reach the laptop at the first address. Set PUBLIC_URL in .env to use a tunnel address in both QR codes.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[14rem_1fr]">
              <dt className="text-muted-foreground">Phones open</dt><dd className="font-mono">{base}</dd>
              <dt className="text-muted-foreground">Network</dt><dd>{net.label}, {net.money} money</dd>
              <dt className="text-muted-foreground">Treasurer wallet</dt><dd className="font-mono">{treasurer ?? 'n/a'}</dd>
              <dt className="text-muted-foreground">Notebook link on the form</dt><dd className="font-mono break-all">{process.env.NOTEBOOK_URL?.trim() || 'not set'}</dd>
              <dt className="text-muted-foreground">Audit CSV for the notebook</dt><dd className="font-mono">{base}/api/public/audit.csv</dd>
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
