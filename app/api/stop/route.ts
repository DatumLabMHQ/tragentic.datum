import { presenterOnly } from '@/lib/treasury/auth';
import { isStopped, setStopped } from '@/lib/treasury/pay';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const body = (await req.json().catch(() => ({}))) as { on?: boolean };
  setStopped(Boolean(body.on), 'presenter');
  return Response.json({ stopped: isStopped() });
}
