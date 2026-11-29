'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5 and 6): the block "To check", one row per check that applies:
// what Desk sees, what to check, the number that opens the partners or reviews behind it, and what it is about.
import type { OverviewRead } from '@partner-desk/commands';
import { CHECK_LIMITS, type OverviewCheck } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { ChevronDown } from 'lucide-react';
import { useId } from 'react';
import { cn } from '@/ui/cn';
import { AppLink } from '@/ui/preview';
import { partnersAddress } from '@/partners/partners-model';
import { Block, EMPTY, NAME } from './block';
import { marketAddress, programAddress } from './overview-links';
import { CountButton, ShortList, sizeOf, useShortList, type ListOf } from './short-list';

type Overview = OverviewRead['overview'];

/** A check is one per market, per hypothesis of a market, or per program; the Partners check is one in all. */
const checkKey = (check: OverviewCheck): string =>
  check.kind === 'noActivity' ? check.kind
    : check.kind === 'hypothesisDoesntHold' ? `${check.kind}:${check.marketId}:${check.hypothesisId}`
      : `${check.kind}:${check.kind === 'marketNoSigned' ? check.marketId : check.programId}`;

interface CheckRow {
  sees: string;
  todo: string;
  list: ListOf;
  label: string;
  /** The market's, program's or Partners page, and the name it is shown by there. */
  about: { href: string; name: string };
}

/** One check's row: what Desk sees, what to check, how many partners or reviews are behind it, and what it is about (a market, a program or the Partners page). */
function checkRow(check: OverviewCheck, overview: Overview, titles: ReadonlyMap<string, string>): CheckRow {
  const period = overview.range.period;
  const market = (id: string) => overview.markets.find((m) => m.marketId === id)?.displayName ?? '';
  const program = (id: string) => titles.get(id) ?? '';
  const ofMarket = (id: string) => ({ href: marketAddress(id), name: market(id) });
  const ofProgram = (id: string) => ({ href: programAddress(id), name: program(id) });
  switch (check.kind) {
    case 'marketNoSigned':
      return {
        sees: COPY.OVERVIEW_CHECK_MARKET(market(check.marketId), check.reached.length), todo: COPY.OVERVIEW_CHECK_MARKET_TODO,
        list: { kind: 'partners', ids: check.reached }, label: COPY.OVERVIEW_CHECK_PARTNERS(check.reached.length),
        about: ofMarket(check.marketId),
      };
    case 'hypothesisDoesntHold':
      return {
        sees: COPY.OVERVIEW_CHECK_HYPOTHESIS(market(check.marketId), check.hypothesisName, check.reviews.length, period),
        todo: COPY.OVERVIEW_CHECK_HYPOTHESIS_TODO, list: { kind: 'reviews', refs: check.reviews }, label: COPY.OVERVIEW_CHECK_REVIEWS(check.reviews.length),
        about: ofMarket(check.marketId),
      };
    case 'signedNoDeal': {
      // Behind it: the partners signed 90 days ago or more that have no deal yet.
      const without = check.signed90.filter((id) => !check.withDeal.includes(id));
      return {
        sees: COPY.OVERVIEW_CHECK_SIGNED(program(check.programId), check.withDeal.length, check.signed90.length, CHECK_LIMITS.activationDays),
        todo: COPY.OVERVIEW_CHECK_SIGNED_TODO, list: { kind: 'partners', ids: without }, label: COPY.OVERVIEW_CHECK_PARTNERS(without.length),
        about: ofProgram(check.programId),
      };
    }
    case 'belowTarget':
      return {
        sees: COPY.OVERVIEW_CHECK_TARGET(program(check.programId), check.below.length, check.of.length, period),
        todo: COPY.OVERVIEW_CHECK_TARGET_TODO, list: { kind: 'reviews', refs: check.below }, label: COPY.OVERVIEW_CHECK_REVIEWS(check.below.length),
        about: ofProgram(check.programId),
      };
    case 'noActivity':
      // Not about one market or program: the link opens Partners with the filter on, and its list is the partners themselves.
      return {
        sees: COPY.OVERVIEW_CHECK_QUIET(check.partners.length), todo: COPY.OVERVIEW_CHECK_QUIET_TODO,
        list: { kind: 'partners', ids: check.partners }, label: COPY.OVERVIEW_CHECK_PARTNERS(check.partners.length),
        about: { href: partnersAddress({ view: 'active', activity: 'none' }), name: COPY.NAV_PARTNERS },
      };
  }
}

/** A check's row, and the partners or reviews behind it right below, inside the row. */
function CheckLine({ row, read }: { row: CheckRow; read: OverviewRead }) {
  const lists = useShortList({ behind: row.list });
  const opener = lists.opener('behind');
  // The number's name says only how many ("6 partners"): its row's sentence says of what.
  const seesId = useId();
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-64">
          <p id={seesId} className="font-medium break-words">{row.sees}</p>
          <p className="text-sm text-ink-3">{row.todo}</p>
        </div>
        <div className="flex min-w-0 max-w-full items-baseline gap-3 text-sm">
          <CountButton {...opener} label={row.label} describedBy={seesId} className="inline-flex shrink-0 items-center gap-0.5 px-1">
            {sizeOf(row.list)}
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', opener.expanded && 'rotate-180')} aria-hidden />
          </CountButton>
          <AppLink href={row.about.href} aria-label={COPY.OVERVIEW_CHECK_OPEN(row.about.name)} className={cn(NAME, 'min-w-0 break-words')}>
            {row.about.name}{' '}<span aria-hidden className="text-ink-3">›</span>
          </AppLink>
        </div>
      </div>
      {lists.shown && <ShortList id={lists.listId} list={lists.shown} read={read} className="mt-2" />}
    </li>
  );
}

/**
 * The checks that apply, in the order 1 to 5 and then by the market's or program's order (decision 15). Each sentence
 * stays one copy line; the market or program it is about opens from the link at the end of its row (controller's
 * ruling on the design's "the market's name opens the market", Task 5 review).
 */
export function ToCheckBlock({ read, titles }: { read: OverviewRead; titles: ReadonlyMap<string, string> }) {
  const { overview } = read;
  return (
    <Block title={COPY.OVERVIEW_TO_CHECK} className="lg:col-span-2">
      {overview.checks.length === 0 ? <p className={EMPTY}>{COPY.OVERVIEW_NOTHING_TO_CHECK}</p> : (
        <ul className="divide-y divide-line">
          {overview.checks.map((check) => <CheckLine key={checkKey(check)} row={checkRow(check, overview, titles)} read={read} />)}
        </ul>
      )}
    </Block>
  );
}
