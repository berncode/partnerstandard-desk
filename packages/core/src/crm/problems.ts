// The problems a read of the CRM found, one row of the CRM tab each: what a person must see and settle. A row's `desk`
// holds the code: the kind, then a colon and the detail (`stage:DISQUALIFIED`), or the kind alone (`two_partners`).
import type { DealBook } from '../deals/types';

/**
 * stage: the deal's stage has no match (detail: the stage's value). currency: its value is in another currency (the
 * code). partner: its partner company has no match, or no partner type that runs (the CRM company id). type: its
 * account has several partner types and none is picked (the account id). two_partners: it names two partners. same:
 * it may be a deal Desk had before (that deal's id). protected: the CRM no longer names the partner whose registration
 * still protects the deal (the registration's id; read-plan.ts). close_date: it is won in the CRM with no close date
 * there, or one later than today, so it counts in none of the Overview's CRM numbers (no detail).
 */
export const CRM_PROBLEM_KINDS = ['stage', 'currency', 'partner', 'type', 'two_partners', 'same', 'protected', 'close_date'] as const;
export type CrmProblemKind = (typeof CRM_PROBLEM_KINDS)[number];

export type CrmProblem = { crmDealId: string; dealName: string; kind: CrmProblemKind; detail: string };

/**
 * The code a problem row holds in `desk`. [builder's call] `close_date` is the kind alone, as `two_partners`: its detail
 * would be the CRM's later date, and the row would be written again each time a seller moves it. Costs if wrong: none
 * known; a code with a colon reads as well.
 */
export function crmProblemCode(kind: CrmProblemKind, detail = ''): string {
  return kind === 'two_partners' || kind === 'close_date' ? kind : `${kind}:${detail}`;
}

/** The problems on the CRM tab, in its order. A code of a kind Desk doesn't know is skipped. */
export function crmProblems(book: DealBook): CrmProblem[] {
  const problems: CrmProblem[] = [];
  for (const row of book.crm) {
    if (row.kind !== 'problem') continue;
    const colon = row.desk.indexOf(':');
    const kind = colon === -1 ? row.desk : row.desk.slice(0, colon);
    if (!(CRM_PROBLEM_KINDS as readonly string[]).includes(kind)) continue;
    problems.push({ crmDealId: row.crmId, dealName: row.crmName, kind: kind as CrmProblemKind, detail: colon === -1 ? '' : row.desk.slice(colon + 1) });
  }
  return problems;
}
