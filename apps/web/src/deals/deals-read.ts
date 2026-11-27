import type { Currency, Deal, PartnerBook } from '@partner-desk/core';
import type { RowIssue } from '@partner-desk/storage';
import type { DealPartner } from './deals-page';

interface Failure { ok: false; error: string; message: string }
type Read<T> = { ok: true; value: T } | Failure;

/**
 * What the Deals page makes of its two reads: why it can't show, or the deals with their partners, and the rows of
 * each file the store couldn't read.
 */
export type DealsPageData =
  | { ok: false; failure: Failure; partnersFile: boolean }
  | { ok: true; deals: Deal[]; currency: Currency | null; partners: DealPartner[]; dealIssues: RowIssue[]; partnerIssues: RowIssue[] };

/**
 * Either read refused is a failure to show, never an empty list that looks like "no deals". The deals' failure comes
 * first; a refused Partner book is the Partners file's.
 */
export function dealsPageData(
  deals: Read<{ value: { deals: Deal[] }; issues: RowIssue[]; currency?: Currency | null }>,
  book: Read<{ value: PartnerBook; issues: RowIssue[] }>,
): DealsPageData {
  if (!deals.ok) return { ok: false, failure: deals, partnersFile: false };
  if (!book.ok) return { ok: false, failure: book, partnersFile: true };
  const partners = book.value.value.partners.flatMap((p) => {
    const account = book.value.value.accounts.find((a) => a.id === p.accountId);
    return account ? [{ id: p.id, accountId: account.id, company: account.company, partnerType: p.partnerType }] : [];
  });
  return {
    ok: true, deals: deals.value.value.deals, currency: deals.value.currency ?? null, partners,
    dealIssues: deals.value.issues, partnerIssues: book.value.issues,
  };
}
