// The CRM's totals the Overview shows beside the partner deals (design "The Overview, with a CRM connected"): what a
// totals read asks the CRM, and the `totals` rows of the CRM tab that keep its answer (Ruling 2). Only counts and sums
// are kept, never a CRM deal. Pure: the commands read the CRM and write the rows.
import { z } from 'zod';
import type { CrmRow } from '../deals/crm-rows';
import { DEAL_STAGES, type DealBook } from '../deals/types';
import { isValidIsoDate } from '../maps/dates';
import { OVERVIEW_PERIODS, periodRange, type PeriodRange } from '../overview/period';
import type { IsoDate, IsoDateTime } from '../partners/types';
import { pipelineOf, type CrmKind, type CrmTotal, type CrmTotals, type CrmTotalsQuery } from './contract';
import { pipelineMatchOf, stageMatchOf } from './matches';

/**
 * How long each CRM's totals stay fresh, in milliseconds (Ruling P): Twenty adds up its deals itself, so a read is
 * cheap: live within a minute (Ruling X; not 0, as each read writes the Deals file, which would put no floor under the
 * Google calls of Overview opens); HubSpot pages through them, so 15 minutes. The one source: the adapters'
 * `traits.totalsFreshMs`, the totals read, and the Overview, which a team member reads with no key.
 */
export const CRM_TOTALS_FRESH_MS: Record<CrmKind, number> = { twenty: 60_000, hubspot: 15 * 60_000 };

/** Which total a `totals` row holds, by its `crmId`: the open deals today, the undated won ones, or won in a range. */
const OPEN = 'open';
const UNDATED = 'undated';
const WON = /^won:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/;

/** A `totals` row as a read writes it: its id, kind and stamp come with the write. */
export type TotalsRow = Omit<CrmRow, 'id' | 'kind' | 'updatedAt' | 'updatedBy'>;

/** The totals kept on the CRM tab. readAt: when they were read; null with none. A total that isn't kept is null. */
export interface KeptTotals {
  readAt: IsoDateTime | null;
  /** By `rangeKey`. */
  won: Record<string, CrmTotal>;
  open: CrmTotal | null;
  undated: number | null;
}

/** The key, and the `crmId` of the row, of the won deals in a range: `won:<from>:<to>`. */
export function rangeKey(range: Pick<PeriodRange, 'from' | 'to'>): string {
  return `won:${range.from}:${range.to}`;
}

const isOpenStage = (desk: string) => (DEAL_STAGES as readonly string[]).includes(desk);

/**
 * What a totals read asks the CRM: the stages matched to Won, and to the four open stages, in the CRM tab's order (a
 * stage matched to Lost, or to nothing, counts in neither); where pipelines are ticked (HubSpot), only their stages.
 * Each range once, by its key.
 */
export function totalsQueryOf(
  book: DealBook, input: { today: IsoDate; currency: string; ranges: ReadonlyArray<Pick<PeriodRange, 'from' | 'to'>> },
): CrmTotalsQuery {
  const { ticked } = pipelineMatchOf(book);
  const counted = (value: string) => {
    if (ticked.size === 0) return true;
    const pipeline = pipelineOf(value);
    return pipeline !== null && ticked.has(pipeline);
  };
  const wonStages: string[] = [];
  const openStages: string[] = [];
  for (const [value, desk] of stageMatchOf(book)) {
    if (!counted(value)) continue;
    if (desk === 'won') wonStages.push(value);
    else if (isOpenStage(desk)) openStages.push(value);
  }
  const ranges = new Map<string, CrmTotalsQuery['ranges'][number]>();
  for (const { from, to } of input.ranges) {
    const key = rangeKey({ from, to });
    if (!ranges.has(key)) ranges.set(key, { key, from, to });
  }
  return { wonStages, openStages, ranges: [...ranges.values()], today: input.today, currency: input.currency };
}

const numbersOf = (total: CrmTotal) => ({ deals: total.deals, value: total.value, otherCurrency: total.otherCurrency });

/**
 * The rows a read keeps of the CRM's answer: `open`, `undated`, then each range of the query, its numbers as JSON
 * (`{"deals":n,"value":n,"otherCurrency":n}`; undated `{"deals":n}`). A range the answer lacks has no row.
 */
export function totalsRowsOf(totals: CrmTotals, query: CrmTotalsQuery): TotalsRow[] {
  const row = (crmId: string, numbers: object): TotalsRow => ({ crmId, crmName: '', desk: JSON.stringify(numbers) });
  return [
    row(OPEN, numbersOf(totals.open)),
    row(UNDATED, { deals: totals.undated }),
    ...query.ranges.flatMap((range) => {
      const total = totals.won[range.key];
      return total === undefined ? [] : [row(rangeKey(range), numbersOf(total))];
    }),
  ];
}

const count = z.number().int().nonnegative();
const totalSchema = z.object({ deals: count, value: z.number(), otherCurrency: count });
const undatedSchema = z.object({ deals: count });

/** The numbers a row's JSON holds; null when it doesn't parse or isn't them. */
function parsed<T>(schema: z.ZodType<T>, desk: string): T | null {
  try {
    const out = schema.safeParse(JSON.parse(desk));
    return out.success ? out.data : null;
  } catch {
    return null;
  }
}

/**
 * The totals the CRM tab keeps. Tolerant: a row whose JSON doesn't parse, whose key names no total, or that has no
 * time is left out, its time with it; of two rows of one total, the first readable one counts. [builder's call]
 * `readAt` is the oldest time of the rows it reads (a read writes them all at once, so they share one): kept totals are
 * never shown fresher than their oldest row. Costs if wrong: rows written at different times read as stale sooner.
 */
export function keptTotalsOf(book: DealBook): KeptTotals {
  const kept: KeptTotals = { readAt: null, won: {}, open: null, undated: null };
  let oldest = Number.POSITIVE_INFINITY;
  for (const row of book.crm) {
    if (row.kind !== 'totals' || row.updatedAt === null) continue;
    const at = Date.parse(row.updatedAt);
    if (Number.isNaN(at)) continue;
    if (!take(kept, row)) continue;
    if (at < oldest) {
      oldest = at;
      kept.readAt = row.updatedAt;
    }
  }
  return kept;
}

/**
 * Whether kept totals need no read: they hold the won deals of each of today's periods (`OVERVIEW_PERIODS`), the open
 * deals and the undated ones, read no longer than `freshMs` before `now`. A time that can't be read is as old as none.
 */
export function totalsFresh(kept: KeptTotals, input: { today: IsoDate; now: IsoDateTime; freshMs: number }): boolean {
  const covered = kept.open !== null && kept.undated !== null
    && OVERVIEW_PERIODS.every((period) => kept.won[rangeKey(periodRange(period, input.today))] !== undefined);
  const age = kept.readAt === null ? Number.NaN : Date.parse(input.now) - Date.parse(kept.readAt);
  return covered && age <= input.freshMs;
}

/** Puts a row's total into `kept`, unless it has that total already or can't read the row; whether it did. */
function take(kept: KeptTotals, row: CrmRow): boolean {
  if (row.crmId === OPEN) {
    if (kept.open !== null) return false;
    kept.open = parsed(totalSchema, row.desk);
    return kept.open !== null;
  }
  if (row.crmId === UNDATED) {
    if (kept.undated !== null) return false;
    kept.undated = parsed(undatedSchema, row.desk)?.deals ?? null;
    return kept.undated !== null;
  }
  const range = WON.exec(row.crmId);
  if (range === null || !isValidIsoDate(range[1]!) || !isValidIsoDate(range[2]!) || kept.won[row.crmId] !== undefined) return false;
  const total = parsed(totalSchema, row.desk);
  if (total === null) return false;
  kept.won[row.crmId] = total;
  return true;
}
