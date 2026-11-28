'use client';

// The sellers of a channel review's prep, under the scorecard (operating models, decision 10): each by name with what the
// deals list shows they did in the period, read only (also for a viewer: there is nothing to change here). A link opens the
// partner's page, where the ticks of People are set before "Use" on Active sellers. No value of a deal (Method, not a CRM).
import type { SellerLine } from '@partner-desk/core';
import { dayLabel } from '@partner-desk/core';
import { COPY, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import { OPERATING_MODELS } from '@partner-desk/method';
import Link from 'next/link';
import { useReview } from './review-context';

const LINK = 'font-medium text-brand-strong underline-offset-2 hover:underline';

/** What a seller did, as the parts of the line: the nothing-done line when there is nothing. */
export function sellerDid(line: SellerLine): string[] {
  const did = [
    ...(line.registered > 0 ? [COPY.REVIEW_SELLER_REGISTERED(line.registered)] : []),
    ...(line.open.length > 0 ? [COPY.REVIEW_SELLER_OPEN(line.open.length, line.open.map((s) => DEAL_STAGE_LABELS[s]))] : []),
    ...(line.won.length > 0 ? [COPY.REVIEW_SELLER_WON(line.won.length, dayLabel(line.won[0]!))] : []),
    ...(line.lost.length > 0 ? [COPY.REVIEW_SELLER_LOST(line.lost.length, dayLabel(line.lost[0]!))] : []),
  ];
  return did.length > 0 ? did : [COPY.REVIEW_SELLER_NOTHING];
}

export function SellersList() {
  const { read, partnerHref } = useReview();
  const { sellers } = read;
  if (!sellers) return null;
  const channel = OPERATING_MODELS.channel.scorecard[0]!;
  const change = partnerHref && <Link href={partnerHref} className={LINK}>{COPY.REVIEW_SELLERS_CHANGE}</Link>;
  if (sellers.kind === 'unavailable') return <p className="text-sm text-ink-3">{COPY.REVIEW_SELLERS_UNAVAILABLE}</p>;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="text-sm font-semibold">{COPY.REVIEW_SELLERS_TITLE(sellers.company, sellers.lines.length)}</h3>
        <span className="text-[13px]">{change}</span>
      </div>
      {sellers.lines.length === 0 && <p className="text-sm text-ink-3">{COPY.REVIEW_SELLERS_NONE}</p>}
      {sellers.lines.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {sellers.lines.map((line) => {
            // The whole line is one sentence from the copy; the name at its start is set in medium weight.
            const text = COPY.REVIEW_SELLER_LINE(line.name, line.activeSeller, sellerDid(line));
            return (
              <li key={line.personId} className="px-3 py-2 text-sm">
                <span className="font-medium">{line.name}</span>
                <span className="text-ink-2">{text.slice(line.name.length)}</span>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-[13px] text-ink-2">
        <span>{channel.definition}</span> <span>{COPY.REVIEW_SELLERS_HELP}</span>{' '}
        <a href={channel.hub} target="_blank" rel="noreferrer" className={LINK}>{COPY.GUIDE_HUB}</a>
      </p>
    </div>
  );
}
