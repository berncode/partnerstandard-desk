// The lines of a business review's section "Deals" (the joint pipeline, part 2): the partner type's open deals by name in
// stage order, marked against the copy the last review kept, and the deals won or lost since. Pure: no I/O. A line holds
// no value (Method, not a CRM). Closing a review keeps a copy of the lines (the MAP's "Review deals" tab).
import type { Deal } from '../deals/types';
import { openByStage, openStage, stageChoiceOf, stageSinceOf, type StageChoice } from '../deals/stages';
import type { IsoDate } from '../partners/types';
import type { MapRows } from '../maps/types';
import type { MapReview, ReviewDeal } from './types';

/** A line as a held review keeps it: the row of the "Review deals" tab without its own id and its review. */
export type KeptLine = Omit<ReviewDeal, 'id' | 'reviewId'>;

/** What a line says against the copy the last review kept: not in it (new), or at another stage there. */
export type DealLineChange = { kind: 'new' } | { kind: 'moved'; from: StageChoice };

/** A line as the section shows it. `change` is null for a won or lost line and for a review with no copy before it. */
export interface DealLine extends KeptLine {
  change: DealLineChange | null;
}

export interface DealLines {
  /** Open deals: in stage order, then as the Deals list orders them. */
  open: DealLine[];
  /** Won or lost since the last review. */
  closed: DealLine[];
}

export interface LiveDealLinesInput {
  deals: readonly Deal[];
  partnerId: string;
  /** The day the horizon started: deals won or lost on or after it are listed. */
  from: IsoDate;
  /** People id to name, the partner account's people. */
  partnerOwners: Readonly<Record<string, string>>;
  /** What the review before kept (`previousKept`); [] for none. */
  previous: readonly ReviewDeal[];
}

const isClosedStage = (stage: StageChoice): boolean => stage === 'won' || stage === 'lost';

/**
 * The mark of an open line: a deal not in the copy before it is New; at another stage there, Moved from it. No copy
 * before it, no mark [builder's call, decision 6: with nothing to compare against, a mark would be a guess. Costs if
 * wrong: the deals new after a review with an empty list carry no New].
 */
function changeOf(dealId: string, stage: StageChoice, previous: readonly ReviewDeal[]): DealLineChange | null {
  if (previous.length === 0) return null;
  const before = previous.find((p) => p.dealId === dealId);
  if (!before) return { kind: 'new' };
  return before.stage === stage ? null : { kind: 'moved', from: before.stage };
}

const line = (kept: KeptLine, change: DealLineChange | null): DealLine => ({
  dealId: kept.dealId, customer: kept.customer, name: kept.name, stage: kept.stage, since: kept.since, nextStep: kept.nextStep,
  ourOwner: kept.ourOwner, partnerOwner: kept.partnerOwner, change,
});

/**
 * The lines of a review in prep. Open: the partner type's open deals in the board's order (`openByStage`), at the stage
 * every screen shows, since the day it got there. Won or lost: every deal closed on or after `from`, newest day first,
 * then by customer, since the day it closed [builder's call: no last day, because core stamps Closed on with the UTC
 * day, and a last day in the owner's day would drop a deal won in the meeting for an owner west of UTC. Costs if wrong:
 * a deal closed after the review's day shows in this review too]. A deal the last review listed as won or lost, the
 * same, is left out, so one won in the meeting shows in that review and not again in the next [builder's call, costs
 * one filter]. The order within a stage is the board's (newest update first); closed lines go newest day first, then by
 * customer [builder's call; costs if wrong: a different order on one list]. The partner's owner is the People name, else
 * empty [builder's call; costs if wrong: a deal whose owner left the account shows no partner owner].
 */
export function liveDealLines(input: LiveDealLinesInput): DealLines {
  const { partnerId, from, partnerOwners, previous } = input;
  const deals = input.deals.filter((d) => d.partnerId === partnerId);
  const ownerOf = (d: Deal): string => (d.partnerOwnerId === null ? '' : partnerOwners[d.partnerOwnerId] ?? '');
  const base = (d: Deal): Omit<KeptLine, 'stage' | 'since'> => ({
    dealId: d.id, customer: d.customer, name: d.name, nextStep: d.nextStep, ourOwner: d.ourOwner, partnerOwner: ownerOf(d),
  });
  const open = openByStage(deals).flatMap((column) => column.deals).map((d) => {
    const stage = openStage(d)!;
    return line({ ...base(d), stage, since: stageSinceOf(d) }, changeOf(d.id, stage, previous));
  });
  // Listed before: the same stage on the same day, so a deal reopened and won again on a later day is listed again.
  const listedBefore = (d: Deal, stage: StageChoice) => previous.some((p) => p.dealId === d.id && p.stage === stage && p.since === d.closedOn);
  const closed = deals
    .filter((d) => d.status !== 'open' && d.closedOn !== null && d.closedOn >= from && !listedBefore(d, stageChoiceOf(d)))
    // The customers compared in English, never the reader's language: the lines are made on the server and again in the
    // browser, and closing keeps them in the order the person saw.
    .sort((a, b) => b.closedOn!.localeCompare(a.closedOn!) || a.customer.localeCompare(b.customer, 'en'))
    .map((d) => line({ ...base(d), stage: stageChoiceOf(d), since: d.closedOn }, null));
  return { open, closed };
}

/** A held review's kept lines, in the file's order, marked against the review before it. */
export function keptDealLines(kept: readonly ReviewDeal[], previous: readonly ReviewDeal[]): DealLines {
  const open: DealLine[] = [];
  const closed: DealLine[] = [];
  for (const k of kept) {
    if (isClosedStage(k.stage)) closed.push(line(k, null));
    else open.push(line(k, changeOf(k.dealId, k.stage, previous)));
  }
  return { open, closed };
}

/** The rows closing keeps: the open lines, then the closed ones, without their marks. */
export function dealLineRows(lines: DealLines): KeptLine[] {
  return [...lines.open, ...lines.closed].map((l): KeptLine => ({
    dealId: l.dealId, customer: l.customer, name: l.name, stage: l.stage, since: l.since, nextStep: l.nextStep, ourOwner: l.ourOwner,
    partnerOwner: l.partnerOwner,
  }));
}

/** The lines the held review just below this one kept (the review of the nearest earlier horizon); [] for the first. */
export function previousKept(plan: Pick<MapRows, 'reviews' | 'reviewDeals'>, review: Pick<MapReview, 'horizon'>): ReviewDeal[] {
  const before = plan.reviews.filter((r) => r.state === 'held' && r.horizon < review.horizon).sort((a, b) => b.horizon - a.horizon)[0];
  return before ? plan.reviewDeals.filter((d) => d.reviewId === before.id) : [];
}
