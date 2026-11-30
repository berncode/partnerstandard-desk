// Dates in the owner's timezone (Settings), so the server's render and the browser's agree.

/** The owner's timezone until they pick one in Settings (the commands' DEFAULT_TIME_ZONE). */
export const DEFAULT_TIME_ZONE = 'Europe/Berlin';

/** A day in the owner's timezone: "1 Nov 2026". */
export const dayIn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone }).format(new Date(iso));

/** A day and a time in the owner's timezone, for a delivery: "1 Nov, 10:00". */
export const timeIn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(iso));

/** A day and a time with the zone's short name, for someone who may not be in it: "1 Nov, 10:00 CET". */
export const timeWithZoneIn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone, timeZoneName: 'short' }).format(new Date(iso));

/** The day `now` falls on in a timezone, as an IsoDate ("2026-11-27"): what "today" means for a protection that ends on a day. */
export const todayIn = (timeZone: string, now: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));

/** A time in the owner's timezone: only the time on the day `now` falls on there ("06:12"), else with its day ("29 Nov, 06:12"). */
export const timeTodayIn = (iso: string, timeZone: string, now: string): string => (todayIn(timeZone, iso) === todayIn(timeZone, now)
  ? new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(iso))
  : timeIn(iso, timeZone));
