// The lines of a business review's section "Deals" as a read-only list: open deals, then those won or lost since the
// last review. The review page (prep with its controls, a held review as text), the present view and the partner's own
// page use it. No hooks and no value of a deal (Method, not a CRM).
import { dayLabel, type DealLine, type DealLines } from '@partner-desk/core';
import { COPY, DEAL_STAGE_CHOICE_LABELS, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import type { ReactNode } from 'react';
import { Pair } from '@/deals/deal-row';
import { cn } from '@/ui/cn';

/**
 * What a line says beside its customer: its mark ("New", "Moved from First call") and its day ("since 3 Dec 2026" while
 * it is open, "Won on 1 Oct 2026" or "Lost on …" once closed). One place for the words, so every screen reads alike.
 * Null where there is nothing to say.
 */
export function dealLineTexts(line: Pick<DealLine, 'change' | 'stage' | 'since'>): { mark: string | null; day: string | null } {
  const { change, stage, since } = line;
  const mark = change === null ? null
    : change.kind === 'new' ? COPY.REVIEW_DEALS_NEW : COPY.REVIEW_DEALS_MOVED_FROM(DEAL_STAGE_CHOICE_LABELS[change.from]);
  if (since === null) return { mark, day: null };
  const day = dayLabel(since);
  return { mark, day: stage === 'won' ? COPY.REVIEW_DEAL_WON_ON(day) : stage === 'lost' ? COPY.REVIEW_DEAL_LOST_ON(day) : COPY.DEAL_STAGE_SINCE(day) };
}

/** The mark as a small pill. */
export function DealMark({ text }: { text: string }) {
  return <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-strong">{text}</span>;
}

/** The customer, the deal's name beside it, and the mark. */
export function LineTitle({ line, large = false }: { line: DealLine; large?: boolean }) {
  const { mark } = dealLineTexts(line);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <p className={cn('min-w-0 font-medium break-words', large ? 'text-base' : 'text-sm')}>{line.customer}</p>
      {line.name && <span className="min-w-0 text-xs break-words text-ink-3">{line.name}</span>}
      {mark && <DealMark text={mark} />}
    </div>
  );
}

/** A line's owners, each with its label; an owner nobody holds is left out. */
export function OwnerPairs({ line }: { line: DealLine }) {
  return (
    <>
      {line.ourOwner !== '' && <Pair label={COPY.DEAL_FIELD_OUR_OWNER}><span className="block pt-0.5 break-words">{line.ourOwner}</span></Pair>}
      {line.partnerOwner !== '' && <Pair label={COPY.DEAL_FIELD_PARTNER_OWNER}><span className="block pt-0.5 break-words">{line.partnerOwner}</span></Pair>}
    </>
  );
}

const ITEM = 'grid gap-1 px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand';

/** One line as text. A deal found again after an answer takes focus here, so the item can be focused (`tabIndex` -1). */
function ReadLine({ line, large }: { line: DealLine; large: boolean }) {
  const { day } = dealLineTexts(line);
  const closed = line.stage === 'won' || line.stage === 'lost';
  return (
    <li data-deal={line.dealId} tabIndex={-1} className={ITEM}>
      <LineTitle line={line} large={large} />
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
        <Pair label={COPY.DEAL_FIELD_STAGE}>
          <span className="block pt-0.5">{closed && day !== null ? day : DEAL_STAGE_CHOICE_LABELS[line.stage]}</span>
          {!closed && day !== null && <span className="block text-xs text-ink-3">{day}</span>}
        </Pair>
        {line.nextStep !== '' && <Pair label={COPY.DEAL_FIELD_NEXT_STEP}><span className="block pt-0.5 break-words">{line.nextStep}</span></Pair>}
        <OwnerPairs line={line} />
      </dl>
    </li>
  );
}

/**
 * The two lists with their headings. `renderOpen` draws an open line in its own way (the prep's controls); without it an
 * open line is text. The won or lost lines are always text.
 */
export function DealLinesList({ lines, large = false, renderOpen }: { lines: DealLines; large?: boolean; renderOpen?: (line: DealLine) => ReactNode }) {
  const heading = cn('font-semibold', large ? 'text-lg' : 'text-[13px] text-ink-2');
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <h3 className={heading}>{COPY.REVIEW_DEALS_OPEN}</h3>
        {lines.open.length === 0
          ? <p className="text-sm text-ink-3">{COPY.DEALS_FILTER_EMPTY(DEAL_STATUS_LABELS.open)}</p>
          : <ul className="divide-y divide-line rounded-lg border border-line">{lines.open.map((line) => renderOpen?.(line) ?? <ReadLine key={line.dealId} line={line} large={large} />)}</ul>}
      </div>
      <div className="grid gap-2">
        <h3 className={heading}>{COPY.REVIEW_DEALS_CLOSED}</h3>
        {lines.closed.length === 0
          ? <p className="text-sm text-ink-3">{COPY.REVIEW_DEALS_NONE_CLOSED}</p>
          : <ul className="divide-y divide-line rounded-lg border border-line">{lines.closed.map((line) => <ReadLine key={line.dealId} line={line} large={large} />)}</ul>}
      </div>
    </div>
  );
}

export { ITEM as DEAL_LINE_ITEM_CLASS };
