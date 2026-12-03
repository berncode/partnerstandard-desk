'use client';

// New for PartnerStandard Desk (CRM numbers, Task 7): the block "In {CRM}" beside Deals (design "The Overview, with a CRM
// connected"). The connected CRM's own totals, won in the period and open today, and under each the deals Desk holds in
// that CRM, by who brought them, with their share of the CRM's value. A partner line's count opens its deals; the CRM's
// totals open nothing, as Desk holds none of its deals. Without a CRM, one line to connect one.
import type { OverviewRead } from '@partner-desk/commands';
import type { OverviewCrm, OverviewCrmLine, OverviewCrmTotal } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { startTransition, useEffect, useRef, useState, type ReactNode } from 'react';
import type { RemoteOutcome } from '@/editor/remote';
import { CRM_SETUP_HREF } from '@/integrations-links';
import { formatScore } from '@/reviews/review-model';
import { cn } from '@/ui/cn';
import { timeTodayIn } from '@/ui/dates';
import { AppLink } from '@/ui/preview';
import { Block, CELL_NAME, CELL_NUMBER, HEAD, NOTE } from './block';
import { CountButton, ListRow, ShortList, useShortList } from './short-list';

/** Reads the connected CRM's totals into the Deals file now (`overviewTotalsNow`), unless they are fresh. */
export type ReadTotals = () => Promise<RemoteOutcome<{ read: boolean }>>;
/** The owner's time zone (Settings) and the time of the page's read, for when the totals were read. */
export interface OverviewClock { timeZone: string; now: string }

const LINK = 'rounded font-medium text-ink-2 underline underline-offset-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand';
/** Desk's three partner lines under each of the CRM's totals, by who brought the deal. */
const LINES = [['partner', COPY.OVERVIEW_CRM_BY_PARTNER], ['us', COPY.OVERVIEW_CRM_BY_US], ['notSet', COPY.OVERVIEW_CRM_NOT_SET]] as const;

/**
 * A line's share of the CRM's value, as the block shows it: a whole percent, "under 1%" above 0 and below 1%, nothing
 * without a share. Never above 100% (Ruling O): Desk's deals may run ahead of the kept totals for a while, or a CRM amount
 * may be negative. [builder's call] Nor below 0%, for the same reasons. Costs if wrong: a negative share shows as 0%.
 */
export function shareText(share: number | null): string {
  if (share === null) return '';
  if (share > 0 && share < 0.01) return COPY.OVERVIEW_CRM_UNDER_ONE;
  return `${Math.round(Math.min(Math.max(share, 0), 1) * 100)}%`;
}

/** One of Desk's partner lines: its count opens its deals in a row of their own right below it, across the table. */
function PartnerRow({ total, label, line, read }: { total: string; label: string; line: OverviewCrmLine; read: OverviewRead }) {
  const lists = useShortList({ deals: { kind: 'deals', ids: line.deals } });
  // A sum shows only when a deal behind it has a value: deals with none add up to nothing, not to €0 (as in Deals).
  const valued = line.deals.some((id) => (read.deals[id]?.value ?? null) !== null);
  return (
    <>
      {/* The row and its list read as one: no line between them. */}
      <tr className={lists.shown ? 'border-b-0' : undefined}>
        <th scope="row" className={cn(CELL_NAME, 'pl-3 font-normal text-ink-2')}>{label}</th>
        <td className={CELL_NUMBER}>
          <CountButton {...lists.opener('deals')} label={COPY.OVERVIEW_CELL(total, label, line.deals.length)} />
        </td>
        <td className={CELL_NUMBER}>{valued && formatScore('weBill', line.value, read.dealsCurrency)}</td>
        <td className={CELL_NUMBER}>{shareText(line.share)}</td>
      </tr>
      {lists.shown && <ListRow span={4}><ShortList id={lists.listId} list={lists.shown} read={read} /></ListRow>}
    </>
  );
}

/**
 * One of the CRM's totals and Desk's partner lines under it, or nothing when it isn't kept. The CRM's value shows when it
 * isn't 0: its deals with no amount add up to nothing.
 */
function TotalRows({ label, total, read, className, children }: {
  label: string; total: OverviewCrmTotal; read: OverviewRead; className?: string; children?: ReactNode;
}) {
  if (total.total === null) return null;
  return (
    <tbody className={cn('divide-y divide-line', className)}>
      <tr>
        <th scope="row" className={CELL_NAME}>{label}</th>
        <td className={cn(CELL_NUMBER, 'font-medium')}>{total.total.deals}</td>
        <td className={cn(CELL_NUMBER, 'font-medium')}>{total.total.value !== 0 && formatScore('weBill', total.total.value, read.dealsCurrency)}</td>
        <td className={CELL_NUMBER} />
      </tr>
      {LINES.map(([key, name]) => <PartnerRow key={key} total={label} label={name} line={total[key]} read={read} />)}
      {children}
    </tbody>
  );
}

/**
 * How the background read went: not done, done (the page has read again), the key refused (the read marked the
 * connection, as the next page read shows), or failed with the words to show.
 */
type Outcome = { kind: 'none' } | { kind: 'done' } | { kind: 'refused' } | { kind: 'failed'; message: string };

/**
 * The line beside the title: a refused key (Ruling R, or met by the background read: final wave S6) with the way to
 * Integrations; while the read runs, "Reading …" (or, with nothing kept, that Desk reads them now, and for someone who can't
 * read them, that there are none yet: S6); after a failure, that the CRM couldn't be read with the kept totals' time
 * when the block shows them, else the failure's own words (final wave F4); else when the totals were read.
 */
function StatusLine({ crm, clock, reading, outcome, canRefresh }: {
  crm: OverviewCrm; clock: OverviewClock; reading: boolean; outcome: Outcome; canRefresh: boolean;
}) {
  const when = crm.readAt === null ? null : timeTodayIn(crm.readAt, clock.timeZone, clock.now);
  if (crm.refused || outcome.kind === 'refused') {
    return (
      <p role="status" className="flex flex-wrap items-baseline gap-x-2 text-xs text-warn">
        <span>{COPY.CRM_KEY_REFUSED(crm.name)}</span>
        <AppLink href={CRM_SETUP_HREF} className={LINK}>{COPY.NAV_INTEGRATIONS}</AppLink>
      </p>
    );
  }
  if (outcome.kind === 'failed') {
    const shown = crm.won.total !== null && when !== null;
    return <p role="status" className="text-xs text-warn">{shown ? COPY.OVERVIEW_CRM_FAILED(crm.name, when) : outcome.message}</p>;
  }
  let text: string;
  if (when === null) text = canRefresh ? COPY.OVERVIEW_CRM_FIRST(crm.name) : COPY.OVERVIEW_CRM_NONE(crm.name);
  else text = reading ? COPY.OVERVIEW_CRM_READING(crm.name) : COPY.OVERVIEW_CRM_READ_AT(when);
  return <p role="status" className="text-xs text-ink-3">{text}</p>;
}

/**
 * The block of a connected CRM. With `canRefresh` (whoever may run Read now, Ruling T; never while the key is refused,
 * Ruling R) and stale totals, it reads them in the background once per opening, as the Deals page's line does, then the
 * page reads again: a read that leaves them stale (a limit shorter than the read) starts no other. A period's range that
 * isn't kept shows no lines at all (Review Focus 1): the owner sees "Reading …", others the kept time. [builder's call] A
 * new period is a new opening (the blocks start again), so it reads again when stale. Costs if wrong: one read per
 * period switch past the CRM's limit (Twenty's minute, Ruling X); within it, they are fresh.
 */
function CrmNumbers({ crm, read, clock, readTotals }: { crm: OverviewCrm; read: OverviewRead; clock: OverviewClock; readTotals: ReadTotals }) {
  const router = useRouter();
  const due = read.canRefresh && crm.stale && !crm.refused;
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'none' });
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !due) return;
    started.current = true;
    readTotals().then((out) => {
      // A refused key is the key's line, as when the page reads it (S6); any other failure, the failure's.
      if (!out.ok) {
        return setOutcome(out.message === COPY.CRM_KEY_REFUSED(crm.name) ? { kind: 'refused' } : { kind: 'failed', message: out.message });
      }
      // Read, or another read wrote them meanwhile: the page reads again, and the line stays as it is until it has them.
      startTransition(() => {
        setOutcome({ kind: 'done' });
        router.refresh();
      });
    }).catch(() => setOutcome({ kind: 'failed', message: COPY.ACTION_FAILED }));
    // `readTotals` and `router` are this opening's; the read is made once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due]);

  const reading = due && outcome.kind === 'none';
  const { undated } = crm;
  return (
    <Block
      title={COPY.OVERVIEW_CRM_TITLE(crm.name)}
      aside={<StatusLine crm={crm} clock={clock} reading={reading} outcome={outcome} canRefresh={read.canRefresh} />}
    >
      {crm.won.total !== null && (
        // A size container, so a short list below a row keeps to the width the card shows (`ListRow`).
        <div className="@container overflow-x-auto">
          <table className="w-full text-sm">
            <thead className={HEAD}>
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium"><span className="sr-only">{COPY.OVERVIEW_NUMBER}</span></th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_CRM_DEALS}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_CRM_VALUE}</th>
                <th scope="col" className="py-1.5 pl-3 text-right font-medium">{COPY.OVERVIEW_CRM_SHARE}</th>
              </tr>
            </thead>
            <TotalRows label={COPY.OVERVIEW_CRM_WON(crm.name)} total={crm.won} read={read}>
              {/* The won deals with no close date: one line under Won (Ruling 5). */}
              {undated !== null && undated > 0 && (
                <tr><td colSpan={4} className="py-1.5 text-xs text-warn">{COPY.OVERVIEW_CRM_UNDATED(crm.name, undated)}</td></tr>
              )}
            </TotalRows>
            <TotalRows label={COPY.OVERVIEW_CRM_OPEN(crm.name)} total={crm.open} read={read} className="border-t border-line" />
          </table>
        </div>
      )}
      {crm.otherCurrency > 0 && <p className={NOTE}>{COPY.OVERVIEW_CRM_OTHER_CURRENCY(crm.otherCurrency)}</p>}
    </Block>
  );
}

/**
 * The block "In {CRM}" (`read.overview.crm`), or without a connected CRM the one line that links to the CRM on Integrations,
 * across the page below the blocks.
 */
export function CrmBlock({ read, clock, readTotals }: { read: OverviewRead; clock: OverviewClock; readTotals: ReadTotals }) {
  const { crm } = read.overview;
  if (crm === null) {
    return (
      <p className="rounded-lg border border-dashed border-line px-3.5 py-2.5 text-[13px] lg:col-span-2">
        <AppLink href={CRM_SETUP_HREF} className={LINK}>{COPY.OVERVIEW_CRM_CONNECT}</AppLink>
      </p>
    );
  }
  return <CrmNumbers crm={crm} read={read} clock={clock} readTotals={readTotals} />;
}
