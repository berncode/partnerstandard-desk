'use client';

// New for PartnerStandard Desk (strategy overview, Task 6): the short list a number opens right below its row, where the
// Partners page has no filter for exactly what it counts (plan decision 14). Each line names a partner, a held review
// or a deal, and opens the partner type it names or the review. Nothing here changes anything.
import type { OverviewRead } from '@partner-desk/commands';
import type { ReviewRef } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { useId, useLayoutEffect, useState, type ReactNode } from 'react';
import { formatMapDate } from '@/maps/format';
import { partnerHref } from '@/partner/partner-model';
import { formatScore } from '@/reviews/review-model';
import { cn } from '@/ui/cn';
import { AppLink } from '@/ui/preview';
import { NUMBER } from './block';
import { reviewAddress } from './overview-links';

/** What a number on the Overview stands for: partners, held reviews or deals, by their ids. */
export type ListOf = { kind: 'partners'; ids: string[] } | { kind: 'reviews'; refs: ReviewRef[] } | { kind: 'deals'; ids: string[] };

export const sizeOf = (list: ListOf): number => (list.kind === 'reviews' ? list.refs.length : list.ids.length);

/** What a number needs to open its row's short list, and to say whether it is open and where. */
export interface Opener { list: ListOf; expanded: boolean; controls: string; onToggle: () => void }

/**
 * The short list of one row: which of its numbers has it open. One at a time, so another number of the row takes it
 * over and a second click closes it; numbers given the same key open the same list (a line's Target and Actual).
 * [builder's call] Each row has its own list, so opening one never moves the number just clicked. Costs if wrong: one
 * state per block. It closes when the page is hidden: Next.js keeps a page it leaves, with its state, and shows it
 * again on the way back (Activity), and a page should come back with its lists shut.
 */
export function useShortList<K extends string>(lists: Readonly<Record<K, ListOf>>) {
  const [open, setOpen] = useState<K | null>(null);
  const listId = useId();
  useLayoutEffect(() => () => setOpen(null), []);
  const isOpen = (key: K) => open === key && sizeOf(lists[key]) > 0;
  return {
    /** The list open below the row, if any. */
    shown: open !== null && isOpen(open) ? lists[open] : null,
    listId,
    opener: (key: K): Opener => ({ list: lists[key], expanded: isOpen(key), controls: listId, onToggle: () => setOpen((now) => (now === key ? null : key)) }),
  };
}

/**
 * A number that opens what is behind it right below its row. Named by `label` for a screen reader, and described by
 * the element `describedBy` names, if any; it shows `children`, or the count, underlined while its list is open. It
 * names the list it opens only while the list is there. Nothing behind it: plain text.
 */
export function CountButton({ list, expanded, controls, onToggle, label, describedBy, children, className }: Opener & {
  label: string; describedBy?: string; children?: ReactNode; className?: string;
}) {
  const shown = children ?? sizeOf(list);
  if (sizeOf(list) === 0) return <span className="tabular-nums">{shown}</span>;
  return (
    <button type="button" aria-expanded={expanded} aria-controls={expanded ? controls : undefined} aria-label={label}
      aria-describedby={describedBy} onClick={onToggle} className={cn(NUMBER, 'aria-expanded:underline', className)}>
      {shown}
    </button>
  );
}

/**
 * A table row's short list: a row of its own right below it, its one cell across the table. The list is as wide as the
 * card shows (`100cqw` of the table's scroll box, an `@container`) and stays in view while a wide table scrolls sideways
 * inside its card, so a phone never scrolls sideways to read it.
 */
export function ListRow({ span, children }: { span: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={span} className="p-0 pb-2">
        <div className="sticky left-0 w-[100cqw] max-w-full">{children}</div>
      </td>
    </tr>
  );
}

const LINE = 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded py-1.5';
const LINK = cn(LINE, 'outline-none hover:text-brand-strong focus-visible:ring-2 focus-visible:ring-brand');
const NAMED = 'min-w-0 font-medium break-words';
const META = 'min-w-0 text-ink-3 break-words';

/**
 * A partner as the Overview names it ("Contoso as reseller"), and the page of that partner type (`?type=`, as the partner
 * page links its own types: controller's ruling, Task 6 review); a partner no longer on Partners, unlinked.
 */
function partnerOf(read: OverviewRead, partnerId: string): { name: string; href: string | null } {
  const partner = read.partners[partnerId];
  if (!partner) return { name: COPY.DEALS_REMOVED_PARTNER, href: null };
  return { name: COPY.PARTNER_AS_TYPE(partner.company, PARTNER_TYPE_LABELS[partner.partnerType]), href: partnerHref(partner.accountId, partner.partnerType) };
}

/** One line: a link when it has a page to open. */
function Line({ href, children }: { href: string | null; children: ReactNode }) {
  return <li>{href ? <AppLink href={href} className={LINK}>{children}</AppLink> : <div className={LINE}>{children}</div>}</li>;
}

/**
 * The partners, held reviews or deals behind a number, in the Overview's order (by company name). A review shows the day
 * it was held, with its year when that is not the period's (`range.to`, today for this quarter and the last 12 months).
 * A deal shows its customer, its name, its partner and its value in the Company facts currency, and opens its partner type.
 */
export function ShortList({ id, list, read, className }: { id: string; list: ListOf; read: OverviewRead; className?: string }) {
  const labelId = useId();
  return (
    <div className={cn('min-w-0 rounded-lg bg-surface-2 px-3 py-2 text-sm', className)}>
      <p id={labelId} className="text-xs text-ink-3">{COPY.OVERVIEW_LIST_LABELS[list.kind]}</p>
      <ul id={id} aria-labelledby={labelId} className="divide-y divide-line">
        {list.kind === 'partners' && list.ids.map((partnerId) => {
          const partner = partnerOf(read, partnerId);
          return <Line key={partnerId} href={partner.href}><span className={NAMED}>{partner.name}</span></Line>;
        })}
        {list.kind === 'reviews' && list.refs.map((ref) => (
          <Line key={`${ref.mapId}:${ref.reviewId}`} href={reviewAddress(ref)}>
            <span className={NAMED}>{partnerOf(read, ref.partnerId).name}</span>
            <span className={META}>{COPY.REVIEW_HELD_ON(formatMapDate(ref.heldOn, read.overview.range.to))}</span>
          </Line>
        ))}
        {list.kind === 'deals' && list.ids.map((dealId) => {
          const deal = read.deals[dealId];
          if (!deal) return null;
          const partner = partnerOf(read, deal.partnerId);
          return (
            <Line key={dealId} href={partner.href}>
              <span className="min-w-0 break-words">
                <span className="font-medium">{deal.customer}</span>
                {/* The dots between a deal's parts are not read out; the spaces around them are, so the words stay apart. */}
                {deal.name && <>{' '}<span className="text-ink-3"><span aria-hidden>·</span>{' '}{deal.name}</span></>}
              </span>
              <span className={META}>
                {partner.name}
                {deal.value !== null && <>{' '}<span aria-hidden>·</span>{' '}<span className="tabular-nums">{formatScore('weBill', deal.value, read.dealsCurrency)}</span></>}
              </span>
            </Line>
          );
        })}
      </ul>
    </div>
  );
}
