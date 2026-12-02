import { presenterOnly } from '@/lib/treasury/auth';
import { listRecordings } from '@/lib/treasury/recordings';

export const dynamic = 'force-dynamic';

export async function GET() {
  return (await presenterOnly()) ?? Response.json({ recordings: listRecordings() });
}
