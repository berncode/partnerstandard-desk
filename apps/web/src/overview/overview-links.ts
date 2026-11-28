// The Overview's addresses: its own, with the period, and the pages its names and numbers open. The Partners page's
// filtered address is `partnersAddress` (partners-model.ts), beside the query it writes. Pure: no React, no I/O.
import { OVERVIEW_PERIODS, type OverviewPeriod, type ReviewRef } from '@partner-desk/core';
import { programPath } from '@/programs/steps';
import { reviewPath } from '@/reviews/review-model';

/**
 * The Overview for a period, kept in the address (plan decision 6). [builder's call] This quarter, the default, has the
 * plain address, as Partners writes only what is set. Costs if wrong: `?period=quarter` in a link that is shared.
 */
export const overviewAddress = (period: OverviewPeriod): string => (period === 'quarter' ? '/overview' : `/overview?period=${period}`);

/** The period the address names; nothing for a missing or unknown one (or one given twice), which reads as this quarter. */
export const periodOf = (value: unknown): OverviewPeriod | undefined => OVERVIEW_PERIODS.find((p) => p === value);

/** A partner's page, by its company (as This week links it). */
export const partnerPage = (accountId: string): string => `/partners/${encodeURIComponent(accountId)}`;

/** A held review's own page. */
export const reviewAddress = (ref: ReviewRef): string => reviewPath(ref.mapId, ref.reviewId);

/** A market's page: a market's name on the Overview opens it. */
export const marketAddress = (marketId: string): string => `/markets/${encodeURIComponent(marketId)}`;

/** A program's first step, as the Programs page opens it. */
export const programAddress = (programId: string): string => programPath(programId, 'why');

/** The Deals page, where the registrations that wait for an answer are listed first. */
export const DEALS_ADDRESS = '/deals';
