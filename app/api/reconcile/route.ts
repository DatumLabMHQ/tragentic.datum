import { presenterOnly } from '@/lib/treasury/auth';
import { reconcile } from '@/lib/treasury/pay';

export const dynamic = 'force-dynamic';

/** Looks a pending payment up by its hash. It never sends anything. */
export async function POST(req: Request) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const body = (await req.json().catch(() => ({}))) as { requestId?: string };
  return Response.json(await reconcile(String(body.requestId ?? '')));
}
