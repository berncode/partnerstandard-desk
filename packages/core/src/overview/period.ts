// The periods the Overview counts in (plan decision 6): calendar quarters of the owner's date, and the last 12 months.
import { addDays } from '../maps/dates';
import type { IsoDate } from '../partners/types';

export const OVERVIEW_PERIODS = ['quarter', 'last-quarter', 'last-12-months'] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number];
export interface PeriodRange { period: OverviewPeriod; from: IsoDate; to: IsoDate }

const pad = (n: number) => String(n).padStart(2, '0');
const lastDayOf = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The range of a period for the owner's date `today`. */
export function periodRange(period: OverviewPeriod, today: IsoDate): PeriodRange {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const quarterStart = Math.floor((month - 1) / 3) * 3 + 1;
  if (period === 'quarter') return { period, from: `${year}-${pad(quarterStart)}-01`, to: today };
  if (period === 'last-quarter') {
    const startMonth = quarterStart - 3;
    const fromYear = startMonth < 1 ? year - 1 : year;
    const fromMonth = startMonth < 1 ? startMonth + 12 : startMonth;
    const endMonth = fromMonth + 2;
    return { period, from: `${fromYear}-${pad(fromMonth)}-01`, to: `${fromYear}-${pad(endMonth)}-${pad(lastDayOf(fromYear, endMonth))}` };
  }
  // The same date a year ago; 29 February has no such date a year earlier, so it is 28 February.
  const day = Math.min(Number(today.slice(8, 10)), lastDayOf(year - 1, month));
  return { period, from: addDays(`${year - 1}-${pad(month)}-${pad(day)}`, 1), to: today };
}

/** A date inside the range, both ends included; false for null. */
export function inRange(date: IsoDate | null, range: PeriodRange): boolean {
  return date !== null && date >= range.from && date <= range.to;
}
