import { describe, expect, it } from 'vitest';
import { inRange, OVERVIEW_PERIODS, periodRange } from './period';

describe('periodRange', () => {
  it('lists the three periods', () => {
    expect([...OVERVIEW_PERIODS]).toEqual(['quarter', 'last-quarter', 'last-12-months']);
  });
  it('starts this quarter on its first day', () => {
    expect(periodRange('quarter', '2026-11-28')).toEqual({ period: 'quarter', from: '2026-10-01', to: '2026-11-28' });
    expect(periodRange('quarter', '2026-01-01')).toEqual({ period: 'quarter', from: '2026-01-01', to: '2026-01-01' });
  });
  it('takes the whole quarter before', () => {
    expect(periodRange('last-quarter', '2026-11-28')).toEqual({ period: 'last-quarter', from: '2026-07-01', to: '2026-09-30' });
    expect(periodRange('last-quarter', '2026-02-10')).toEqual({ period: 'last-quarter', from: '2025-10-01', to: '2025-12-31' });
  });
  it('runs last 12 months from the day after the date a year ago, also on 29 February', () => {
    expect(periodRange('last-12-months', '2026-11-28')).toEqual({ period: 'last-12-months', from: '2025-11-29', to: '2026-11-28' });
    expect(periodRange('last-12-months', '2028-02-29')).toEqual({ period: 'last-12-months', from: '2027-03-01', to: '2028-02-29' });
  });
});

describe('inRange', () => {
  const q = periodRange('quarter', '2026-11-28');
  it('includes both ends', () => {
    expect(inRange('2026-10-01', q)).toBe(true);
    expect(inRange('2026-11-28', q)).toBe(true);
    expect(inRange('2026-09-30', q)).toBe(false);
    expect(inRange('2026-11-29', q)).toBe(false);
  });
  it('is false for null', () => {
    expect(inRange(null, q)).toBe(false);
  });
});
