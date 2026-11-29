// The personal link's browser session cookie and address. The person is found through the commands
// (`resolvePartnerSession`); the cookie only carries the session's token.
import type { ViewKind } from '@partner-desk/core';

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

/**
 * The one view's addresses (decision 6): one per kind, each deep-linkable, each refusing a kind the person may not open
 * with a note inside the frame. All under /p, so the session's cookie reaches them.
 */
export const VIEW_PATHS: Readonly<Record<ViewKind, string>> = { deals: '/p/deals', plan: '/p/plan', cases: '/p/cases', reviews: '/p/reviews' };
export const planPath = (mapId: string): string => `${PARTNER_PATH}/plan/${mapId}`;
export const planPresentPath = (mapId: string): string => `${PARTNER_PATH}/plan/${mapId}/present`;
export const casePath = (caseId: string): string => `${PARTNER_PATH}/cases/${caseId}`;
export const summaryPath = (mapId: string, reviewId: string): string => `${PARTNER_PATH}/reviews/${mapId}/${reviewId}`;
