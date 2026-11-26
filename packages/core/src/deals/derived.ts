// What the deals list shows without storing it: the counts the review scorecard is offered, and the order of the list.
import type { IsoDate } from '../partners/types';
import type { Deal, DealStatus } from './types';

export interface DealCounts {
  /** Deals won with a close date from `from` to `until`, both included. */
  won: number;
  /** Of those, the ones the partner brought. */
  wonByPartner: number;
  /** Deals open now, whatever their dates. */
  open: number;
  /** Their value added up; a deal with no value adds 0. */
  openValue: number;
}

export function dealCounts(deals: Deal[], partnerId: string, from: IsoDate, until: IsoDate): DealCounts {
  const counts: DealCounts = { won: 0, wonByPartner: 0, open: 0, openValue: 0 };
  for (const deal of deals) {
    if (deal.partnerId !== partnerId) continue;
    if (deal.status === 'open') {
      counts.open += 1;
      counts.openValue += deal.value ?? 0;
    } else if (deal.status === 'won' && deal.closedOn !== null && deal.closedOn >= from && deal.closedOn <= until) {
      counts.won += 1;
      if (deal.broughtBy === 'partner') counts.wonByPartner += 1;
    }
  }
  return counts;
}

const STATUS_RANK: Record<DealStatus, number> = { open: 0, won: 1, lost: 2 };

/** Open deals first, then won, then lost; newest update first within each. A deal never updated comes last. */
export function sortDeals(deals: Deal[]): Deal[] {
  return deals.slice().sort((a, b) => {
    if (a.status !== b.status) return STATUS_RANK[a.status] - STATUS_RANK[b.status];
    return (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');
  });
}
