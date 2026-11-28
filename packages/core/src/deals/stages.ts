// A deal's stage as every screen and tool shows it. The status (open, won, lost) stays the source of every count,
// filter and registration rule; the stage sits beside it and says where an open deal stands.
import type { IsoDate } from '../partners/types';
import { sortDeals } from './derived';
import { DEAL_STAGES, type Deal, type DealStage, type DealStatus } from './types';

/** An open deal's stage as every screen and tool shows it: its own, or 'registered' for none. Null once won or lost. */
export function openStage(deal: Pick<Deal, 'status' | 'stage'>): DealStage | null {
  if (deal.status !== 'open') return null;
  return deal.stage ?? 'registered';
}

/** The open deal's stageSince; null once won or lost, or when not known. */
export function stageSinceOf(deal: Pick<Deal, 'status' | 'stageSince'>): IsoDate | null {
  return deal.status === 'open' ? deal.stageSince : null;
}

/**
 * A deal as an agent or the REST API reads it: the stage and the day as every screen shows them (an open deal with no stage
 * at the first one; none once won or lost, though the file keeps them). Every other field as it is.
 */
export function withShownStage(deal: Deal): Deal {
  return { ...deal, stage: openStage(deal), stageSince: stageSinceOf(deal) };
}

/** The row's six choices, in order. */
export const STAGE_CHOICES = [...DEAL_STAGES, 'won', 'lost'] as const;
export type StageChoice = (typeof STAGE_CHOICES)[number];

/** What the Stage control shows: the open stage while open, else the status. */
export function stageChoiceOf(deal: Pick<Deal, 'status' | 'stage'>): StageChoice {
  return openStage(deal) ?? (deal.status === 'lost' ? 'lost' : 'won');
}

/** What a pick sends: a stage opens the deal at it; won and lost send the status alone. */
export function stageChoicePatch(choice: StageChoice): { status: DealStatus; stage?: DealStage } {
  return choice === 'won' || choice === 'lost' ? { status: choice } : { status: 'open', stage: choice };
}

/** The four columns of the board in DEAL_STAGES order: the open deals only (none sits in the first), each in sortDeals order. */
export function openByStage(deals: readonly Deal[]): Array<{ stage: DealStage; deals: Deal[] }> {
  const open = sortDeals(deals.filter((d) => d.status === 'open'));
  return DEAL_STAGES.map((stage) => ({ stage, deals: open.filter((d) => openStage(d) === stage) }));
}
