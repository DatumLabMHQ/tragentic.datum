import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { isPresenterToken, PRESENTER_COOKIE } from '@/lib/treasury/auth';

export const dynamic = 'force-dynamic';

/** The presenter opens this once on the laptop. It sets the cookie that unlocks the console. */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params;
  if (!isPresenterToken(token)) return new Response('That unlock link is not valid.', { status: 401 });
  (await cookies()).set(PRESENTER_COOKIE, token, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 7 });
  redirect('/');
}
