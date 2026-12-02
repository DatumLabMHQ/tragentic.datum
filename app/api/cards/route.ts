import { presenterOnly } from '@/lib/treasury/auth';
import { listVault, mainCode, readVault } from '@/lib/treasury/vault';

export const dynamic = 'force-dynamic';

export async function GET() {
  return (await presenterOnly()) ?? Response.json({ cards: listVault() });
}

/** Shows one code in full, to the presenter only, when they ask for exactly that card. */
export async function POST(req: Request) {
  const locked = await presenterOnly();
  if (locked) return locked;
  const body = (await req.json().catch(() => ({}))) as { requestId?: string };
  const entry = readVault(String(body.requestId ?? ''));
  if (!entry) return Response.json({ error: 'No such card.' }, { status: 404 });
  return Response.json({ code: mainCode(entry.redemption), everything: entry.redemption }, { headers: { 'cache-control': 'no-store' } });
}
