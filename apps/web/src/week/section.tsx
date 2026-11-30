'use client';

// New for PartnerStandard Desk (reviews spec 4.1): one of This week's four sections. A card with a heading, its lines (at most
// ten, then "Show all") or its one empty line. The lines are the caller's: it gets the limit and draws up to it.
import { COPY } from '@partner-desk/copy';
import { useId, useState, type ReactNode } from 'react';
import { cn } from '@/ui/cn';

/** Each section shows this many lines before "Show all" [builder's call, spec 4.1]. */
export const WEEK_LINE_LIMIT = 10;

export function Section({ title, empty, total, className, children }: {
  title: string;
  /** The one line an empty section shows. */
  empty: string;
  /** How many lines the section has in all. */
  total: number;
  className?: string;
  /** Draws the lines, at most `limit` of them. */
  children: (limit: number) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('min-w-0', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id={headingId} className="truncate text-[13px] font-semibold tracking-[-0.005em] text-ink">{title}</h2>
          {total > 0 && (
            <span aria-hidden className="inline-flex h-[17px] min-w-[18px] shrink-0 items-center justify-center rounded bg-surface-2 px-1.5 text-[11px] font-semibold tabular-nums text-ink-3">
              {total}
            </span>
          )}
        </div>
      </div>
      {total === 0 ? (
        <p className="py-2.5 text-xs text-ink-3">{empty}</p>
      ) : (
        <>
          {children(all ? Infinity : WEEK_LINE_LIMIT)}
          {total > WEEK_LINE_LIMIT && (
            <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)}
              className="mt-1.5 rounded text-xs font-medium text-brand-strong outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand">
              {all ? COPY.WEEK_SHOW_FEWER : COPY.WEEK_SHOW_ALL}
            </button>
          )}
        </>
      )}
    </section>
  );
}
