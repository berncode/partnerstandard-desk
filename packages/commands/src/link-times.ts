// The rules plan links and personal links share: their times, the address a person types to ask for a new link, and the
// rate limits on asking. Pure but for `withinLimits`, which counts on the limiter it is given.
import type { IsoDateTime } from '@partner-desk/core';
import type { RateLimiter } from './directory';

export const DAY_MS = 86_400_000;

/** A session in use is renewed, and its link's last use recorded, at most this often. */
export const TOUCH_EVERY_MS = 3_600_000;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** True when a link last used (or, never used, made) at `since` has gone unused for more than `idleDays` by `now`. */
export function idleFor(since: IsoDateTime, now: IsoDateTime, idleDays: number): boolean {
  return Date.parse(now) - Date.parse(since) > idleDays * DAY_MS;
}

export function later(iso: IsoDateTime, ms: number): IsoDateTime {
  return new Date(Date.parse(iso) + ms).toISOString();
}

/** The new expiry of a session in use, or null when it was renewed less than TOUCH_EVERY_MS ago. */
export function renewedExpiry(expiresAt: IsoDateTime, now: IsoDateTime, sessionDays: number): IsoDateTime | null {
  const full = sessionDays * DAY_MS;
  return Date.parse(expiresAt) - Date.parse(now) < full - TOUCH_EVERY_MS ? later(now, full) : null;
}

/** Whether the link's use is recorded now: never recorded, or at least TOUCH_EVERY_MS ago. */
export function touchDue(lastUsedAt: IsoDateTime | null, now: IsoDateTime): boolean {
  return !lastUsedAt || Date.parse(now) - Date.parse(lastUsedAt) >= TOUCH_EVERY_MS;
}

/** A session ends at its expiry. */
export function sessionEnded(expiresAt: IsoDateTime, now: IsoDateTime): boolean {
  return Date.parse(expiresAt) <= Date.parse(now);
}

/**
 * A well-formed address after normalizeEmail, at most 254 characters. The length is that of the text as typed, as the
 * plan links have always counted it; normalizeEmail's lower case changes nothing the check looks at, so only its trim is
 * done here (link-times imports nothing of map-links).
 */
export function isEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && EMAIL.test(value.trim());
}

/** Counts one attempt on every key (all counted, as requestNewMapLink counts both today); true when none is over its limit. */
export async function withinLimits(
  rateLimits: RateLimiter, keys: Array<{ key: string; limit: number }>, windowMs: number, nowMs: number,
): Promise<boolean> {
  let within = true;
  for (const { key, limit } of keys) {
    if (!(await rateLimits.hit(key, limit, windowMs, nowMs))) within = false;
  }
  return within;
}
