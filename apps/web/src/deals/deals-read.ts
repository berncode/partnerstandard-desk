import { DEFAULT_REGISTRATION_RULES, type Currency, type Deal, type DealFlow, type PartnerBook, type Registration, type RegistrationRules } from '@partner-desk/core';
import type { RowIssue } from '@partner-desk/storage';
import type { DealPartner } from './deals-page';
import type { DealPerson } from './registration-rows';

interface Failure { ok: false; error: string; message: string }
type Read<T> = { ok: true; value: T } | Failure;

/**
 * What the Deals page makes of its two reads: why it can't show, or the deals with their partners, and the rows of
 * each file the store couldn't read.
 */
export type DealsPageData =
  | { ok: false; failure: Failure; partnersFile: boolean }
  | {
    ok: true; deals: Deal[]; currency: Currency | null; partners: DealPartner[]; dealIssues: RowIssue[]; partnerIssues: RowIssue[];
    registrations: Registration[]; rules: RegistrationRules;
    /** The partner types' deal-flow agreements, for who leads each board card's stage. */
    flows: DealFlow[];
    /** The page names who registered: names and ids only, never an address. */
    people: DealPerson[];
  };

/**
 * Either read refused is a failure to show, never an empty list that looks like "no deals". The deals' failure comes
 * first; a refused Partner book is the Partners file's.
 */
export function dealsPageData(
  deals: Read<{ value: { deals: Deal[]; registrations: Registration[]; dealFlows: DealFlow[] }; issues: RowIssue[]; currency?: Currency | null; rules?: RegistrationRules }>,
  book: Read<{ value: PartnerBook; issues: RowIssue[] }>,
): DealsPageData {
  if (!deals.ok) return { ok: false, failure: deals, partnersFile: false };
  if (!book.ok) return { ok: false, failure: book, partnersFile: true };
  const partners = book.value.value.partners.flatMap((p) => {
    const account = book.value.value.accounts.find((a) => a.id === p.accountId);
    // Still running: not at Exit and not marked exited. The partner type pick of a CRM deal lists the running ones first.
    return account ? [{ id: p.id, accountId: account.id, company: account.company, partnerType: p.partnerType, active: p.stage !== 'exit' && !p.exitedDate }] : [];
  });
  return {
    ok: true, deals: deals.value.value.deals, currency: deals.value.currency ?? null, partners,
    dealIssues: deals.value.issues, partnerIssues: book.value.issues,
    registrations: deals.value.value.registrations, flows: deals.value.value.dealFlows, rules: deals.value.rules ?? DEFAULT_REGISTRATION_RULES,
    people: book.value.value.people.map((p) => ({ id: p.id, name: p.name })),
  };
}
