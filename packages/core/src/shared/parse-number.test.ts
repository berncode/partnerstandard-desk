import { describe, expect, it } from 'vitest';
import { parseNumber } from './parse-number';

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
