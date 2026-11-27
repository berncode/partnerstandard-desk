import { describe, expect, it } from 'vitest';
import { DAY_MS, idleFor } from './link-times';

const now = '2026-11-27T09:30:00.000Z';

describe('idleFor', () => {
  it('counts more than the days, to the second', () => {
    expect(idleFor('2026-08-29T09:30:00.000Z', now, 90)).toBe(false);
    expect(idleFor('2026-08-29T09:29:59.000Z', now, 90)).toBe(true);
  });

  it('knows the length of a day', () => {
    expect(DAY_MS).toBe(24 * 60 * 60 * 1000);
  });
});
