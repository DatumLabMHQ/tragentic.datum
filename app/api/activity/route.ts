import { presenterOnly } from '@/lib/treasury/auth';
import { network } from '@/lib/treasury/config';
import { recentPayments } from '@/lib/treasury/pay';

export const dynamic = 'force-dynamic';

/** The latest payments on this network. `?limit=` up to 200, for the spending chart on Home. */
export async function GET(req: Request) {
  const limit = Math.min(200, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 10));
  return (await presenterOnly()) ?? Response.json({ activity: recentPayments(network().key, limit) });
}
