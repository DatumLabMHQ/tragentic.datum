// Who may do what over HTTP. The server listens on the local network so that a phone can reach the
// approval page, which means everything else has to be locked:
//   - the presenter's console and every action on it need the presenter cookie
//   - the approval page needs the approver token in its address
//   - the request form and the test-network audit CSV are open, and can only add to a queue or read
import { timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export const PRESENTER_COOKIE = 'treasurer_presenter';

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function isPresenterToken(value: string | undefined | null): boolean {
  const want = process.env.PRESENTER_TOKEN?.trim();
  return Boolean(want && value && same(value, want));
}

export function isApproverToken(value: string | undefined | null): boolean {
  const want = process.env.APPROVER_TOKEN?.trim();
  return Boolean(want && value && same(value, want));
}

export async function isPresenter(): Promise<boolean> {
  return isPresenterToken((await cookies()).get(PRESENTER_COOKIE)?.value);
}

/** For route handlers: returns a 401 response when the caller is not the presenter. */
export async function presenterOnly(): Promise<Response | null> {
  return (await isPresenter()) ? null : Response.json({ error: 'This page is locked. Open the unlock link on the presenter laptop.' }, { status: 401 });
}
