// Lookups the numbers and the checks share, so each rule lives once.
import type { OverviewInput, OverviewReview } from './types';

/** A review's deals won target and actual (either may be null); null when it has no such number. */
export function dealsWonOf(review: OverviewReview): { target: number | null; actual: number | null } | null {
  const n = review.numbers.find((x) => x.key === 'dealsWon');
  return n === undefined ? null : { target: n.target, actual: n.actual };
}

/**
 * [builder's call] A review counts under its partner's program as the Partners file says today; one lookup. A program
 * not in the directory counts as none (null).
 */
export function programOfReview(input: Pick<OverviewInput, 'book' | 'programs'>, review: OverviewReview): string | null {
  const id = input.book.partners.find((x) => x.id === review.partnerId)?.programId ?? null;
  return id !== null && input.programs.some((p) => p.programId === id) ? id : null;
}
