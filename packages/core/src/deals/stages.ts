// A deal's stage as every screen and tool shows it. The status (open, won, lost) stays the source of every count,
// filter and registration rule; the stage sits beside it and says where an open deal stands.
import type { IsoDate } from '../partners/types';
import type { Deal, DealStage } from './types';

/** An open deal's stage as every screen and tool shows it: its own, or 'registered' for none. Null once won or lost. */
export function openStage(deal: Pick<Deal, 'status' | 'stage'>): DealStage | null {
  if (deal.status !== 'open') return null;
  return deal.stage ?? 'registered';
}

/** The open deal's stageSince; null once won or lost, or when not known. */
export function stageSinceOf(deal: Pick<Deal, 'status' | 'stageSince'>): IsoDate | null {
  return deal.status === 'open' ? deal.stageSince : null;
}
