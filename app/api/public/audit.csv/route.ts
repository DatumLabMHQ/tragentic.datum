import { auditCsv } from '@/lib/treasury/audit';

export const dynamic = 'force-dynamic';

/**
 * The test-network audit log, open to read, for the students' notebook. It carries requests,
 * decisions, reasons and transaction hashes for Base Sepolia only, and never mainnet rows.
 */
export async function GET() {
  return new Response(auditCsv('base-sepolia'), { headers: { 'content-type': 'text/csv; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });
}
