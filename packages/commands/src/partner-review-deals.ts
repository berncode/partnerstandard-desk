// A held review's deal lines on the page of a person at a partner (the joint pipeline, part 2, decision 9): below a
// summary the company sent them, the deals the review listed, as closing kept them (the MAP's "Review deals" tab), for a
// person with See all shared deals. The person's own command, read only: it checks their standing itself on every call
// (`viewStanding`), records no event and writes nothing. The summary's own link (`/r`, `openSharedSummary`) never shows
// these lines (point 9). What the person may read is decided here, field by field, as a new object: no value, no
// `updatedBy`, no id but the deal's, which keys a row as on their shared deals.
import { keptDealLines, previousKept, type DealLine, type DealLineChange, type IsoDate, type StageChoice } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { z } from 'zod';
import { meets } from './access';
import type { Actor } from './actor';
import type { Deps } from './deps';
import { ownType, viewStanding, viewUnavailable } from './partner-standing';
import { invalid, ok, type CommandResult, type Failure } from './result';

const id = z.string().min(1).max(64);
const reviewInput = z.object({ mapId: id, reviewId: id }).strict();

/** A summary not (or no longer) sent to the person, or not their company's: the summary's own answer (`readSentSummary`). */
const SUMMARY_GONE: Failure = { ok: false, error: 'not_found', message: COPY.PARTNER_SUMMARY_GONE };

/**
 * One line as the person at the partner reads it. [builder's call] (decision 9) The customer, the deal, its stage and
 * since (the design's line has it, though the shared list keeps the day off: pre-flight 19), the next step, both owners'
 * names and the mark, and the deal's id to key the row, as the shared deals already show it. Costs if wrong: one field.
 */
export interface SharedReviewDealLine {
  dealId: string;
  customer: string;
  name: string;
  /** The deal's own stage as the review kept it: one of the four stages, or won or lost. Never a partner's stage. */
  stage: StageChoice;
  /** Open: the day it got to its stage; won or lost: the day it closed. Null when not known. */
  since: IsoDate | null;
  nextStep: string;
  /** The typed name of our owner, as kept. */
  ourOwner: string;
  /** The People name of the partner's owner as it was that day; '' for nobody. */
  partnerOwner: string;
  /** "New" or "Moved from" against the review before; null for none. */
  change: DealLineChange | null;
}

export interface SharedReviewDeals {
  /** The open deals, in the order the review kept them. */
  open: SharedReviewDealLine[];
  /** Won or lost since the review before. */
  closed: SharedReviewDealLine[];
}

const sharedLine = (l: DealLine): SharedReviewDealLine => ({
  dealId: l.dealId, customer: l.customer, name: l.name, stage: l.stage, since: l.since, nextStep: l.nextStep, ourOwner: l.ourOwner,
  partnerOwner: l.partnerOwner, change: l.change === null ? null : l.change.kind === 'new' ? { kind: 'new' } : { kind: 'moved', from: l.change.from },
});

/**
 * A held review's deal lines, by its MAP and review ids (never a token), checked in this order: the input; the person's
 * standing with Review summaries (`ACCESS_NEEDED`), as the summary these lines sit below; the MAP listed for a partner
 * type of their own company and of the company's owner (`ownType`), and a working summary link for the review, else the
 * summary's "no longer shared"; then See all shared deals on the link row and the session, else null, without reading
 * the MAP. [builder's call] (decision 9) Null rather than `forbidden`, so an untick of See all shared deals never ends a
 * session through it, and only below a summary still shared. Costs if wrong: one condition each. Then the MAP is read:
 * in the trash, the summary is gone too; a file that can't be used answers unavailable, never `forbidden`. The review
 * must be held, with its day; one whose row the store couldn't read can't be shown now, as its summary answers
 * [builder's call, as `summaryViewFor`. Costs if wrong: "no longer shared" where it is only unreadable]. Its lines, marked
 * against the review before (`keptDealLines`, the company's page's own function); null when it kept none, whatever the
 * cause. A store that throws is the page's (`guarded`). Records no event.
 */
export async function readReviewDealsInView(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<SharedReviewDeals | null>> {
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) return invalid();
  const who = await viewStanding(deps, actor, 'partnerView.reviewDeals');
  if (!who.ok) return who;
  const s = who.standing;
  const { mapId, reviewId } = parsed.data;
  const entry = await deps.directory.map(mapId);
  if (!entry || !ownType(s, entry)) return SUMMARY_GONE;
  if (!(await deps.reviewLinks.activeFor(entry.ownerUserId, mapId, reviewId))) return SUMMARY_GONE;
  if (!meets(s.link.access, 'sharedDeals') || !meets(s.named.access, 'sharedDeals')) return ok(null);
  const read = await deps.maps.read({ fileId: entry.fileId });
  if (!read.ok) return read.error === 'file_not_found' ? SUMMARY_GONE : viewUnavailable(read.error);
  const plan = read.snapshot.value;
  const review = plan.reviews.find((r) => r.id === reviewId);
  if (!review) return read.snapshot.issues.length > 0 ? viewUnavailable() : SUMMARY_GONE;
  if (review.state !== 'held' || review.heldOn === null) return SUMMARY_GONE;
  const kept = plan.reviewDeals.filter((d) => d.reviewId === review.id);
  if (kept.length === 0) return ok(null);
  const lines = keptDealLines(kept, previousKept(plan, review));
  return ok({ open: lines.open.map(sharedLine), closed: lines.closed.map(sharedLine) });
}
