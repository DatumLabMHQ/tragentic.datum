import { auditCsv, auditRows, verifyAuditChain } from '@/lib/treasury/audit';
import { presenterOnly } from '@/lib/treasury/auth';
import { network } from '@/lib/treasury/config';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const url = new URL(req.url);
  if (url.searchParams.get('format') === 'csv') {
    return new Response(auditCsv(network().key), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="treasurer-audit-${network().key}.csv"` } });
  }
  const limit = Math.min(Number(url.searchParams.get('limit') ?? 200) || 200, 2000);
  return Response.json({ rows: auditRows({ network: network().key, limit }), chain: verifyAuditChain() });
}
