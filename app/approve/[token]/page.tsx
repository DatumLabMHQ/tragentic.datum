import type { Metadata } from 'next';
import { ApproveClient } from '@/components/treasurer/approve-client';
import { isApproverToken } from '@/lib/treasury/auth';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Approve a payment', robots: { index: false } };

export default async function ApprovePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isApproverToken(token)) {
    return <main className="mx-auto max-w-md p-5"><h1 className="text-2xl font-semibold tracking-tight">This approval link is not valid</h1><p className="mt-2 text-sm text-muted-foreground">Ask the presenter for the current link.</p></main>;
  }
  return <ApproveClient token={token} />;
}
