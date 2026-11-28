// What a deal line says beside its customer, for every page that shows the lines (the business review's section, its
// present view and the partner's own page). No client code and no hooks: the partner's summary route imports it too.
import { dayLabel, type DealLine } from '@partner-desk/core';
import { COPY, DEAL_STAGE_CHOICE_LABELS } from '@partner-desk/copy';

/**
 * What a line says beside its customer: its mark ("New", "Moved from First call") and its day ("since 3 Dec 2026" while
 * it is open, "Won on 1 Oct 2026" or "Lost on …" once closed). One place for the words, so every screen reads alike.
 * Null where there is nothing to say.
 */
export function dealLineTexts(line: Pick<DealLine, 'change' | 'stage' | 'since'>): { mark: string | null; day: string | null } {
  const { change, stage, since } = line;
  const mark = change === null ? null
    : change.kind === 'new' ? COPY.REVIEW_DEALS_NEW : COPY.REVIEW_DEALS_MOVED_FROM(DEAL_STAGE_CHOICE_LABELS[change.from]);
  if (since === null) return { mark, day: null };
  const day = dayLabel(since);
  return { mark, day: stage === 'won' ? COPY.REVIEW_DEAL_WON_ON(day) : stage === 'lost' ? COPY.REVIEW_DEAL_LOST_ON(day) : COPY.DEAL_STAGE_SINCE(day) };
}

/** The mark as a small pill. */
export function DealMark({ text }: { text: string }) {
  return <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-strong">{text}</span>;
}
