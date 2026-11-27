// What the Deals file's registrations are compared by: the same customer, and one person's earlier registration of it.
import type { IsoDate } from '../partners/types';
import { sameCompany } from '../website';
import type { Registration } from './registrations';
import type { Deal, DealBook } from './types';

type Customer = { customer: string; customerWebsite: string };

/** The same customer: the same domain when both have a website, else the same name without legal forms. */
export function sameCustomer(a: Customer, b: Customer): boolean {
  return sameCompany({ website: a.customerWebsite, company: a.customer }, { website: b.customerWebsite, company: b.customer });
}

/**
 * The same person's earliest registration of the same customer that blocks a new one: waiting, or accepted while
 * `book.deals` holds its dealId with status 'open' (also after protectedUntil). Declined, or accepted with a deal that is
 * won, lost or not in the book: not blocking. Null when none blocks.
 * [builder's call] A deal row the store could not read is not in the book, so it counts as no longer on the list. Costs
 * if wrong: a hand-edited deal row lets one second registration of that customer through, which the company answers
 * as any other.
 */
export function earlierRegistration(
  book: DealBook, values: { registeredById: string } & Customer,
): Registration | null {
  let earliest: Registration | null = null;
  for (const row of book.registrations) {
    if (row.registeredById !== values.registeredById || row.state === 'declined' || !sameCustomer(row, values)) continue;
    if (row.state === 'accepted' && !book.deals.some((deal) => deal.id === row.dealId && deal.status === 'open')) continue;
    if (earliest === null || row.registeredAt < earliest.registeredAt) earliest = row;
  }
  return earliest;
}

export interface RegistrationConflicts { deals: Deal[]; registrations: Registration[] }

/**
 * Every other deal and every other registration (any partner, any state) of the same customer, except the deal this
 * registration became. A deal that another listed registration became is left out of the deals: one claim is one line,
 * the registration's, which says who registered it and when. Registrations earliest first. Null for an unknown id.
 */
export function registrationConflicts(book: DealBook, registrationId: string): RegistrationConflicts | null {
  const subject = book.registrations.find((row) => row.id === registrationId);
  if (subject === undefined) return null;
  const registrations = book.registrations
    .filter((row) => row.id !== subject.id && sameCustomer(row, subject))
    .sort((a, b) => a.registeredAt.localeCompare(b.registeredAt));
  const listed = new Set(registrations.map((row) => row.dealId).filter((id) => id !== null));
  return {
    deals: book.deals.filter((deal) => deal.id !== subject.dealId && !listed.has(deal.id) && sameCustomer(deal, subject)),
    registrations,
  };
}

/** The registration a deal came from; null when it did not come from one. */
export function registrationOfDeal(book: DealBook, dealId: string): Registration | null {
  return book.registrations.find((row) => row.dealId === dealId) ?? null;
}

/** Waiting ones, earliest answerBy first. */
export function waitingRegistrations(book: DealBook): Registration[] {
  return book.registrations.filter((row) => row.state === 'waiting').sort((a, b) => a.answerBy.localeCompare(b.answerBy));
}

/**
 * The waiting ones that wait for the company's answer: those of a partner type still in Partners, with its company,
 * earliest answerBy first. This week lists them and the count beside it counts them, so the two always agree; the Deals
 * page lists every waiting row.
 */
export function waitingForAnswer(
  book: DealBook, partners: { partners: ReadonlyArray<{ id: string; accountId: string }>; accounts: ReadonlyArray<{ id: string }> },
): Registration[] {
  return waitingRegistrations(book).filter((row) => {
    const partner = partners.partners.find((p) => p.id === row.partnerId);
    return partner !== undefined && partners.accounts.some((a) => a.id === partner.accountId);
  });
}

export interface Protection { until: IsoDate; ended: boolean; extended: boolean; canExtend: boolean }

/**
 * The protection of an accepted registration; null when it is not accepted, and once its deal is won, lost or gone
 * (owner, 2026-11-27: "Protected until" only while the deal is open). It lasts through the day `until` names.
 */
export function protectionOf(registration: Registration, deal: Deal | null, today: IsoDate): Protection | null {
  if (registration.state !== 'accepted' || registration.protectedUntil === null) return null;
  if (deal === null || deal.status !== 'open') return null;
  const extended = registration.extendedOn !== null;
  return {
    until: registration.protectedUntil,
    ended: today > registration.protectedUntil,
    extended,
    canExtend: !extended,
  };
}
