'use client';

// New for PartnerStandard Desk (strategy overview, Task 5): the Overview's six blocks, each a card as This week's
// `Section` draws one, with its rows laid out as the design's sketch: labels beside their values, numbers right-aligned.
// A number the Partners page can filter exactly is a link there (plan decision 14); every other number is a
// `CountButton`, which opens the short list of what is behind it (Task 6). A count of 0 is plain text.
import type { OverviewRead } from '@partner-desk/commands';
import {
  CHECK_LIMITS, levelNames, type Currency, type OverviewCheck, type OverviewPeriod, type ResultLine, type ReviewRef,
} from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { RECRUITMENT_STEPS, STAGE_LABELS, STEP_LABELS } from '@partner-desk/method';
import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { partnersAddress } from '@/partners/partners-model';
import { formatScore } from '@/reviews/review-model';
import { cn } from '@/ui/cn';
import { AppLink } from '@/ui/preview';
import { DEALS_ADDRESS, marketAddress, programAddress } from './overview-links';

type Overview = OverviewRead['overview'];

/** What a number on the Overview stands for: partners, held reviews or deals, by their ids. */
export type ListOf = { kind: 'partners'; ids: string[] } | { kind: 'reviews'; refs: ReviewRef[] } | { kind: 'deals'; ids: string[] };

const sizeOf = (list: ListOf): number => (list.kind === 'reviews' ? list.refs.length : list.ids.length);

const NUMBER = 'rounded font-medium tabular-nums text-brand-strong underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand';
const NAME = 'rounded outline-none hover:text-brand-strong focus-visible:ring-2 focus-visible:ring-brand';
const HEAD = 'text-xs tracking-wide text-ink-3 uppercase';
const NOTE = 'mt-2 text-sm text-warn';
const EMPTY = 'py-2 text-sm text-ink-3';

/**
 * A number that opens what is behind it right below its row. For now it only says whether it is open
 * (`aria-expanded`); Task 6 adds the short list. Named by `label` for a screen reader; it shows `children`, or the
 * count. Nothing behind it: plain text.
 */
export function CountButton({ list, label, children, className }: { list: ListOf; label: string; children?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const shown = children ?? sizeOf(list);
  if (sizeOf(list) === 0) return <span className="tabular-nums">{shown}</span>;
  return (
    <button type="button" aria-expanded={open} aria-label={label} onClick={() => setOpen((v) => !v)} className={cn(NUMBER, className)}>
      {shown}
    </button>
  );
}

/** A number the Partners page shows exactly: a link there. 0: plain text. */
function CountLink({ href, n, label }: { href: string; n: number; label: string }) {
  if (n === 0) return <span className="tabular-nums">0</span>;
  return <AppLink href={href} aria-label={label} className={NUMBER}>{n}</AppLink>;
}

/** A block: a card with its heading (and `aside` beside it), as This week's `Section` draws one. */
function Block({ title, aside, className, children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('min-w-0 rounded-xl border border-line bg-surface p-4', className)}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-[15px] font-semibold tracking-tight">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A label beside its value, one entry of a `dl`. */
function Pair({ label, strong = false, children }: { label: string; strong?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className={strong ? 'font-medium' : 'text-ink-3'}>{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

const PAIRS = 'flex flex-wrap items-baseline gap-x-4 gap-y-1';
const ROW = 'flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2';

/** A check is one per market, per hypothesis of a market, or per program. */
const checkKey = (check: OverviewCheck): string =>
  check.kind === 'hypothesisDoesntHold' ? `${check.kind}:${check.marketId}:${check.hypothesisId}`
    : `${check.kind}:${check.kind === 'marketNoSigned' ? check.marketId : check.programId}`;

interface CheckRow {
  sees: string;
  todo: string;
  list: ListOf;
  label: string;
  /** The market's or program's page, and the name it is shown by there. */
  about: { href: string; name: string };
}

/** One check's row: what Desk sees, what to check, how many partners or reviews are behind it, and what it is about. */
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
  }
}

/**
 * The checks that apply, in the order 1 to 4 and then by the market's or program's order (decision 15). Each sentence
 * stays one copy line; the market or program it is about opens from the link at the end of its row (controller's
 * ruling on the design's "the market's name opens the market", Task 5 review).
 */
export function ToCheckBlock({ overview, titles }: { overview: Overview; titles: ReadonlyMap<string, string> }) {
  return (
    <Block title={COPY.OVERVIEW_TO_CHECK} className="lg:col-span-2">
      {overview.checks.length === 0 ? <p className={EMPTY}>{COPY.OVERVIEW_NOTHING_TO_CHECK}</p> : (
        <ul className="divide-y divide-line">
          {overview.checks.map((check) => {
            const row = checkRow(check, overview, titles);
            return (
              <li key={checkKey(check)} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2.5">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium break-words">{row.sees}</p>
                  <p className="text-sm text-ink-3">{row.todo}</p>
                </div>
                <div className="flex min-w-0 max-w-full items-baseline gap-3 text-sm">
                  <CountButton list={row.list} label={row.label} className="inline-flex shrink-0 items-center gap-0.5 px-1">
                    {sizeOf(row.list)}
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  </CountButton>
                  <AppLink href={row.about.href} aria-label={COPY.OVERVIEW_CHECK_OPEN(row.about.name)} className={cn(NAME, 'min-w-0 break-words')}>
                    {row.about.name}{' '}<span aria-hidden className="text-ink-3">›</span>
                  </AppLink>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}

/** Partners per stage today, Recruitment by its steps; then what was signed, closed and exited in the period. */
export function StagesBlock({ overview }: { overview: Overview }) {
  const { steps, signedStages, signed, closed, exited } = overview.stages;
  const recruitment = RECRUITMENT_STEPS.reduce((n, step) => n + steps[step].length, 0);
  const period = overview.range.period;
  return (
    <Block title={COPY.OVERVIEW_STAGES} className="lg:col-span-2">
      <div className="divide-y divide-line text-sm">
        <dl className={ROW}>
          <Pair label={STAGE_LABELS.recruitment} strong>
            <CountLink href={partnersAddress({ view: 'potential' })} n={recruitment} label={COPY.OVERVIEW_COUNT(STAGE_LABELS.recruitment, recruitment)} />
          </Pair>
          {RECRUITMENT_STEPS.map((step) => (
            <Pair key={step} label={STEP_LABELS[step]}>
              <CountLink href={partnersAddress({ view: 'potential', stage: step })} n={steps[step].length} label={COPY.OVERVIEW_COUNT(STEP_LABELS[step], steps[step].length)} />
            </Pair>
          ))}
        </dl>
        <dl className={ROW}>
          {(['onboarding', 'growth', 'expansion'] as const).map((stage) => (
            <Pair key={stage} label={STAGE_LABELS[stage]} strong>
              <CountLink href={partnersAddress({ view: 'active', stage })} n={signedStages[stage].length} label={COPY.OVERVIEW_COUNT(STAGE_LABELS[stage], signedStages[stage].length)} />
            </Pair>
          ))}
        </dl>
        <InPeriod period={period}>
          {([[COPY.OVERVIEW_SIGNED, signed], [COPY.OVERVIEW_CLOSED, closed], [COPY.OVERVIEW_EXITED, exited]] as const).map(([label, ids]) => (
            <Pair key={label} label={label}>
              <CountButton list={{ kind: 'partners', ids }} label={COPY.OVERVIEW_COUNT(label, ids.length)} />
            </Pair>
          ))}
        </InPeriod>
      </div>
    </Block>
  );
}

/** A row of numbers that count what happened in the period, after the period's name. */
function InPeriod({ period, children }: { period: OverviewPeriod; children: ReactNode }) {
  return (
    <div className={ROW}>
      <p className="font-medium">{COPY.OVERVIEW_IN_PERIOD[period]}</p>
      <dl className={PAIRS}>{children}</dl>
    </div>
  );
}

const cellName = 'min-w-[9rem] py-2 pr-3 text-left font-medium break-words';
const numberCell = 'py-2 pl-3 text-right tabular-nums';

/** One row per market that is not archived, with the counts of its card; each number opens Partners filtered. */
export function MarketsBlock({ overview }: { overview: Overview }) {
  const { markets, unread } = overview;
  return (
    <Block title={COPY.OVERVIEW_MARKETS} className="lg:col-span-2">
      {markets.length === 0 ? <p className={EMPTY}>{COPY.OVERVIEW_NO_MARKETS}</p> : (
        // Wider than a phone: the table scrolls sideways inside its card, never the page.
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className={HEAD}>
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium"><span className="sr-only">{COPY.OVERVIEW_MARKET}</span></th>
                {RECRUITMENT_STEPS.map((step) => <th key={step} scope="col" className="py-1.5 pl-3 text-right font-medium">{STEP_LABELS[step]}</th>)}
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_SIGNED}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_CLOSED}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {markets.map(({ marketId, displayName, counts }) => (
                <tr key={marketId}>
                  <th scope="row" className={cellName}><AppLink href={marketAddress(marketId)} className={NAME}>{displayName}</AppLink></th>
                  {RECRUITMENT_STEPS.map((step) => (
                    <td key={step} className={numberCell}>
                      <CountLink href={partnersAddress({ view: 'potential', stage: step, market: marketId })} n={counts.steps[step]}
                        label={COPY.OVERVIEW_CELL(displayName, STEP_LABELS[step], counts.steps[step])} />
                    </td>
                  ))}
                  <td className={numberCell}>
                    <CountLink href={partnersAddress({ view: 'active', market: marketId })} n={counts.signed} label={COPY.OVERVIEW_CELL(displayName, COPY.OVERVIEW_SIGNED, counts.signed)} />
                  </td>
                  <td className={numberCell}>
                    <CountLink href={partnersAddress({ view: 'closed', market: marketId })} n={counts.closed} label={COPY.OVERVIEW_CELL(displayName, COPY.OVERVIEW_CLOSED, counts.closed)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unread.markets > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_MARKETS(unread.markets)}</p>}
    </Block>
  );
}

/**
 * One row per program, its partners at each level under the program's own level names, then "No program". Preferred
 * shows when it is on, or when a partner is still at it, as the Programs page shows it. A program whose file could not
 * be read shows the usual names (`levelNames({})`).
 */
export function ProgramsBlock({ overview, titles }: { overview: Overview; titles: ReadonlyMap<string, string> }) {
  const { programs, unread } = overview;
  const usual = levelNames({});
  // "No programs yet." follows the company's programs, not the rows: the "No program" row can show without any.
  const hasPrograms = programs.some((p) => p.programId !== null);
  return (
    <Block title={COPY.OVERVIEW_PROGRAMS} className="lg:col-span-2">
      {/* [builder's call] With no program but signed partners in none, the line shows above their row. Costs if wrong: one row. */}
      {!hasPrograms && <p className={EMPTY}>{COPY.OVERVIEW_NO_PROGRAMS}</p>}
      {programs.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className={HEAD}>
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium"><span className="sr-only">{COPY.OVERVIEW_PROGRAM}</span></th>
                <th scope="col" className="py-1.5 pl-3 text-left font-medium">{COPY.OVERVIEW_LEVELS}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_SIGNED_90}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_WITH_DEAL}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {programs.map((row) => {
                const title = row.programId === null ? COPY.OVERVIEW_NO_PROGRAM : titles.get(row.programId) ?? row.displayName;
                const names = row.levels ?? { ...usual, prefOn: true };
                const levels = [
                  { name: names.reg, ids: row.reg },
                  ...(names.prefOn || row.pref.length > 0 ? [{ name: names.pref, ids: row.pref }] : []),
                ];
                return (
                  <tr key={row.programId ?? 'none'}>
                    <th scope="row" className={cellName}>
                      {row.programId === null ? title : <AppLink href={programAddress(row.programId)} className={NAME}>{title}</AppLink>}
                    </th>
                    <td className="py-2 pl-3 text-left">
                      {row.programId === null ? (
                        // Partners in no program have no level: their count alone.
                        <CountButton list={{ kind: 'partners', ids: row.reg }} label={COPY.OVERVIEW_CELL(title, COPY.OVERVIEW_LEVELS, row.reg.length)} />
                      ) : (
                        <dl className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                          {levels.map((level) => (
                            <Pair key={level.name} label={level.name}>
                              <CountButton list={{ kind: 'partners', ids: level.ids }} label={COPY.OVERVIEW_CELL(title, level.name, level.ids.length)} />
                            </Pair>
                          ))}
                        </dl>
                      )}
                    </td>
                    <td className={numberCell}>
                      <CountButton list={{ kind: 'partners', ids: row.signed90 }} label={COPY.OVERVIEW_CELL(title, COPY.OVERVIEW_SIGNED_90, row.signed90.length)} />
                    </td>
                    <td className={numberCell}>
                      <CountButton list={{ kind: 'partners', ids: row.withDeal }} label={COPY.OVERVIEW_CELL(title, COPY.OVERVIEW_WITH_DEAL, row.withDeal.length)} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {unread.programs > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_PROGRAMS(unread.programs, usual.reg, usual.pref)}</p>}
    </Block>
  );
}

/** A line of Plan against result: what the reviews behind it targeted and recorded, each sum opening those reviews. */
function ResultRow({ line }: { line: ResultLine }) {
  const label = COPY.OVERVIEW_RESULT_LABELS[line.key];
  const show = (value: number) => formatScore(line.key, value, line.currency);
  return (
    <tr>
      <th scope="row" className="py-2 pr-3 text-left font-medium">{label}</th>
      {([[COPY.OVERVIEW_TARGET, line.target], [COPY.OVERVIEW_ACTUAL, line.actual]] as const).map(([column, value]) => (
        <td key={column} className={numberCell}>
          <CountButton list={{ kind: 'reviews', refs: line.reviews }} label={COPY.OVERVIEW_CELL(label, column, show(value))}>{show(value)}</CountButton>
        </td>
      ))}
    </tr>
  );
}

/**
 * The reviews held in the period, added up: deals won, then the money per currency (the no-case money in a line of its
 * own, with no sign), then how many reached their deals won target; one group per program when two or more have reviews.
 */
export function ResultsBlock({ overview, titles }: { overview: Overview; titles: ReadonlyMap<string, string> }) {
  const { results, unread } = overview;
  const period = overview.range.period;
  const held = COPY.OVERVIEW_REVIEWS_HELD(period, results.reviews.length);
  const groups = results.byProgram.filter((g) => g.lines.length > 0);
  return (
    <Block title={COPY.OVERVIEW_RESULTS}
      aside={results.reviews.length > 0 && <CountButton list={{ kind: 'reviews', refs: results.reviews }} label={held} className="text-sm">{held}</CountButton>}>
      {results.reviews.length === 0 ? <p className={EMPTY}>{COPY.OVERVIEW_NO_REVIEWS}</p> : results.lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={HEAD}>
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium"><span className="sr-only">{COPY.OVERVIEW_NUMBER}</span></th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_TARGET}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_ACTUAL}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {results.lines.map((line) => <ResultRow key={`${line.key}:${line.currency}`} line={line} />)}
            </tbody>
            {groups.map((group) => (
              <tbody key={group.programId ?? 'none'} className="divide-y divide-line border-t border-line">
                <tr>
                  <th scope="rowgroup" colSpan={3} className="pt-3 pb-1 text-left text-xs font-medium text-ink-3">
                    {group.programId === null ? COPY.OVERVIEW_NO_PROGRAM : titles.get(group.programId) ?? ''}
                  </th>
                </tr>
                {group.lines.map((line) => <ResultRow key={`${line.key}:${line.currency}`} line={line} />)}
              </tbody>
            ))}
          </table>
        </div>
      )}
      {results.reached.of.length > 0 && (
        <div className="mt-2 flex items-baseline justify-between gap-3 text-sm">
          <p>{COPY.OVERVIEW_REACHED(results.reached.reached.length, results.reached.of.length)}</p>
          <CountButton list={{ kind: 'reviews', refs: results.reached.reached }} label={COPY.OVERVIEW_CHECK_REVIEWS(results.reached.reached.length)} />
        </div>
      )}
      {unread.maps > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_MAPS(unread.maps)}</p>}
      {unread.cases > 0 && <p className={NOTE}>{COPY.OVERVIEW_UNREAD_CASES(unread.cases)}</p>}
    </Block>
  );
}

/**
 * Open deals and their value, won and lost in the period with theirs, and the registrations waiting for an answer.
 * Values are in the Company facts currency. [builder's call] The waiting count links to Deals, which lists those
 * registrations first: the Overview holds no ids for them. Costs if wrong: one link.
 */
export function DealsBlock({ overview, currency }: { overview: Overview; currency: Currency | null }) {
  const { deals, unread } = overview;
  const money = (n: number, value: number) => n > 0 && (
    <><span className="text-ink-3" aria-hidden> · </span><span>{formatScore('weBill', value, currency)}</span></>
  );
  return (
    <Block title={COPY.OVERVIEW_DEALS}>
      {deals === null ? <p className={unread.deals ? NOTE : EMPTY}>{unread.deals ? COPY.OVERVIEW_UNREAD_DEALS : COPY.OVERVIEW_NO_DEALS}</p> : (
        <div className="divide-y divide-line text-sm">
          <dl className={ROW}>
            <Pair label={COPY.OVERVIEW_OPEN} strong>
              <CountButton list={{ kind: 'deals', ids: deals.open }} label={COPY.OVERVIEW_COUNT(COPY.OVERVIEW_OPEN, deals.open.length)} />
              {money(deals.open.length, deals.openValue)}
            </Pair>
            <Pair label={COPY.OVERVIEW_WAITING} strong>
              <CountLink href={DEALS_ADDRESS} n={deals.waiting} label={COPY.OVERVIEW_COUNT(COPY.OVERVIEW_WAITING, deals.waiting)} />
            </Pair>
          </dl>
          <InPeriod period={overview.range.period}>
            {([[COPY.OVERVIEW_WON, deals.won, deals.wonValue], [COPY.OVERVIEW_LOST, deals.lost, deals.lostValue]] as const).map(([label, ids, value]) => (
              <Pair key={label} label={label}>
                <CountButton list={{ kind: 'deals', ids }} label={COPY.OVERVIEW_COUNT(label, ids.length)} />
                {money(ids.length, value)}
              </Pair>
            ))}
          </InPeriod>
        </div>
      )}
    </Block>
  );
}
