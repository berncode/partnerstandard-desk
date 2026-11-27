// What a person at a partner may do through the personal link. Pure rules.
import type { Partner, Person, PersonRole } from './types';

export const PARTNER_ACCESS = ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'] as const;
export type PartnerAccess = (typeof PARTNER_ACCESS)[number];
/** Every kind the product offers on screen and takes in a command. */
export const OFFERED_ACCESS: readonly PartnerAccess[] = PARTNER_ACCESS;

/**
 * The ticks a person starts with, the spec's table: seller Register deals; contact all four; sponsor Business case and
 * Review summaries. Shown, never stored, until Send link or Copy link: a person who already has a link keeps exactly the
 * ticks their row holds, and nothing is ticked by itself.
 * [builder's call] (decision 1) No notice tells the company about the three new ticks: each tick's hint says what it
 * opens. Costs if wrong: one line in the panel.
 */
export function startingAccess(role: PersonRole): PartnerAccess[] {
  if (role === 'seller') return ['registerDeals'];
  if (role === 'contact') return [...PARTNER_ACCESS];
  return ['businessCase', 'reviewSummaries'];
}

/** The one view's menu items (part 2, decision 7), in the order the menu shows them. */
export const VIEW_KINDS = ['deals', 'plan', 'cases', 'reviews'] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

/**
 * The menu, in VIEW_KINDS order: deals with Register deals or See all shared deals, the plan when the person holds a
 * partner-side plan link (`hasPlan`), cases with Business case, reviews with Review summaries.
 */
export function viewKindsOf(access: readonly PartnerAccess[], hasPlan: boolean): ViewKind[] {
  const shown: Record<ViewKind, boolean> = {
    deals: access.includes('registerDeals') || access.includes('sharedDeals'),
    plan: hasPlan,
    cases: access.includes('businessCase'),
    reviews: access.includes('reviewSummaries'),
  };
  return VIEW_KINDS.filter((kind) => shown[kind]);
}

/**
 * "Who can see it" on the company's side (part 2, decision 15): the names, in People order, of the account's people whose
 * link opens their page (`opens`, the commands' rule: not turned off, idle or not, and the person still its holder) and
 * ticks See all shared deals. A link of a person no longer in People names nobody.
 */
export function sharedDealsViewers(
  people: readonly Pick<Person, 'id' | 'accountId' | 'name'>[], accountId: string,
  links: readonly { personId: string; access: readonly PartnerAccess[]; opens: boolean }[],
): string[] {
  const seeing = new Set(links.filter((link) => link.opens && link.access.includes('sharedDeals')).map((link) => link.personId));
  return people.filter((p) => p.accountId === accountId && seeing.has(p.id)).map((p) => p.name);
}

/** Kinds once each, in PARTNER_ACCESS order, joined by commas. */
export function encodeAccess(access: readonly PartnerAccess[]): string {
  return PARTNER_ACCESS.filter((kind) => access.includes(kind)).join(',');
}

/** The kinds a text holds, in PARTNER_ACCESS order; names it does not know are skipped. */
export function decodeAccess(text: string): PartnerAccess[] {
  const names = text.split(',').map((name) => name.trim());
  return PARTNER_ACCESS.filter((kind) => names.includes(kind));
}

export type RegisterBlock = 'notSigned' | 'ended';

/**
 * Why a partner cannot take a registration, or null. [builder's call] Any closed partner ('not_now' too) counts as ended.
 * Costs if wrong: one condition.
 */
export function registerBlock(partner: Pick<Partner, 'signedDate' | 'stage' | 'closed'>): RegisterBlock | null {
  // Ended first: a closed partner type is never signed, and "once it is signed" would promise what will not happen.
  if (partner.closed !== null || partner.stage === 'exit') return 'ended';
  if (partner.signedDate === null) return 'notSigned';
  return null;
}
