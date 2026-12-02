import { presenterOnly } from '@/lib/treasury/auth';
import { loadRecording } from '@/lib/treasury/recordings';

export const dynamic = 'force-dynamic';

export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const recording = loadRecording((await ctx.params).name);
  return recording ? Response.json(recording) : Response.json({ error: 'No such recording.' }, { status: 404 });
}
