'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5 and 6): what the Overview's blocks share. A block is a card
// as This week's `Section` draws one, its rows laid out as the design's sketch: labels beside their values, numbers
// right-aligned. A number the Partners page can filter exactly is a `CountLink` there (plan decision 14).
import type { OverviewPeriod } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { useId, type ReactNode } from 'react';
import { cn } from '@/ui/cn';
import { AppLink } from '@/ui/preview';

export const NUMBER = 'rounded font-medium tabular-nums text-brand-strong underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand';
export const NAME = 'rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand';
export const HEAD = 'text-[11px] font-medium tracking-wide text-ink-3 uppercase';
export const NOTE = 'mt-2 text-xs text-warn';
export const EMPTY = 'py-2 text-xs text-ink-3';
export const PAIRS = 'flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px]';
export const ROW = 'flex flex-wrap items-baseline gap-x-4 gap-y-1 py-1.5 text-[13px]';
export const CELL_NAME = 'min-w-[9rem] py-1.5 pr-3 text-left text-[13px] font-medium text-ink break-words';
export const CELL_NUMBER = 'py-1.5 pl-3 text-right text-[13px] tabular-nums';

/** A number the Partners page shows exactly: a link there. 0: plain text. */
export function CountLink({ href, n, label }: { href: string; n: number; label: string }) {
  if (n === 0) return <span className="tabular-nums text-ink-3">0</span>;
  return <AppLink href={href} aria-label={label} className={NUMBER}>{n}</AppLink>;
}

/** A block: a structured flat panel with its heading (and `aside` beside it). */
export function Block({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('min-w-0 rounded-lg border border-line bg-surface p-3.5 text-[13px]', className)}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-line pb-2">
        <h2 id={headingId} className="text-[13px] font-semibold tracking-[-0.005em] text-ink">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A label beside its value, one entry of a `dl`. */
export function Pair({ label, strong = false, children }: { label: string; strong?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className={strong ? 'text-[13px] font-medium text-ink' : 'text-xs text-ink-3'}>{label}</dt>
      <dd className="text-[13px] tabular-nums text-ink">{children}</dd>
    </div>
  );
}

/** A row of numbers that count what happened in the period, after the period's name; `list` is the short list one opened. */
export function InPeriod({ period, list, children }: { period: OverviewPeriod; list?: ReactNode; children: ReactNode }) {
  return (
    <div className={ROW}>
      <p className="text-xs font-medium text-ink-2">{COPY.OVERVIEW_IN_PERIOD[period]}</p>
      <dl className={PAIRS}>{children}</dl>
      {list}
    </div>
  );
}
