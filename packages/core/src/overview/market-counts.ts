import type { RecruitmentStep } from '@partner-desk/method';
import { viewOf } from '../partners/views';
import type { PartnerBook } from '../partners/types';

/** What a Markets card shows: partners per Recruitment step, the signed ones, and those closed (turned down or exited). */
export interface MarketCounts {
  steps: Record<RecruitmentStep, number>;
  signed: number;
  closed: number;
}

/**
 * Counts the partners linked to one market, each once. A closed or exited partner is counted in `closed` and in no
 * stage column; a signed partner (any stage after Recruitment) is in `signed`.
 */
export function marketCounts(book: PartnerBook, marketId: string): MarketCounts {
  const counts: MarketCounts = { steps: { researched: 0, discovery_call: 0, qualification: 0, map: 0 }, signed: 0, closed: 0 };
  const linked = new Set(book.marketLinks.filter((l) => l.marketId === marketId).map((l) => l.partnerId));
  for (const partner of book.partners) {
    if (!linked.has(partner.id)) continue;
    switch (viewOf(partner)) {
      case 'closed':
        counts.closed++;
        break;
      case 'active':
        counts.signed++;
        break;
      case 'potential':
        counts.steps[partner.step ?? 'researched']++;
        break;
    }
  }
  return counts;
}
