// The time rules plan links and personal links share. No I/O.
import type { IsoDateTime } from '@partner-desk/core';

export const DAY_MS = 86_400_000;

/** True when a link last used (or, never used, made) at `since` has gone unused for more than `idleDays` by `now`. */
export function idleFor(since: IsoDateTime, now: IsoDateTime, idleDays: number): boolean {
  return Date.parse(now) - Date.parse(since) > idleDays * DAY_MS;
}
