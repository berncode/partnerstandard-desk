// The paper partnership watch (plan 16): signed partners with nothing happening for 90 days. This file gathers the
// rule's inputs (the MAPs, the Deals file, the signing events) for This week and for the Partners filter. It only reads.
import {
  joinPlan, newMapPlan, quietPartners, type DealBook, type IsoDateTime, type PartnerBook, type QuietLine, type WeekMap,
} from '@partner-desk/core';
import { z } from 'zod';
import { can } from './access';
import type { Actor } from './actor';
import type { Deps } from './deps';
import { lastProgress, ownerToday, recordIn, startedOn } from './map-shared';
import { ownCompanyOnly } from './own-company';
import { FORBIDDEN, fromStore, invalid, isOwner, NOT_FOUND_FILE, ok, type CommandResult } from './result';
import { logQuietly } from './shared';

const input = z.object({ companyId: z.string().regex(/^co_[0-9a-z]{10}$/) }).strict();

/**
 * Each running partnership's MAP, one after the other through the read cache. A MAP whose partner type is gone from
 * Partners, one not signed or one that has ended is left out; one that can't be read stays, `unreadable`, with the
 * record's facts alone (enough to tell it is a running partnership).
 */
export async function gatherWeekMaps(deps: Deps, actor: Actor, company: string, book: PartnerBook): Promise<WeekMap[]> {
  const maps: WeekMap[] = [];
  for (const listed of (await deps.directory.maps(company)).filter((m) => isOwner(actor, m))) {
    const found = recordIn(book, listed);
    // Nothing in a MAP of a partner type that is gone, one not signed or one that has ended is This week's business.
    if (!found || found.record.signedDate === null || found.record.stage === 'exit') continue;
    const base = {
      mapId: listed.mapId, partnerId: listed.partnerId, displayName: listed.displayName, lastProgressAt: lastProgress(listed),
    };
    const entry = await deps.directory.map(listed.mapId);
    const read = entry ? await deps.maps.read({ fileId: entry.fileId }) : null;
    if (!entry || !read || !read.ok) {
      if (read && !read.ok) logQuietly(deps, 'week_read_failed', { mapId: listed.mapId, error: read.error });
      // The record's facts alone: enough to tell it is a running partnership.
      const plan = joinPlan(newMapPlan({ partnerId: listed.partnerId, partnerType: listed.partnerType, contacts: [] }), found.record, startedOn(listed));
      maps.push({ ...base, plan, digestHealth: null, unreadable: true });
      continue;
    }
    const notify = await deps.directory.mapNotifyState(listed.mapId);
    maps.push({
      ...base, plan: joinPlan(read.snapshot.value, found.record, startedOn(entry)), digestHealth: notify?.digestHealth ?? null, unreadable: false,
    });
  }
  return maps;
}

/** The company's Deals file as one read of it: null with no file (or one that isn't the actor's), `unread` when it can't be read. */
export interface DealsRead {
  deals: DealBook | null;
  dealsUnread: boolean;
}

/**
 * One read of the company's Deals file (the read cache in the app), for the registrations and the quiet rule. No Deals
 * file, or one that isn't the actor's: none, not unread. A failed read or a throw: unread, logged with the company id as
 * `week_registrations_failed` (as This week always did) [builder's call: one log name for both uses; costs if wrong, a
 * log reader looking for a quiet failure under another name].
 */
export async function readDealsOnce(deps: Deps, actor: Actor, company: string): Promise<DealsRead> {
  try {
    const entry = await deps.directory.dealBook(company);
    if (!entry || !isOwner(actor, entry)) return { deals: null, dealsUnread: false };
    // A file that is the actor's but that access refuses is a file not read, so the rule claims nothing; it must not read as "no
    // deals" and list every partner. No role has `week.read` without `registrations.read` today, so this changes nothing yet.
    if (!can(actor, 'registrations.read', entry)) return { deals: null, dealsUnread: true };
    const read = await deps.dealBooks.read({ fileId: entry.fileId });
    if (!read.ok) {
      logQuietly(deps, 'week_registrations_failed', { companyId: company, error: read.error });
      return { deals: null, dealsUnread: true };
    }
    return { deals: read.snapshot.value, dealsUnread: false };
  } catch {
    logQuietly(deps, 'week_registrations_failed', { companyId: company });
    return { deals: null, dealsUnread: true };
  }
}

/** The day each partner row was signed in Desk: its newest `markSigned` event (the rule's "signed in Desk"). */
export const signedInDesk = (deps: Deps, partnersFileId: string): Promise<Record<string, IsoDateTime>> =>
  deps.events.latestByEntity(partnersFileId, 'markSigned');

/**
 * The signed partners with nothing happening for 90 days, as This week lists them: one Partners read, each running
 * partnership's MAP, one read of the Deals file and the signing events. A company with no Partners file has none.
 * Records no event.
 */
export const readQuietPartners = ownCompanyOnly(async function readQuietPartners(
  deps: Deps, actor: Actor, raw: unknown,
): Promise<CommandResult<QuietLine[]>> {
  const parsed = input.safeParse(raw);
  if (!parsed.success) return invalid();
  if (!can(actor, 'week.read', { ownerUserId: actor.userId })) return FORBIDDEN;
  const company = parsed.data.companyId;
  const bookEntry = await deps.directory.partnerBook(company);
  if (!bookEntry) return ok([]);
  if (!isOwner(actor, bookEntry)) return NOT_FOUND_FILE;
  const bookRead = await deps.partnerBooks.read({ fileId: bookEntry.fileId });
  if (!bookRead.ok) return fromStore(bookRead);
  const book = bookRead.snapshot.value;
  const today = await ownerToday(deps, actor.userId);
  const signed = await signedInDesk(deps, bookEntry.fileId);
  const maps = await gatherWeekMaps(deps, actor, company, book);
  const { deals, dealsUnread } = await readDealsOnce(deps, actor, company);
  return ok(quietPartners({ book, maps, deals, dealsUnread, signedInDesk: signed, today }));
});
