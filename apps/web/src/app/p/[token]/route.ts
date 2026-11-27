import { openPartnerLink } from '@partner-desk/commands';
import { connection, NextResponse } from 'next/server';
import { PARTNER_COOKIE, partnerCookieOptions, PARTNER_PATH } from '@/server/partner-session';
import { appUrl, partnerAccessDeps } from '@/server/runtime';

/**
 * A personal link: swaps the token for a session cookie and redirects, so the token leaves the address bar. Safe for
 * link scanners: opening a link only makes a session (and records the link's use), it writes no registration and reads
 * no file. The cookie holds the session's token, never the link's. Every dead end is a plain note on /p that does not
 * say whether the link ever existed.
 */
export async function GET(_request: Request, ctx: RouteContext<'/p/[token]'>) {
  await connection();
  const { token } = await ctx.params;
  const opened = await openPartnerLink(partnerAccessDeps(), token);
  const base = appUrl();
  const to = (path: string) => {
    const response = NextResponse.redirect(new URL(path, base), 303);
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.set('Cache-Control', 'no-store');
    return response;
  };
  if (opened.kind === 'invalid') return to(`${PARTNER_PATH}?link=invalid`);
  if (opened.kind === 'expired') return to(`${PARTNER_PATH}?link=expired`);
  const response = to(PARTNER_PATH);
  response.cookies.set(PARTNER_COOKIE, opened.sessionToken, partnerCookieOptions(base));
  return response;
}
