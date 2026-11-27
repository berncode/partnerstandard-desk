'use client';

// The menu row of the one view (decision 7): one link per kind the person may open, in VIEW_KINDS order, in the frame of
// every kind's page. A client part only so the row can keep its entries in view as it scrolls sideways on a phone.
import type { ViewKind } from '@partner-desk/core';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { VIEW_PATHS } from '@/server/partner-session';
import { cn } from '@/ui/cn';

/**
 * Scrolls the row just enough that `entry` shows whole; an entry in view leaves the row where it is. [builder's call]
 * Just the hidden part, at once: no centering, no smooth scrolling. Costs if wrong: this one function.
 */
function bringIntoRow(row: HTMLElement, entry: Element) {
  const outer = row.getBoundingClientRect();
  const inner = entry.getBoundingClientRect();
  if (inner.left < outer.left) row.scrollLeft -= outer.left - inner.left;
  else if (inner.right > outer.right) row.scrollLeft += inner.right - outer.right;
}

/**
 * The menu row: one link per kind, the current one marked for assistive technology. Scrolls sideways on a phone: the
 * entry the person is on, and an entry keyboard focus moves to, are brought into the row (Chromium leaves a focused
 * entry that is half in view where it is). The focus ring is drawn inside the entry, so the scrolling row can't cut it.
 */
export function ViewNav({ kinds, current }: { kinds: readonly ViewKind[]; current: ViewKind | null }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const at = row.current?.querySelector('[aria-current="page"]');
    if (row.current && at) bringIntoRow(row.current, at);
  }, [current, kinds]);
  return (
    <nav ref={row} aria-label={COPY.PARTNER_PAGE_TITLE} onFocus={(event) => row.current && bringIntoRow(row.current, event.target)}
      className="mt-3 flex gap-1 overflow-x-auto border-b border-line print:hidden">
      {kinds.map((kind) => (
        <Link key={kind} href={VIEW_PATHS[kind]} aria-current={kind === current ? 'page' : undefined}
          className={cn(
            '-mb-px shrink-0 border-b-2 border-transparent px-3 py-2 text-sm font-medium whitespace-nowrap text-ink-3 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-inset',
            kind === current && 'border-brand text-ink',
          )}>
          {PARTNER_VIEW_LABELS[kind]}
        </Link>
      ))}
    </nav>
  );
}
