// The Overview's four checks (owner's design, "The checks"). Pure: each runs on what `OverviewInput` and `OverviewNumbers`
// already hold. A check advises and changes nothing; it never fires from a file that could not be read.
import { categoryOf } from '@partner-desk/method';
import type { Partner } from '../partners/types';
import { dealsWonOf, programOfReview } from './review-lookups';
import type { OverviewNumbers, OverviewInput, ReviewRef } from './types';

export const CHECK_LIMITS = {
  marketReached: 5, // owner, point 1: at least 5 partners reached Qualification or later, none signed
  hypothesisReviews: 2, // owner, point 2: at least 2 reviews in the period say the same hypothesis doesn't hold
  activationDays: 90, // owner, point 3: partners signed 90 days ago or more
  activationShare: 0.5, // owner, point 3: fewer than half of them have a deal
  targetReviews: 3, // owner, point 4: at least 3 reviews in the period with a target for deals won
  targetShare: 0.5, // owner, point 4: more than half of them recorded fewer
} as const;

export type OverviewCheck =
  | { kind: 'marketNoSigned'; marketId: string; reached: string[] }
  | { kind: 'hypothesisDoesntHold'; marketId: string; hypothesisId: string; hypothesisName: string; reviews: ReviewRef[] }
  | { kind: 'signedNoDeal'; programId: string; signed90: string[]; withDeal: string[] }
  | { kind: 'belowTarget'; programId: string; below: ReviewRef[]; of: ReviewRef[] }
  | { kind: 'noActivity'; partners: string[] };

const key = (r: { mapId: string; reviewId: string }) => `${r.mapId}/${r.reviewId}`;

export function overviewChecks(input: OverviewInput, numbers: OverviewNumbers): OverviewCheck[] {
  return [
    ...marketChecks(input), ...hypothesisChecks(input, numbers), ...activationChecks(input, numbers), ...targetChecks(input, numbers),
    ...quietChecks(input),
  ];
}

// Check 5. The paper partnership watch: it holds as of today, whatever the period, and is there only when the list isn't empty.
// The ids come from `quietPartners` (the command gathers its inputs), so a MAP or Deals file that couldn't be read never adds one.
function quietChecks(input: OverviewInput): OverviewCheck[] {
  return input.quiet.length === 0 ? [] : [{ kind: 'noActivity', partners: input.quiet }];
}

// Check 1. Every market of the page, signed or not read: its counts come from the Partners file, which was read.
function marketChecks(input: OverviewInput): OverviewCheck[] {
  const { book } = input;
  const company = new Map(book.accounts.map((a) => [a.id, a.company]));
  const byName = (a: Partner, b: Partner) => (company.get(a.accountId) ?? '').localeCompare(company.get(b.accountId) ?? '') || a.id.localeCompare(b.id);
  const out: OverviewCheck[] = [];
  for (const market of input.markets) {
    const linked = new Set(book.marketLinks.filter((l) => l.marketId === market.marketId).map((l) => l.partnerId));
    const partners = book.partners.filter((p) => linked.has(p.id));
    if (partners.some((p) => p.signedDate !== null)) continue;
    // Open, or closed at that step (the step is kept when a partner is closed).
    const reached = partners.filter((p) => p.step === 'qualification' || p.step === 'map').sort(byName).map((p) => p.id);
    if (reached.length >= CHECK_LIMITS.marketReached) out.push({ kind: 'marketNoSigned', marketId: market.marketId, reached });
  }
  return out;
}

// Check 2. [builder's call] A review's hypothesis is found through its partner's market link whose hypothesisId matches
// today. Costs if wrong: a review that said the hypothesis doesn't hold is missed once that link no longer names it (the
// partner linked again to another hypothesis, or a link whose hypothesisId is null); and a partner linked to two markets
// with the same hypothesis id is checked in both.
function hypothesisChecks(input: OverviewInput, numbers: OverviewNumbers): OverviewCheck[] {
  // The reviews held in the period in the Overview's order (by company name), each with its answers.
  const full = new Map(input.reviews.map((r) => [key(r), r]));
  const reviews = numbers.results.reviews.flatMap((ref) => {
    const review = full.get(key(ref));
    return review === undefined ? [] : [{ ref, review }];
  });
  const out: OverviewCheck[] = [];
  for (const market of input.markets) {
    if (market.hypotheses === null) continue; // an unread market is left out
    for (const h of market.hypotheses) {
      if (h.status === 'dropped') continue;
      const hits = reviews.filter(({ review: r }) =>
        r.hypothesisAnswers.some((a) => a.hypothesisId === h.id && a.answer === 'doesnt_hold') &&
        input.book.marketLinks.some((l) => l.partnerId === r.partnerId && l.marketId === market.marketId && l.hypothesisId === h.id));
      if (hits.length >= CHECK_LIMITS.hypothesisReviews) {
        out.push({ kind: 'hypothesisDoesntHold', marketId: market.marketId, hypothesisId: h.id, hypothesisName: h.name, reviews: hits.map((hit) => hit.ref) });
      }
    }
  }
  return out;
}

// Check 3. Channel and service programs only; runs once the Deals list holds a deal, and never without a readable file.
// [builder's call] It waits for the first deal on the list, so a company that does not use the list is not told all its
// partners are idle. Costs if wrong: a company with no deal yet is never told; the other way, every company that has not
// started the list sees the check, and its row would have to say the list is empty.
function activationChecks(input: OverviewInput, numbers: OverviewNumbers): OverviewCheck[] {
  if (input.deals === null || input.dealsUnread || input.deals.deals.length === 0) return [];
  const out: OverviewCheck[] = [];
  for (const program of input.programs) {
    const category = categoryOf(program.partnerType);
    if (category !== 'channel' && category !== 'service') continue;
    const row = numbers.programs.find((r) => r.programId === program.programId);
    if (row === undefined || row.signed90.length === 0) continue;
    if (row.withDeal.length < row.signed90.length * CHECK_LIMITS.activationShare) {
      out.push({ kind: 'signedNoDeal', programId: program.programId, signed90: row.signed90, withDeal: row.withDeal });
    }
  }
  return out;
}

// Check 4. Only reviews in `input.reviews` count (a MAP that was not read has none there). "Of" is every review of the
// program held in the period with a target for deals won, whatever its actual (the owner's words); "below" is those whose
// actual is a number under the target.
function targetChecks(input: OverviewInput, numbers: OverviewNumbers): OverviewCheck[] {
  const full = new Map(input.reviews.map((r) => [key(r), r]));
  const out: OverviewCheck[] = [];
  for (const program of input.programs) {
    const of: ReviewRef[] = [];
    const below: ReviewRef[] = [];
    for (const ref of numbers.results.reviews) {
      const review = full.get(key(ref))!;
      if (programOfReview(input, review) !== program.programId) continue;
      const n = dealsWonOf(review);
      if (n === null || n.target === null) continue;
      of.push(ref);
      if (n.actual !== null && n.actual < n.target) below.push(ref);
    }
    if (of.length >= CHECK_LIMITS.targetReviews && below.length > of.length * CHECK_LIMITS.targetShare) {
      out.push({ kind: 'belowTarget', programId: program.programId, below, of });
    }
  }
  return out;
}
