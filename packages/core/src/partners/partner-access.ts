// What a person at a partner may do through the personal link. Pure rules.
import type { Partner, PersonRole } from './types';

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
