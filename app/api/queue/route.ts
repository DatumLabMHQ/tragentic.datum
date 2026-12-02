import { presenterOnly } from '@/lib/treasury/auth';
import { listQueue, releaseFromQueue, skipInQueue } from '@/lib/treasury/queue';

export const dynamic = 'force-dynamic';

export async function GET() {
  return (await presenterOnly()) ?? Response.json(listQueue());
}

export async function POST(req: Request) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const body = (await req.json().catch(() => ({}))) as { id?: string; action?: string };
  if (body.action === 'skip') { skipInQueue(String(body.id)); return Response.json({ ok: true }); }
  const result = releaseFromQueue(String(body.id));
  return Response.json(result, { status: result.ok ? 200 : 409 });
}
