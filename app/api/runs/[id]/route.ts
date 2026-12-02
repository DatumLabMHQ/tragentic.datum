import { presenterOnly } from '@/lib/treasury/auth';
import { getRun, runEvents } from '@/lib/treasury/runs';

export const dynamic = 'force-dynamic';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const { id } = await ctx.params;
  const run = getRun(id);
  if (!run) return Response.json({ error: 'No such run.' }, { status: 404 });
  const after = Number(new URL(req.url).searchParams.get('after') ?? 0) || 0;
  return Response.json({ run, events: runEvents(id, after) });
}
