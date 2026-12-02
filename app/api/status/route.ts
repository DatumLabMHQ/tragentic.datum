import { presenterOnly } from '@/lib/treasury/auth';
import { treasuryStatus } from '@/lib/treasury/status';

export const dynamic = 'force-dynamic';

export async function GET() {
  return (await presenterOnly()) ?? Response.json(await treasuryStatus());
}
