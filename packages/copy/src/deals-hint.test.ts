import { describe, expect, it } from 'vitest';
import { COPY } from './copy';

describe('REVIEW_DEALS_HINT', () => {
  it.each([
    [0, 0, 'None on the deals list'],
    [1, 0, '1 on the deals list, none brought by the partner'],
    [1, 1, '1 on the deals list, brought by the partner'],
    [2, 1, '2 on the deals list, 1 brought by the partner'],
    [3, 3, '3 on the deals list, all brought by the partner'],
    [3, 0, '3 on the deals list, none brought by the partner'],
  ])('%i won, %i by the partner', (won, byPartner, text) => {
    expect(COPY.REVIEW_DEALS_HINT(won, byPartner)).toBe(text);
  });
});
