'use server';

import { endPartnerSession, requestNewPartnerLink } from '@partner-desk/commands';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { PARTNER_COOKIE, PARTNER_PATH } from '@/server/partner-session';
import { partnerAccessDeps, partnerRelinkDeps } from '@/server/runtime';

/**
 * "Send me a link" (decision 10). Rate limited per address and per IP; the answer never says whether the address matched.
 * Without email set up it says so and sends nothing. The IP is the first x-forwarded-for address, as the plan link's
 * renew page takes it.
 */
export async function requestPartnerLink(email: unknown): Promise<{ ok: boolean; message: string }> {
  const forwarded = (await headers()).get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || null;
  return requestNewPartnerLink(partnerRelinkDeps(), { email, ip });
}

/** Sign out: ends this browser's session here and on our side, and goes back to /p. The link still works. */
export async function leavePartnerPage(): Promise<void> {
  const store = await cookies();
  const sessionToken = store.get(PARTNER_COOKIE)?.value;
  if (sessionToken) await endPartnerSession(partnerAccessDeps(), sessionToken);
  store.delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
  redirect(`${PARTNER_PATH}?signed=out`);
}
