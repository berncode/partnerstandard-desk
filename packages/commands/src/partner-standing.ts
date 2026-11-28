// Who a person at a partner is, right now, for every command they run (partner access, decision 18; part 2's rule): their
// People row, the hash of its address against their link's, their link on and of them, and the tick the command needs
// on the link row itself. Not exported from the package: only the commands of the person use it, each on every call.
import type { Partner, PartnerBook, Person } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { PartnerType } from '@partner-desk/method';
import { ACCESS_NEEDED, can, meets, type AccessNeed, type CommandName } from './access';
import type { Actor, PartnerPersonActor } from './actor';
import type { Deps } from './deps';
import type { MapLink, PartnerLink } from './directory';
import { holderOf } from './link-holder';
import { partnerLinkState } from './partner-access';
import { FORBIDDEN, fromStore, type Failure } from './result';

/** The person the actor is, as the company's files and our link table have them right now. */
export interface Standing {
  /** The company's Partners file. */
  entry: { fileId: string; ownerUserId: string };
  book: PartnerBook;
  person: Person;
  /** The person's company, as Partners names it. */
  partnerName: string;
  /** The person's company's partner types, Partners order. */
  types: Partner[];
  /** The link row as it is now. */
  link: PartnerLink;
  /** The actor as a write must stamp it: the person's name comes from People, never from the session. */
  named: PartnerPersonActor;
}

/**
 * The codes a screen reads as something other than "this can't be shown now": `forbidden` ends the session, `not_found`
 * says a thing is no longer shared. A file that can't be used never answers them [builder's call]. Costs if wrong: a
 * storage refusal reads as a lost session or a stopped link.
 */
const MEANINGFUL: ReadonlySet<Failure['error']> = new Set(['forbidden', 'not_found', 'invalid', 'conflict']);

/** What every view command answers for a file it cannot use: the store's code kept (unless it means more), message COPY.PARTNER_VIEW_UNAVAILABLE. */
export const viewUnavailable = (error: Failure['error'] = 'unavailable'): Failure => ({
  ok: false, error: MEANINGFUL.has(error) ? 'unavailable' : error, message: COPY.PARTNER_VIEW_UNAVAILABLE,
});

/**
 * Checks the actor against our link table and the company's files, on every call. The link row comes first, since it is
 * our own table: it is still on, of this person, owner and company, ticks what `command` needs (`ACCESS_NEEDED`; null:
 * any; a list: one of them), and has been used within 90 days (`partnerLinkState`, as the session checks), so a link
 * that is off or idle is refused without a file read, also when the file can't be read. Then the Partners file is the
 * actor's owner's, the person is still in People, still of the account the actor was made for, and their address still
 * hashes as the link's (`holderOf`).
 * A person gone, moved or changed is `forbidden`: the screen ends the session. `can` runs last, with the account the file
 * says (never the actor's own claim) and the ticks both the session and the link's row hold. A Partners file the store
 * refuses answers as the store says, except that its `forbidden` reads as unavailable: `forbidden` always means the
 * person's access is gone.
 */
export async function standing(deps: Deps, actor: Actor, command: CommandName): Promise<{ ok: true; standing: Standing } | Failure> {
  if (actor.kind !== 'partnerPerson') return FORBIDDEN;
  const needed = ACCESS_NEEDED[command];
  if (needed === undefined) return FORBIDDEN;
  const link = await liveLink(deps, actor, needed);
  if (!link) return FORBIDDEN;
  const entry = await deps.directory.partnerBook(actor.companyId);
  if (!entry || entry.ownerUserId !== actor.userId) return FORBIDDEN;
  const read = await deps.partnerBooks.read({ fileId: entry.fileId });
  if (!read.ok) return read.error === 'forbidden' ? viewUnavailable() : fromStore(read);
  const book = read.snapshot.value;
  // The link's holder (`holderOf`, the rule the company's "who can see it" uses too); `liveLink` made sure the link is
  // of the actor's person and account.
  const held = holderOf(book, link);
  if (!held) return FORBIDDEN;
  const { person, account } = held;
  const named: PartnerPersonActor = { ...actor, name: person.name };
  if (!can(named, command, { ownerUserId: entry.ownerUserId, accountId: person.accountId })) return FORBIDDEN;
  const types = book.partners.filter((p) => p.accountId === person.accountId);
  return { ok: true, standing: { entry, book, person, partnerName: account.company, types, link, named } };
}

/**
 * `standing` for the view's reads: a Partners file the store refuses is unavailable in the view's own words, since the
 * store's message speaks to the company, not to the person.
 */
export async function viewStanding(deps: Deps, actor: Actor, command: CommandName): Promise<{ ok: true; standing: Standing } | Failure> {
  const who = await standing(deps, actor, command);
  return who.ok || who.error === 'forbidden' ? who : viewUnavailable(who.error);
}

/**
 * The actor's link row now, when it is on, used within 90 days (`partnerLinkState` active, as the session checks), of
 * the actor's person, owner, company and account, and holds `needed` (`meets`: the tick, one of a list, or for null any
 * tick or none); else null. So every command enforces the idle rule itself, not only the session. [builder's call] The
 * owner, company and account are checked on the row too, though the session was made from it: costs if wrong, nothing a
 * person ever reaches.
 */
export async function liveLink(deps: Deps, actor: PartnerPersonActor, needed: AccessNeed): Promise<PartnerLink | null> {
  const link = await deps.partnerLinks.get(actor.linkId);
  const live = link && partnerLinkState(link, deps.clock()) === 'active' && link.personId === actor.personId && link.ownerUserId === actor.userId
    && link.companyId === actor.companyId && link.accountId === actor.accountId && meets(link.access, needed);
  return live ? link : null;
}

/**
 * The plan links through which a person holds a MAP (decision 3), newest first: of this MAP and owner, on the partner
 * side, not revoked, for the personal link's address hash. An idle one (90 days unused) still counts: a person who uses
 * the view never opens the plan link itself. The one rule for the menu (any of them) and the plan's page (the newest
 * whose person is still in the MAP's People), so the menu never offers a plan the page would refuse by its links.
 */
export function planLinksOf(links: readonly MapLink[], of: { mapId: string; ownerUserId: string; emailHash: string }): MapLink[] {
  return links
    .filter((l) => l.mapId === of.mapId && l.ownerUserId === of.ownerUserId && l.revokedAt === null && l.side === 'partner' && l.emailHash === of.emailHash)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * The partner type of the person's company a file's directory row belongs to: the row is of the company's owner and of
 * the person's company, and its partner type is one of theirs, by id and type. Null otherwise: the file isn't theirs.
 */
export function ownType(
  s: Standing, row: { ownerUserId: string; companyId: string; partnerId: string; partnerType: PartnerType } | null,
): Partner | null {
  if (!row || row.ownerUserId !== s.entry.ownerUserId || row.companyId !== s.named.companyId) return null;
  return s.types.find((p) => p.id === row.partnerId && p.partnerType === row.partnerType) ?? null;
}
