import { addToQueue } from '@/lib/treasury/queue';

export const dynamic = 'force-dynamic';

/** The request form's only action: add a line to the queue. It cannot start a payment. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; text?: string };
  const result = addToQueue(String(body.name ?? ''), String(body.text ?? ''));
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
