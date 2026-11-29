// The paper partnership watch: signed partners with nothing happening for 90 days. Pure: the command gathers the inputs.
import type { PartnerType, Stage } from '@partner-desk/method';
import type { DealBook } from '../deals/types';
import { daysBetween } from '../maps/dates';
import { progressOn } from '../maps/derived';
import type { JoinedPlan } from '../maps/types';
import type { IsoDate, IsoDateTime, PartnerBook } from '../partners/types';

/** A signed partner is quiet when nothing happened for this many days or more (decision 3 of the design, approved by the owner on 2026-11-29). */
export const QUIET_DAYS = 90;

/**
 * What the rule needs of a MAP. Declared here, not as a pick of `WeekMap`, so this file imports nothing of this-week.ts;
 * a `WeekMap` satisfies it.
 */
export interface QuietMap {
  mapId: string;
  partnerId: string;
  plan: JoinedPlan;
  /** What MAP health counts progress from (`lastProgress`). */
  lastProgressAt: IsoDateTime;
  /** The MAP file couldn't be read: nothing is claimed from it. */
  unreadable: boolean;
}

export interface QuietInput {
  book: PartnerBook;
  maps: QuietMap[];
  /** Null: no Deals file yet, so no deals. */
  deals: DealBook | null;
  /** The Deals file exists but couldn't be read: nothing is claimed, the list is empty. */
  dealsUnread: boolean;
  /** The newest `markSigned` event of each partner row, by partner id. Missing: the signing date alone counts. */
  signedInDesk: Record<string, IsoDateTime>;
  today: IsoDate;
}

export interface QuietLine {
  partnerId: string;
  accountId: string;
  /** The company. */
  name: string;
  partnerType: PartnerType;
  mapId: string | null;
  signedDate: IsoDate;
  /** Null with no MAP. */
  mapChangedOn: IsoDate | null;
  lastDealOn: IsoDate | null;
  lastReviewOn: IsoDate | null;
  /** The partner row's stage, so Undo of "Start the exit" can send it back. */
  stage: Stage;
  /** The MAP's next review date, so Undo of "Schedule a business review" can put it back. Null with no MAP or no date. */
  nextReviewDate: IsoDate | null;
}

const latest = (dates: Array<IsoDate | null>): IsoDate | null =>
  dates.reduce<IsoDate | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null);

export function quietPartners(input: QuietInput): QuietLine[] {
  const { book, maps, deals, dealsUnread, signedInDesk, today } = input;
  if (dealsUnread) return [];
  const old = (date: IsoDate | null) => date === null || daysBetween(date, today) >= QUIET_DAYS;
  const found: Array<{ line: QuietLine; lastSeen: IsoDate }> = [];
  for (const p of book.partners) {
    if (p.signedDate === null || p.exitedDate !== null || p.stage === 'exit') continue;
    const inDesk = signedInDesk[p.id]?.slice(0, 10) ?? null;
    const map = maps.find((m) => m.partnerId === p.id) ?? null;
    if (map?.unreadable) continue;
    const mapChangedOn = map === null ? null : progressOn(map.plan, map.lastProgressAt);
    // [builder's call] A deal with no `updatedAt` counts as no date. Costs if wrong: a partner whose only deals carry no stamp shows as quiet.
    const lastDealOn = latest([
      ...(deals?.deals ?? []).filter((d) => d.partnerId === p.id).map((d) => d.updatedAt?.slice(0, 10) ?? null),
      ...(deals?.registrations ?? []).filter((r) => r.partnerId === p.id).map((r) => r.registeredOn),
    ]);
    const lastReviewOn = latest(
      (map?.plan.reviews ?? []).filter((r) => r.state === 'held' && r.heldOn !== null).map((r) => r.heldOn),
    );
    const seen = [p.signedDate, inDesk, mapChangedOn, lastDealOn, lastReviewOn];
    if (!seen.every(old)) continue;
    const account = book.accounts.find((a) => a.id === p.accountId);
    found.push({
      line: {
        partnerId: p.id, accountId: p.accountId, name: account?.company ?? '', partnerType: p.partnerType,
        mapId: map?.mapId ?? null, signedDate: p.signedDate, mapChangedOn, lastDealOn, lastReviewOn,
        stage: p.stage, nextReviewDate: map?.plan.info.nextReviewDate ?? null,
      },
      lastSeen: latest(seen) ?? p.signedDate,
    });
  }
  return found
    .sort((a, b) => (a.lastSeen < b.lastSeen ? -1 : a.lastSeen > b.lastSeen ? 1 : 0) || a.line.name.localeCompare(b.line.name))
    .map((f) => f.line);
}
