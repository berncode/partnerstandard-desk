// The personal link's browser session cookie and address. The person is found through the commands
// (`resolvePartnerSession`); the cookie only carries the session's token.

export const PARTNER_COOKIE = 'pd_p';
export const PARTNER_PATH = '/p';

/** Browsers cap cookie lifetimes at 400 days; the server decides expiry, as the plan links' cookie does. */
const COOKIE_MAX_AGE_SECONDS = 400 * 86_400;

/** httpOnly, SameSite=Lax, Secure on https, and sent only under /p. */
export function partnerCookieOptions(appUrl: string) {
  return { httpOnly: true as const, sameSite: 'lax' as const, secure: appUrl.startsWith('https://'), path: PARTNER_PATH as '/p', maxAge: COOKIE_MAX_AGE_SECONDS };
}

/** A personal link: always on the app's own address (APP_URL), never on the host a request came in on. */
export const partnerLinkUrl = (appUrl: string, token: string): string => `${appUrl.replace(/\/+$/, '')}${PARTNER_PATH}/${token}`;
