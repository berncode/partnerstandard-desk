import { describe, expect, it } from 'vitest';
import { dealCounts, sortDeals } from './derived';
import type { Deal } from './types';

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open',
    stage: 'registered', stageSince: '2026-10-01', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
    lead: null, crmId: null, updatedAt: '2026-10-01T09:00:00.000Z', updatedBy: 'Sam', ...over,
  };
}
const won = (closedOn: string, over: Partial<Deal> = {}) => deal({ status: 'won', closedOn, ...over });

describe('dealCounts', () => {
  it('counts deals won inside the horizon, both ends included', () => {
    const deals = [won('2026-09-30'), won('2026-10-01'), won('2026-12-31'), won('2027-01-01')];
    expect(dealCounts(deals, 'p_1', '2026-10-01', '2026-12-31').won).toBe(2);
  });

  it('counts only the deals the partner brought as won by the partner', () => {
    const deals = [won('2026-10-05'), won('2026-10-06', { broughtBy: 'us' }), won('2026-10-07', { broughtBy: 'partner' })];
    const counts = dealCounts(deals, 'p_1', '2026-10-01', '2026-12-31');
    expect(counts.won).toBe(3);
    expect(counts.wonByPartner).toBe(2);
  });

  it('counts open deals and adds their value, whatever their dates', () => {
    const deals = [
      deal({ value: 1000 }), deal({ value: null }), deal({ value: 250.5, closedOn: '2020-01-01' }),
      won('2026-10-05', { value: 9999 }), deal({ status: 'lost', closedOn: '2026-10-05', value: 5 }),
    ];
    const counts = dealCounts(deals, 'p_1', '2026-10-01', '2026-12-31');
    expect(counts.open).toBe(3);
    expect(counts.openValue).toBe(1250.5);
  });

  it('ignores the deals of another partner', () => {
    const deals = [won('2026-10-05', { partnerId: 'p_2' }), deal({ partnerId: 'p_2', value: 10 })];
    expect(dealCounts(deals, 'p_1', '2026-10-01', '2026-12-31')).toEqual({ won: 0, wonByPartner: 0, open: 0, openValue: 0 });
  });
});

describe('sortDeals', () => {
  it('puts open deals first, then newest update first within a status', () => {
    const a = deal({ id: 'd_a', status: 'won', closedOn: '2026-10-01', updatedAt: '2026-10-09T00:00:00.000Z' });
    const b = deal({ id: 'd_b', updatedAt: '2026-10-02T00:00:00.000Z' });
    const c = deal({ id: 'd_c', updatedAt: '2026-10-03T00:00:00.000Z' });
    const d = deal({ id: 'd_d', status: 'lost', closedOn: '2026-10-01', updatedAt: '2026-10-08T00:00:00.000Z' });
    const e = deal({ id: 'd_e', status: 'won', closedOn: '2026-10-01', updatedAt: '2026-10-10T00:00:00.000Z' });
    expect(sortDeals([a, b, c, d, e]).map((x) => x.id)).toEqual(['d_c', 'd_b', 'd_e', 'd_a', 'd_d']);
  });

  it('puts a deal that was never updated last in its status, and does not change the input', () => {
    const list = [deal({ id: 'd_a', updatedAt: null }), deal({ id: 'd_b' })];
    expect(sortDeals(list).map((x) => x.id)).toEqual(['d_b', 'd_a']);
    expect(list.map((x) => x.id)).toEqual(['d_a', 'd_b']);
  });
});
