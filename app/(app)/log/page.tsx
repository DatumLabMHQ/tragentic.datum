import type { Metadata } from 'next';
import { Locked } from '@/components/treasurer/locked';
import { LogClient } from '@/components/treasurer/log-client';
import { isPresenter } from '@/lib/treasury/auth';
import { network } from '@/lib/treasury/config';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Audit log' };

export default async function LogPage() {
  if (!(await isPresenter())) return <Locked />;
  const net = network();
  return (
    <>
      <div className="px-4 lg:px-6"><h1 className="text-2xl font-semibold tracking-tight">Audit log</h1><p className="text-sm text-muted-foreground">{net.label}, {net.money} money. Rows can be added and never changed.</p></div>
      <LogClient explorer={net.explorer} />
    </>
  );
}
