import { describe, expect, it, vi } from 'vitest';
import {
  DAY_MS, idleFor, isEmailAddress, later, renewedExpiry, sessionEnded, TOUCH_EVERY_MS, touchDue, withinLimits,
} from './link-times';
import { createMemoryMapAccess } from './testing';

const now = '2026-11-27T09:30:00.000Z';
const MINUTE = 60_000;

describe('idleFor', () => {
  it('counts more than the days, to the second', () => {
    expect(idleFor('2026-08-29T09:30:00.000Z', now, 90)).toBe(false);
    expect(idleFor('2026-08-29T09:29:59.000Z', now, 90)).toBe(true);
  });

  it('knows the length of a day', () => {
    expect(DAY_MS).toBe(24 * 60 * 60 * 1000);
  });
});

describe('later', () => {
  it('adds milliseconds to a time', () => {
    expect(later(now, 30 * DAY_MS)).toBe('2026-12-27T09:30:00.000Z');
    expect(TOUCH_EVERY_MS).toBe(60 * MINUTE);
  });
});

describe('renewedExpiry', () => {
  it('renews a session at most hourly', () => {
    expect(renewedExpiry(later(now, 30 * DAY_MS - 59 * MINUTE), now, 30)).toBeNull();
    expect(renewedExpiry(later(now, 30 * DAY_MS - 61 * MINUTE), now, 30)).toBe(later(now, 30 * DAY_MS));
  });
});

describe('touchDue', () => {
  it('records a link’s use when never recorded, or at least an hour ago', () => {
    expect(touchDue(null, now)).toBe(true);
    expect(touchDue(later(now, -59 * MINUTE), now)).toBe(false);
    expect(touchDue(later(now, -61 * MINUTE), now)).toBe(true);
  });
});

describe('sessionEnded', () => {
  it('ends at its expiry and after', () => {
    expect(sessionEnded(later(now, 1), now)).toBe(false);
    expect(sessionEnded(now, now)).toBe(true);
    expect(sessionEnded(later(now, -1), now)).toBe(true);
  });
});

describe('isEmailAddress', () => {
  it('takes a well-formed address, trimmed, of at most 254 characters', () => {
    expect(isEmailAddress(' A@B.example ')).toBe(true);
    expect(isEmailAddress('not-an-email')).toBe(false);
    expect(isEmailAddress(`${'a'.repeat(244)}@x.example`)).toBe(true);
    expect(isEmailAddress(`${'a'.repeat(245)}@x.example`)).toBe(false);
    for (const odd of [42, null, undefined, {}]) expect(isEmailAddress(odd)).toBe(false);
  });
});

describe('withinLimits', () => {
  it('counts every key on every call, and is false once one is over its limit', async () => {
    const limiter = createMemoryMapAccess().limiter;
    const hit = vi.spyOn(limiter, 'hit');
    const keys = [{ key: 'first', limit: 5 }, { key: 'second', limit: 20 }];
    const nowMs = Date.parse(now);
    const answers: boolean[] = [];
    for (let i = 0; i < 6; i++) answers.push(await withinLimits(limiter, keys, 3_600_000, nowMs));
    expect(answers).toEqual([true, true, true, true, true, false]);
    expect(hit.mock.calls.filter(([key]) => key === 'second')).toHaveLength(6);
    expect(hit).toHaveBeenCalledWith('second', 20, 3_600_000, nowMs);
  });
});
