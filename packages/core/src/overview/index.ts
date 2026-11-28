import { overviewChecks, type OverviewCheck } from './checks';
import { overviewNumbers } from './numbers';
import type { OverviewInput, OverviewNumbers } from './types';

export * from './period';
export * from './types';
export * from './market-counts';
export * from './numbers';
export * from './checks';

export type Overview = OverviewNumbers & { checks: OverviewCheck[] };

/** The Overview's numbers and the checks that run on them. */
export function overviewOf(input: OverviewInput): Overview {
  const numbers = overviewNumbers(input);
  return { ...numbers, checks: overviewChecks(input, numbers) };
}
export * from './review-lookups';
