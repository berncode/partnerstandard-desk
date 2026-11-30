// New for PartnerStandard Desk (reviews spec 6): the Reviews page's list. Coming and overdue first, then prep started, then the
// ones later, then the held ones (newest first), then the MAPs that couldn't be read. Each line opens its review.
import type { ReviewLine } from '@partner-desk/commands';
import type { IsoDate } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { formatMapDate } from '@/maps/format';
import { mapPath } from '@/maps/plan-card';
import { reviewPath } from './review-model';

export interface ReviewGroups {
  coming: ReviewLine[];
  prep: ReviewLine[];
  later: ReviewLine[];
  held: ReviewLine[];
  unreadable: ReviewLine[];
}

/** The lines in their groups. `listReviews` sorts by date, soonest first; held ones are turned around here. */
export function groupReviews(lines: ReviewLine[]): ReviewGroups {
  const by = (keep: (l: ReviewLine) => boolean) => lines.filter((l) => !l.unreadable && keep(l));
  return {
    coming: by((l) => l.state === 'coming' || l.state === 'overdue'),
    prep: by((l) => l.state === 'prep'),
    later: by((l) => l.state === 'later'),
    held: by((l) => l.state === 'held').sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.horizon - a.horizon),
    unreadable: lines.filter((l) => l.unreadable),
  };
}

function lineText(line: ReviewLine, today: IsoDate): string {
  const date = line.date ? formatMapDate(line.date, today) : '';
  if (line.state === 'overdue') return COPY.REVIEWS_OVERDUE_SINCE(date);
  if (line.state === 'held') return COPY.REVIEW_HELD_ON(date);
  return COPY.REVIEW_ON(date);
}

function Group({ title, lines, today }: { title: string; lines: ReviewLine[]; today: IsoDate }) {
  if (lines.length === 0) return null;
  return (
    <section aria-label={title} className="min-w-0">
      <div className="flex items-center gap-2 border-b border-line pb-2">
        <h2 className="text-[13px] font-semibold tracking-[-0.005em] text-ink">{title}</h2>
        <span aria-hidden className="inline-flex h-[17px] min-w-[18px] items-center justify-center rounded bg-surface-2 px-1.5 text-[11px] font-semibold tabular-nums text-ink-3">
          {lines.length}
        </span>
      </div>
      <ul className="divide-y divide-line">
        {lines.map((l) => (
          <li key={`${l.mapId}-${l.reviewId ?? l.horizon}-${l.state}`}>
            <Link href={reviewPath(l.mapId, l.state === 'held' ? l.reviewId : null)}
              className="group -mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-[5px] px-2 py-2 text-[13px] outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-brand">
              <span className="min-w-0 font-medium text-ink break-words">{l.displayName}</span>
              <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-ink-3">
                <span>{COPY.REVIEWS_HORIZON(l.horizon)} · {lineText(l, today)}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-3/70 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-2" aria-hidden />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The Reviews page's lists; the empty sentence when there is no line at all. */
export function ReviewList({ lines, today }: { lines: ReviewLine[]; today: IsoDate }) {
  if (lines.length === 0) {
    return <p className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-xs text-ink-2">{COPY.REVIEWS_EMPTY}</p>;
  }
  const groups = groupReviews(lines);
  return (
    <div className="grid max-w-4xl gap-7">
      <Group title={COPY.REVIEWS_COMING} lines={groups.coming} today={today} />
      <Group title={COPY.REVIEWS_PREP} lines={groups.prep} today={today} />
      <Group title={COPY.REVIEWS_LATER} lines={groups.later} today={today} />
      <Group title={COPY.REVIEWS_HELD} lines={groups.held} today={today} />
      {groups.unreadable.length > 0 && (
        <section aria-labelledby="review-problems" className="rounded-md border border-warn-border bg-warn-soft px-3.5 py-2.5 text-xs text-warn">
          <h2 id="review-problems" className="font-semibold">{COPY.REVIEWS_PROBLEMS}</h2>
          <ul className="mt-1.5 space-y-1">
            {groups.unreadable.map((l) => (
              <li key={l.mapId} className="break-words">
                <Link href={mapPath(l.mapId)} className="font-medium underline">{l.displayName}</Link>: {COPY.REVIEWS_CANT_OPEN}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
