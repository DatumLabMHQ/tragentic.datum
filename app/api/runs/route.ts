import { startRun } from '@/lib/treasury/agent';
import { presenterOnly } from '@/lib/treasury/auth';
import { network } from '@/lib/treasury/config';
import { activeRun, recentRuns } from '@/lib/treasury/runs';

export const dynamic = 'force-dynamic';

export async function GET() {
  return (await presenterOnly()) ?? Response.json({ runs: recentRuns(network().key, 30) });
}

/** Sends one request to the treasurer. One request runs at a time, like the queue in the talk. */
export async function POST(req: Request) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const body = (await req.json().catch(() => ({}))) as { prompt?: string };
  const prompt = String(body.prompt ?? '').trim();
  if (!prompt) return Response.json({ error: 'Type a request first.' }, { status: 400 });
  const busy = activeRun(network().key);
  if (busy && Date.now() - busy.created_at < 25 * 60 * 1000) return Response.json({ error: 'The treasurer is still working on the last request.', runId: busy.id }, { status: 409 });
  const { runId } = startRun(prompt, 'console');
  return Response.json({ runId });
}
