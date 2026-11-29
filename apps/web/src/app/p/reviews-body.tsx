// Review summaries in the one view (`/p/reviews`, `/p/reviews/{mapId}/{reviewId}`, and `/p` in place for a person whose
// one kind it is): the summaries the company sent to the person's company, and one summary opened by its MAP and review
// ids. Read only: no field, no action that writes, no event. Everything shown is what `listSentSummaries`,
// `readSentSummary` and `readReviewDealsInView` answered for the session's person; a summary shows through the `/r`
// link's own `SummaryPage`, fed by the very object that link shows (with or without the scorecard, as chosen at the last
// send), and its token or address is never read or shown. Below it, for a person with See all shared deals, the review's
// deal lines, which the `/r` link never shows. `forbidden` ends the session; anything else that fails says it can't be
// shown and keeps it.
import { listSentSummaries, readReviewDealsInView, readSentSummary } from '@partner-desk/commands';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SummaryPage } from '@/app/r/[token]/summary-view';
import { formatMapDate } from '@/maps/format';
import { summaryPath, VIEW_PATHS } from '@/server/partner-session';
import { shareDeps } from '@/server/runtime';
import { dayIn } from '@/ui/dates';
import { ByType, typesOf } from './by-type';
import { ReviewDealsBelow } from './review-deals';
import { BackLink, endIfForbidden, guarded, ViewNote, type ViewRead } from './view';

type Ready = Extract<ViewRead, { kind: 'ready' }>;

/**
 * `/p/reviews`: "Review summaries", one row per summary, newest held first (the command's order): "Review held on 20 Nov
 * 2026", opening the summary, with "Summary sent 21 Nov 2026" below it as its description (the day its current link was
 * made, in the owner's time zone); by partner type when the rows span two. Keyed by the list's own time, so a fresh read
 * replaces what a page kept alive holds. [builder's call] One summary still shows as a list of one row, as one case
 * does: the row says when it was sent. Costs if wrong: one summary in place.
 */
export async function ReviewsBody({ read }: { read: Ready }): Promise<ReactNode> {
  const { person, view } = read;
  const out = await guarded(() => listSentSummaries(person.deps, person.actor, {}));
  await endIfForbidden(read, out);
  if (!out.ok) return <ViewNote title={COPY.PARTNER_REVIEWS_TITLE} text={COPY.PARTNER_VIEW_UNAVAILABLE} />;
  const { summaries, timeZone, now } = out.value;
  return (
    <div key={now}>
      <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_REVIEWS_TITLE}</h1>
      <div className="mt-4">
        <ByType rows={summaries} types={typesOf(view.partnerTypes, summaries)} group="sent-summaries" empty={COPY.PARTNER_REVIEWS_EMPTY} level={2}
          item={(row) => {
            const sent = `summary-sent-${row.mapId}-${row.reviewId}`;
            return (
              <li key={`${row.mapId}/${row.reviewId}`} className="relative grid gap-0.5 px-3 py-2 hover:bg-surface-2">
                <Link href={summaryPath(row.mapId, row.reviewId)} aria-describedby={sent}
                  className="w-fit rounded text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">
                  {/* With its year, as the summary itself says it: a review is read again later. */}
                  {COPY.PARTNER_REVIEW_ROW(formatMapDate(row.heldOn, ''))}
                </Link>
                <p id={sent} className="text-xs text-ink-3">{COPY.PARTNER_REVIEW_SENT(dayIn(row.sentAt, timeZone))}</p>
              </li>
            );
          }} />
      </div>
    </div>
  );
}

/**
 * `/p/reviews/{mapId}/{reviewId}`: the summary as its `/r` link shows it (`readSentSummary` runs the same function as that
 * link), with its print button, and the way back to the list. A summary never sent, no longer sent, of another partner or
 * company, or ids that aren't ones: the same "no longer shared" note, which tells nothing about whether it exists
 * [builder's call]: malformed ids read as a summary no longer shared, never an error page. Costs if wrong: one case.
 * Once the summary shows, the review's deal lines are read for the same person and ids and shown below it
 * (`ReviewDealsBelow`); their `forbidden` ends the session too. [builder's call] Any other failure of that second read,
 * a summary turned off in between included, says in their place that they can't be shown, and the summary stays. Costs
 * if wrong: one note until the page is read again.
 */
export async function SummaryOfReview({ read, mapId, reviewId }: { read: Ready; mapId: string; reviewId: string }): Promise<ReactNode> {
  const { person } = read;
  const out = await guarded(() => readSentSummary(person.deps, person.actor, { mapId, reviewId }, shareDeps()));
  await endIfForbidden(read, out);
  const back = <BackLink href={VIEW_PATHS.reviews}>{COPY.PARTNER_BACK_REVIEWS}</BackLink>;
  if (!out.ok) {
    const gone = out.error === 'not_found' || out.error === 'invalid';
    return <>{back}<ViewNote title={PARTNER_VIEW_LABELS.reviews} text={gone ? COPY.PARTNER_SUMMARY_GONE : COPY.PARTNER_VIEW_UNAVAILABLE} /></>;
  }
  const lines = await guarded(() => readReviewDealsInView(person.deps, person.actor, { mapId, reviewId }));
  await endIfForbidden(read, lines);
  return (
    <>
      {back}
      <SummaryPage view={out.value} />
      <ReviewDealsBelow answer={lines} companyName={read.companyName} partnerName={read.view.partnerName} />
    </>
  );
}
