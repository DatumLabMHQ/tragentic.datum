import { isApproverToken } from '@/lib/treasury/auth';
import { network } from '@/lib/treasury/config';
import { pendingApprovals, resolveApproval } from '@/lib/treasury/pay';
import { formatUsdc } from '@/lib/treasury/rules';

export const dynamic = 'force-dynamic';

const view = (a: { id: string; summary: string; payee: string; amount_micro: string; expires_at: number }) => ({ id: a.id, summary: a.summary, payee: a.payee, amountUsdc: formatUsdc(BigInt(a.amount_micro)), expiresAt: a.expires_at });

/** What the approval page polls: the payments waiting for a person, on this network. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isApproverToken(token)) return Response.json({ error: 'This approval link is not valid.' }, { status: 401 });
  const net = network();
  return Response.json({ network: net.label, money: net.money, pending: pendingApprovals(net.key).map(view), now: Date.now() });
}

export async function POST(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isApproverToken(token)) return Response.json({ error: 'This approval link is not valid.' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { approvalId?: string; verdict?: string; name?: string };
  if (!body.approvalId || (body.verdict !== 'approved' && body.verdict !== 'rejected')) return Response.json({ error: 'Choose approve or reject.' }, { status: 400 });
  const name = String(body.name ?? '').replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 40) || 'the approver';
  const after = resolveApproval(body.approvalId, body.verdict, `phone: ${name}`);
  if (!after) return Response.json({ error: 'That request is no longer waiting.' }, { status: 404 });
  return Response.json({ status: after.status });
}
