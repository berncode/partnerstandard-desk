'use client';

// New for PartnerStandard Desk (strategy overview, Tasks 5 and 6; CRM numbers, Task 7): the Overview of all partners, in
// the design's order: To check, Stages, Markets, Programs, Plan against result, Deals, and beside Deals the connected
// CRM's block. It changes nothing, except that the CRM's block may read the CRM's totals into the Deals file.
import type { OverviewRead } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { Fragment } from 'react';
import { withTitles } from '@/programs/title';
import { buttonVariants } from '@/ui/button';
import { AppLink } from '@/ui/preview';
import { CrmBlock, type OverviewClock, type ReadTotals } from './crm-block';
import { DealsBlock } from './deals-block';
import { MarketsBlock } from './markets-block';
import { ProgramsBlock } from './programs-block';
import { ResultsBlock } from './results-block';
import { StagesBlock } from './stages-block';
import { ToCheckBlock } from './to-check-block';

/**
 * Each program's name on screen (decision 15): its label, plus its name when another program has the same label. A
 * program whose file could not be read has no name, so it keeps its label.
 */
function programTitles(overview: OverviewRead['overview']): ReadonlyMap<string, string> {
  const listed = overview.programs.flatMap((p) => (p.programId === null ? [] : [{ programId: p.programId, label: p.displayName }]));
  const names = new Map(overview.programs.flatMap((p) => (p.programId !== null && p.levels !== null ? [[p.programId, p.name] as const] : [])));
  return new Map(withTitles(listed, names).map((p) => [p.programId, p.title]));
}

/**
 * Nothing is counted at all: no partner behind any number, no market, no program, no deals list and no review. What a
 * company without a Partners file sees (the command answers an empty Overview), and a new one with an empty file.
 */
function nothingYet({ overview, partners }: OverviewRead): boolean {
  return Object.keys(partners).length === 0 && overview.markets.length === 0 && overview.programs.length === 0
    && overview.deals === null && !overview.unread.deals && overview.results.reviews.length === 0;
}

/**
 * The Overview's blocks. "To check" shows once the company has a market or a program, since the checks are about them,
 * or when the check for partners with no activity is there (it is about the partners, not a market)
 * (decision 16). Each number that opens a short list keeps it open until it is clicked again, the page is left, or
 * the period changes: a new period starts the blocks again, every list shut. `clock` and `readTotals` are the CRM
 * block's. [builder's call] With a CRM connected, Plan against result takes the whole row, so Deals and the CRM's block
 * sit side by side as the design puts them. Costs if wrong: one class.
 */
export function OverviewView({ read, clock, readTotals }: { read: OverviewRead; clock: OverviewClock; readTotals: ReadTotals }) {
  const { overview } = read;
  const titles = programTitles(overview);
  const checks = overview.markets.length > 0 || overview.programs.some((p) => p.programId !== null) || overview.checks.some((c) => c.kind === 'noActivity');
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {nothingYet(read) && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line p-3 text-sm lg:col-span-2">
          <p className="min-w-0 flex-1 text-ink-2">{COPY.OVERVIEW_NOTHING_YET}</p>
          <AppLink href="/partners" className={buttonVariants({ variant: 'primary', size: 'sm' })}>{COPY.GO_TO_PARTNERS}</AppLink>
        </div>
      )}
      <Fragment key={overview.range.period}>
        {checks && <ToCheckBlock read={read} titles={titles} />}
        <StagesBlock read={read} />
        <MarketsBlock read={read} />
        <ProgramsBlock read={read} titles={titles} />
        <ResultsBlock read={read} titles={titles} className={overview.crm === null ? undefined : 'lg:col-span-2'} />
        <DealsBlock read={read} />
        <CrmBlock read={read} clock={clock} readTotals={readTotals} />
      </Fragment>
    </div>
  );
}
