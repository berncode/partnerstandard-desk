import { describe, expect, it } from 'vitest';
import { reviewPath } from '@/reviews/review-model';
import {
  DEALS_ADDRESS, marketAddress, overviewAddress, partnerPage, periodOf, programAddress, reviewAddress,
} from './overview-links';

describe('the Overview’s own address', () => {
  it('keeps the period in the address, and a plain address for this quarter', () => {
    expect(overviewAddress('quarter')).toBe('/overview');
    expect(overviewAddress('last-quarter')).toBe('/overview?period=last-quarter');
    expect(overviewAddress('last-12-months')).toBe('/overview?period=last-12-months');
  });

  it('reads the period from the address, and nothing for one it does not know', () => {
    expect(periodOf('last-quarter')).toBe('last-quarter');
    expect(periodOf('last-12-months')).toBe('last-12-months');
    expect(periodOf('quarter')).toBe('quarter');
    expect(periodOf('year')).toBeUndefined();
    expect(periodOf(undefined)).toBeUndefined();
    expect(periodOf(['last-quarter', 'quarter'])).toBeUndefined();
  });
});

describe('the pages a number on the Overview opens', () => {
  it('opens a partner’s page by its company', () => {
    expect(partnerPage('a_contoso')).toBe('/partners/a_contoso');
  });

  it('opens a held review on its own page', () => {
    expect(reviewAddress({ mapId: 'map_1', reviewId: 'rv_1', partnerId: 'p_1', heldOn: '2026-10-15' })).toBe(reviewPath('map_1', 'rv_1'));
    expect(reviewAddress({ mapId: 'map_1', reviewId: 'rv_1', partnerId: 'p_1', heldOn: '2026-10-15' })).toBe('/plans/map_1/review/rv_1');
  });

  it('opens a market, a program and the deals', () => {
    expect(marketAddress('m_1')).toBe('/markets/m_1');
    expect(programAddress('pg_1')).toBe('/programs/pg_1/why');
    expect(DEALS_ADDRESS).toBe('/deals');
  });
});
