'use client';

// New for PartnerStandard Desk (reviews spec 4.1): one of This week's four sections. A card with a heading, its lines (at most
// ten, then "Show all") or its one empty line. The lines are the caller's: it gets the limit and draws up to it.
import { COPY } from '@partner-desk/copy';
import type { LucideIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

/** Each section shows this many lines before "Show all" [builder's call, spec 4.1]. */
export const WEEK_LINE_LIMIT = 10;

export function Section({ icon: Icon, title, empty, total, children }: {
  icon: LucideIcon;
  title: string;
  /** The one line an empty section shows. */
  empty: string;
  /** How many lines the section has in all. */
  total: number;
  /** Draws the lines, at most `limit` of them. */
  children: (limit: number) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="min-w-0 rounded-[10px] border border-line bg-surface px-3 pb-1.5 shadow-xs md:px-3.5 print:shadow-none">
      <div className="-mx-3 flex items-center gap-2 border-b border-line px-3 py-2.5 md:-mx-3.5 md:px-3.5">
        <Icon aria-hidden className="size-4 shrink-0 text-ink-2" />
        <h2 id={headingId} className="text-sm font-semibold tracking-[-0.01em] text-ink">{title}</h2>
        {total > 0 && (
          <span aria-hidden className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-surface-2 px-1.5 text-xs font-semibold tabular-nums text-ink-2">
            {total}
          </span>
        )}
      </div>
      {total === 0 ? (
        <p className="py-2.5 text-xs text-ink-3">{empty}</p>
      ) : (
        <>
          {children(all ? Infinity : WEEK_LINE_LIMIT)}
          {total > WEEK_LINE_LIMIT && (
            <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)}
              className="mt-1.5 min-h-9 rounded text-xs font-medium text-brand-strong outline-none hover:underline focus-visible:desk-focus md:min-h-7">
              {all ? COPY.WEEK_SHOW_FEWER : COPY.WEEK_SHOW_ALL}
            </button>
          )}
        </>
      )}
    </section>
  );
}
