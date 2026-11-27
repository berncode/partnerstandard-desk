import { describe, expect, it } from 'vitest';
import { isUnclearNumber, parseNumber } from './parse-number';

describe('parseNumber', () => {
  it.each([
    ['12000', 12000],
    ['12,000', 12000],
    [' 1,234.5 ', 1234.5],
    ['12,5', 12.5],
    ['2,50', 2.5],
    ['12.000,50', 12000.5],
    ['1,234.5', 1234.5],
    ['1,234', 1234],
    ['1.234.567', 1234567],
    ['1.5', 1.5],
    ['€1,200', 1200],
    ['CHF 1 500', 1500],
    ['85%', 85],
    ['8,5 %', 8.5],
    ['-800', -800],
    ['12,', 12],
  ])('reads %j as %d', (typed, n) => {
    expect(parseNumber(typed)).toBe(n);
  });

  it.each(['1,2,3', 'abc', '12x', '', '-', '1.2.3', '1.234,5,6', '1,23.4'])('reads %j as not a number', (typed) => {
    expect(parseNumber(typed)).toBeNaN();
  });
});

describe('isUnclearNumber', () => {
  it.each(['12.000', '1.000', '999.999', ' 12.000 '])('%s may be 12 or 12000', (typed) => {
    expect(isUnclearNumber(typed)).toBe(true);
  });
  it.each(['12,000', '12.5', '12.50', '12000', '1.234.567', '1234.567', '12.0000', '', 'abc', '€12.000,50'])('%s is clear (or not a number at all)', (typed) => {
    expect(isUnclearNumber(typed)).toBe(false);
  });
  it.each(['€12.000', '12.000 €', 'CHF 12.000', '$1.500', '£ 999.999'])('%s with a currency sign may still be 12 or 12000', (typed) => {
    expect(isUnclearNumber(typed)).toBe(true);
  });
  it.each([['€12,000', 12000], ['€12.5', 12.5], ['12,000 CHF', 12000]])('%s with a currency sign is clear and reads as %s', (typed, n) => {
    expect(isUnclearNumber(typed)).toBe(false);
    expect(parseNumber(typed)).toBe(n);
  });
});
