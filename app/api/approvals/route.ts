import { presenterOnly } from '@/lib/treasury/auth';
import { resolveApproval } from '@/lib/treasury/pay';

export const dynamic = 'force-dynamic';

/** The backup for a dead phone: the presenter resolves an approval from the laptop. */
export async function POST(req: Request) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const body = (await req.json().catch(() => ({}))) as { approvalId?: string; verdict?: string };
  if (!body.approvalId || (body.verdict !== 'approved' && body.verdict !== 'rejected')) return Response.json({ error: 'Choose approve or reject.' }, { status: 400 });
  const after = resolveApproval(body.approvalId, body.verdict, 'presenter laptop');
  return after ? Response.json({ status: after.status }) : Response.json({ error: 'That request is no longer waiting.' }, { status: 404 });
}
