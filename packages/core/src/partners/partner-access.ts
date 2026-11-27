// What a person at a partner may do through the personal link. Pure rules.
import type { Partner, PersonRole } from './types';

export const PARTNER_ACCESS = ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'] as const;
export type PartnerAccess = (typeof PARTNER_ACCESS)[number];
/** What part 1 offers on screen and takes in a command. Part 2 widens it. */
export const OFFERED_ACCESS: readonly PartnerAccess[] = ['registerDeals'];

/** The ticks a person starts with, offered kinds only: seller and contact Register deals, sponsor none. */
export function startingAccess(role: PersonRole): PartnerAccess[] {
  const start: PartnerAccess[] = role === 'sponsor' ? [] : ['registerDeals'];
  return start.filter((kind) => OFFERED_ACCESS.includes(kind));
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
