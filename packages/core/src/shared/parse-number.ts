/** Thousands marks: groups of exactly three digits after at least one digit. */
const grouped = (digits: string, mark: ',' | '.') =>
  new RegExp(`^\\d+(?:\\${mark}\\d{3})+$`).test(digits) ? digits.replaceAll(mark, '') : null;

/**
 * What people type, read back as a number, in English or European style. Currency signs, % and spaces are ignored.
 * With both `.` and `,` the later one is the decimal mark. With only commas, commas before groups of three digits are
 * thousands marks (1,234), else a single comma is the decimal mark (12,5). With only dots, one dot is the decimal mark
 * (1.5), several before groups of three are thousands marks (1.234.567). A leading minus is kept. Anything else is NaN.
 */
/** What `parseNumber` ignores before it reads: currency signs, % and spaces. `isUnclearNumber` ignores exactly the same. */
const withoutSigns = (text: string): string => text.replace(/CHF|[€$£%\s]/gi, '');

export function parseNumber(text: string): number {
  let s = withoutSigns(text);
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s)) return NaN;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let plain: string | null;
  if (lastDot >= 0 && lastComma >= 0) {
    const [decimal, thousands] = lastDot > lastComma ? (['.', ','] as const) : ([',', '.'] as const);
    const at = s.lastIndexOf(decimal);
    const whole = grouped(s.slice(0, at), thousands);
    const fraction = s.slice(at + 1);
    plain = whole !== null && /^\d*$/.test(fraction) ? `${whole}.${fraction}` : null;
  } else if (lastComma >= 0 || lastDot >= 0) {
    const mark = lastComma >= 0 ? ',' : '.';
    const marks = s.split(mark).length - 1;
    const thousands = (mark === ',' || marks > 1) ? grouped(s, mark) : null;
    // A single mark not before a group of three is the decimal mark; "12," while typing reads as 12.
    plain = thousands ?? (marks === 1 && /^\d+[.,]\d*$/.test(s) ? s.replace(mark, '.') : null);
  } else {
    plain = s;
  }
  if (plain === null) return NaN;
  const n = Number(plain);
  return negative ? -n : n;
}

/**
 * One to three digits, a dot, then three digits, and nothing else once the signs `parseNumber` ignores are gone: "12.000",
 * "€12.000" and "CHF 12.000" may be 12 or 12000. `parseNumber` reads them as 12; a screen that takes typed money says it is
 * unclear instead of guessing. "12,000" stays 12000, "12.5" stays 12.5.
 */
const UNCLEAR = /^\d{1,3}\.\d{3}$/;
export const isUnclearNumber = (text: string): boolean => UNCLEAR.test(withoutSigns(text));
