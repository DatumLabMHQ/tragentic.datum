import { presenterOnly } from '@/lib/treasury/auth';
import { network } from '@/lib/treasury/config';
import { recentPayments } from '@/lib/treasury/pay';

export const dynamic = 'force-dynamic';

export async function GET() {
  return (await presenterOnly()) ?? Response.json({ activity: recentPayments(network().key, 10) });
}
