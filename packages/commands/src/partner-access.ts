// A person's access at a partner company, on the company's side: read it, set the ticks, make the personal link (Send link
// and Copy link) and Turn off. A link is a row of PartnerStandard Desk's table: ids, the address as a hash and the ticks,
// never a name or an address. The token is returned once to the screen that asks; only its hash is kept.
import {
  OFFERED_ACCESS, PARTNER_ACCESS, randomSuffix, type IsoDateTime, type PartnerAccess, type PartnerAccount, type PartnerBook, type Person,
} from '@partner-desk/core';
import { COPY, SHEET_COPY } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import { can, type CommandName } from './access';
import type { Actor } from './actor';
import type { Deps } from './deps';
import { DuplicateEntry, type PartnerLink } from './directory';
import { ensureDealBook } from './deals';
import { idleFor } from './link-times';
import { emailHash, normalizeEmail } from './map-links';
import { ownCompanyOnly } from './own-company';
import { FORBIDDEN, fromStore, invalid, isOwner, NOT_FOUND_FILE, ok, record, type CommandResult, type Failure } from './result';
import { hashToken, newToken } from './share-tokens';
import { logQuietly, refused } from './shared';

/** A link stops working after this many days unused, counted from the later of its last use and its last issue. */
export const PARTNER_LINK_IDLE_DAYS = 90;
/** A browser session at a partner lasts this long, and renews with use (the sign-in side, Task 8). */
export const PARTNER_SESSION_DAYS = 30;

/** Link ids appear in logs and events, so they are ids, not secrets: the secret is the token. */
export const newPartnerLinkId = (): string => `pl_${randomSuffix(16)}`;

export type PartnerLinkState = 'active' | 'expired' | 'off';

/**
 * Off when turned off, before anything else: a turned-off link never works again, whatever its times say. Else expired
 * when unused for more than 90 days since the later of its last use and its last issue, or active.
 */
export function partnerLinkState(link: PartnerLink, now: IsoDateTime): PartnerLinkState {
  if (link.turnedOffAt !== null) return 'off';
  const since = link.lastUsedAt !== null && Date.parse(link.lastUsedAt) > Date.parse(link.issuedAt) ? link.lastUsedAt : link.issuedAt;
  return idleFor(since, now, PARTNER_LINK_IDLE_DAYS) ? 'expired' : 'active';
}

/**
 * The link's person as Partners has them now: in People, of the link's account (which Partners still lists), with an
 * address that hashes as the link's. Else null: the link is not theirs any more, whatever our table says. The one rule
 * for `standing` (every command of the person) and for the company's `opens`.
 */
export function holderOf(book: PartnerBook, link: Pick<PartnerLink, 'personId' | 'accountId' | 'emailHash'>): { person: Person; account: PartnerAccount } | null {
  const person = book.people.find((p) => p.id === link.personId);
  const account = person && person.accountId === link.accountId ? book.accounts.find((a) => a.id === person.accountId) : undefined;
  return person && account && emailHash(person.email ?? '') === link.emailHash ? { person, account } : null;
}

/** What the panel shows of a person's link: ids, the ticks, and whether it works. */
export interface PersonLinkView {
  personId: string;
  linkId: string;
  access: PartnerAccess[];
  state: 'active' | 'expired';
  /**
   * Whether the link opens the person's page now, as every command of the person checks it (`standing`): active, and its
   * person in People, of its account, with the address it went to. The Deals section names only these (decision 15).
   */
  opens: boolean;
  issuedAt: IsoDateTime;
  lastUsedAt: IsoDateTime | null;
}

/** `holds`: the link's person is still its holder (`holderOf`), so an active link opens their page. */
const viewOf = (link: PartnerLink, now: IsoDateTime, holds: boolean): PersonLinkView | null => {
  const state = partnerLinkState(link, now);
  if (state === 'off') return null;
  return {
    personId: link.personId, linkId: link.id, access: [...link.access], state, opens: state === 'active' && holds, issuedAt: link.issuedAt,
    lastUsedAt: link.lastUsedAt,
  };
};

const companyId = z.string().regex(/^co_[0-9a-z]{10}$/);
const id = z.string().min(1).max(64);
/** Every kind the product offers, and nothing else, is taken. */
const OFFERED = z.enum(OFFERED_ACCESS as unknown as [PartnerAccess, ...PartnerAccess[]]);
const access = z.array(OFFERED).max(PARTNER_ACCESS.length);
const readInput = z.object({ companyId, accountId: id }).strict();
const ticksInput = z.object({ companyId, accountId: id, personId: id, access }).strict();
const issueInput = z.object({ companyId, accountId: id, personId: id, access, seenLinkId: id.optional() }).strict();
const turnOffInput = z.object({ companyId, accountId: id, personId: id }).strict();

const NO_LINK: Failure = { ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK };

/** In `PARTNER_ACCESS` order, each once: how the table keeps them. */
const inOrder = (kinds: readonly PartnerAccess[]): PartnerAccess[] => PARTNER_ACCESS.filter((kind) => kinds.includes(kind));

/** The company's Partners file's entry, when the actor may run `command` on it: someone else's file isn't there for them. */
async function partnersFor(deps: Deps, actor: Actor, company: string, command: CommandName): Promise<{ ok: true; entry: { fileId: string; ownerUserId: string } } | Failure> {
  const entry = await deps.directory.partnerBook(company);
  if (!entry || !isOwner(actor, entry)) return NOT_FOUND_FILE;
  return can(actor, command, entry) ? { ok: true, entry } : FORBIDDEN;
}

async function bookOf(deps: Deps, fileId: string): Promise<{ ok: true; book: PartnerBook } | Failure> {
  const read = await deps.partnerBooks.read({ fileId });
  return read.ok ? { ok: true, book: read.snapshot.value } : fromStore(read);
}

/** The person to give a link to: in this account, and with an address to send it to. */
function personFor(book: PartnerBook, accountId: string, personId: string): { ok: true; person: Person & { email: string } } | Failure {
  const person = book.people.find((p) => p.id === personId && p.accountId === accountId);
  if (!person || !book.accounts.some((a) => a.id === accountId)) return refused('personId', COPY.MAP_PERSON_GONE);
  if (!person.email?.trim()) return refused('personId', COPY.ACCESS_NO_EMAIL);
  return { ok: true, person: { ...person, email: person.email } };
}

/**
 * The person's live link, and only a link that is live: a row turned off is never written to, whatever a store answers.
 * `mine` is false for a link made for another address or account than the person has today: it is not theirs to change.
 * The sweep after a Partners write turns it off, and giving access again makes a new row.
 */
async function liveLinkOf(
  deps: Deps, ownerUserId: string, person: { id: string; accountId: string; email: string },
): Promise<{ link: PartnerLink; mine: boolean } | null> {
  const link = await deps.partnerLinks.liveFor(ownerUserId, person.id);
  if (!link || link.turnedOffAt !== null) return null;
  return { link, mine: link.accountId === person.accountId && link.emailHash === emailHash(person.email) };
}

// ---------------------------------------------------------------------------------------------------------------------
// The company's commands

/**
 * The links of one partner company's people, as the panel shows them, each with whether it opens the person's page now
 * (`opens`). Reads our table, and the Partners file only when there is a link (the page has just read it, so the read
 * cache answers); records nothing. [builder's call] A Partners file that can't be read, or a store that throws, leaves
 * the panel as it was and says no link opens: the Deals section then names nobody rather than someone who may not see
 * it. Costs if wrong: the line is missing while Google fails.
 */
export const readPartnerAccess = ownCompanyOnly(async function readPartnerAccess(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ links: PersonLinkView[] }>> {
  const parsed = readInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, accountId } = parsed.data;
  const target = await partnersFor(deps, actor, company, 'partnerAccess.read');
  if (!target.ok) return target;
  const now = deps.clock();
  const links = await deps.partnerLinks.liveForAccount(target.entry.ownerUserId, accountId);
  if (links.length === 0) return ok({ links: [] });
  let book: PartnerBook | null = null;
  try {
    const read = await bookOf(deps, target.entry.fileId);
    if (read.ok) book = read.book;
  } catch {
    book = null;
  }
  return ok({ links: links.flatMap((link) => viewOf(link, now, book !== null && holderOf(book, link) !== null) ?? []) });
});

/** Sets a live link's ticks, none included: unticking is not Turn off, the person stays signed in (decision 5). */
export const setPartnerAccess = ownCompanyOnly(async function setPartnerAccess(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ link: PersonLinkView }>> {
  const parsed = ticksInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, accountId, personId } = parsed.data;
  const target = await partnersFor(deps, actor, company, 'partnerAccess.set');
  if (!target.ok) return target;
  const read = await bookOf(deps, target.entry.fileId);
  if (!read.ok) return read;
  const found = personFor(read.book, accountId, personId);
  if (!found.ok) return found;
  const live = await liveLinkOf(deps, target.entry.ownerUserId, found.person);
  const link = live?.mine ? live.link : null;
  if (!link) return NO_LINK;
  const ticks = inOrder(parsed.data.access);
  if (ticks.includes('registerDeals')) {
    const deals = await ensureDealBook(deps, actor, company);
    if (!deals.ok) return deals;
  }
  // A Turn off that landed since the read leaves the row as it was: the adapter says so, and nothing is recorded.
  if (!(await deps.partnerLinks.setAccess(link.id, ticks))) return NO_LINK;
  await record(deps, actor, 'partnerAccess.set', target.entry.fileId, [link.id, personId]);
  // `mine`: the link is of the person's account and address, as `holderOf` checks.
  const view = viewOf({ ...link, access: ticks }, deps.clock(), true);
  return view ? ok({ link: view }) : NO_LINK;
});

/**
 * Send link and Copy link: the person's one link gets a new token, which replaces the one before (the row stays, so the
 * browsers signed in stay signed in). The first time makes the row, and the company's Deals file when it has none and the ticks hold Register deals. The
 * token goes back once, to the screen that asked, with the address and name to send it to; only its hash is kept.
 */
export const issuePartnerLink = ownCompanyOnly(async function issuePartnerLink(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ token: string; email: string; personName: string; link: PersonLinkView }>> {
  const parsed = issueInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, accountId, personId, seenLinkId } = parsed.data;
  const sent = inOrder(parsed.data.access);
  const target = await partnersFor(deps, actor, company, 'partnerAccess.link');
  if (!target.ok) return target;
  if (sent.length === 0) return refused('access', COPY.ACCESS_TICK_ONE);
  const read = await bookOf(deps, target.entry.fileId);
  if (!read.ok) return read;
  const found = personFor(read.book, accountId, personId);
  if (!found.ok) return found;
  const { person } = found;
  const owner = target.entry.ownerUserId;
  const existing = await liveLinkOf(deps, owner, person);
  // [builder's call] A live link the caller did not name keeps its stored ticks: a panel opened before the link existed
  // (a second tab) shows the role's start ticks and must not widen the row without anyone ticking a box. The answer
  // carries the stored ticks, so the panel then shows the truth. Costs if wrong: a Send from such a stale panel does
  // not store the ticks it showed, and the person ticks again.
  const keeps = existing?.mine === true && existing.link.id !== seenLinkId;
  let ticks = keeps ? inOrder(existing!.link.access) : sent;
  // [builder's call] (decision 2) The Deals file is made only for a person who gets Register deals, as setPartnerAccess does:
  // a sponsor with a link never registers. It follows the ticks that end up stored. Where a row exists already, the file
  // comes before the ticks are written. A new row is made first and the file after, once a create race is known, and the
  // row is turned off again when the file cannot be made: no token has gone out by then. Costs if wrong: one condition.
  const dealsFor = async (stored: readonly PartnerAccess[]): Promise<Failure | null> => {
    if (!stored.includes('registerDeals')) return null;
    const deals = await ensureDealBook(deps, actor, company);
    return deals.ok ? null : deals;
  };

  const now = deps.clock();
  const token = newToken();
  const tokenHash = hashToken(token);
  const hash = emailHash(person.email);
  // Each write names its row and skips a turned-off one; false means Turn off won the race, so no token goes out.
  const reissue = async (row: PartnerLink, stored: boolean): Promise<boolean> =>
    (stored || (await deps.partnerLinks.setAccess(row.id, ticks))) && (await deps.partnerLinks.reissue(row.id, tokenHash, now));

  let linkId: string;
  let lastUsedAt: IsoDateTime | null = null;
  if (existing?.mine) {
    const noFile = await dealsFor(ticks);
    if (noFile) return noFile;
    if (!(await reissue(existing.link, keeps))) return NO_LINK;
    linkId = existing.link.id;
    lastUsedAt = existing.link.lastUsedAt;
  } else {
    // A live link made for another address or account is not this person's: it ends, and a new row with the ticks sent
    // takes its place.
    if (existing) await deps.partnerLinks.turnOffLink(existing.link.id, now);
    linkId = newPartnerLinkId();
    let made = true;
    try {
      await deps.partnerLinks.create({
        id: linkId, ownerUserId: owner, companyId: company, accountId, personId, emailHash: hash, access: ticks, createdAt: now, issuedAt: now, tokenHash,
      });
    } catch (error) {
      if (!(error instanceof DuplicateEntry)) throw error;
      // A second Send at the same moment won: reissue its row, and ours is not made. The winner is a row the caller never
      // saw: it keeps its ticks.
      const winner = await liveLinkOf(deps, owner, person);
      if (!winner?.mine) throw error;
      made = false;
      ticks = inOrder(winner.link.access);
      const noFile = await dealsFor(ticks);
      if (noFile) return noFile;
      if (!(await reissue(winner.link, true))) return NO_LINK;
      linkId = winner.link.id;
      lastUsedAt = winner.link.lastUsedAt;
    }
    if (made) {
      const noFile = await dealsFor(ticks);
      if (noFile) {
        await deps.partnerLinks.turnOffLink(linkId, now);
        return noFile;
      }
    }
  }
  // Recorded only now that the write is known to have landed.
  await record(deps, actor, 'partnerAccess.link', target.entry.fileId, [linkId, personId]);
  // Made or reissued for the person's account and address now (`personFor`, `mine`): it opens their page.
  const link: PersonLinkView = { personId, linkId, access: ticks, state: 'active', opens: true, issuedAt: now, lastUsedAt };
  return ok({ token, email: normalizeEmail(person.email), personName: person.name, link });
});

/**
 * Turn off: the person's link ends first (their sessions end on their next request), then their partner-side plan
 * links on the MAPs of this partner company's types, those that went to the address of their link or to their address
 * today. Our-side plan links are never touched. Works for a person who is gone from People, and for one with no link.
 */
export const turnOffPartnerAccess = ownCompanyOnly(async function turnOffPartnerAccess(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ turnedOff: boolean; planLinks: number }>> {
  const parsed = turnOffInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, accountId, personId } = parsed.data;
  const target = await partnersFor(deps, actor, company, 'partnerAccess.turnOff');
  if (!target.ok) return target;
  const owner = target.entry.ownerUserId;
  const now = deps.clock();
  const link = await deps.partnerLinks.liveFor(owner, personId);
  if (link && link.accountId !== accountId) return NO_LINK;
  // The personal link goes first, by its id: a failed read of the Partners file must not block ending it.
  const turnedOff = link && link.turnedOffAt === null ? await deps.partnerLinks.turnOffLink(link.id, now) : false;
  const ended = link && turnedOff ? [link.id] : [];
  const read = await bookOf(deps, target.entry.fileId);
  if (!read.ok) {
    if (turnedOff) await record(deps, actor, 'partnerAccess.turnOff', target.entry.fileId, [personId, ...ended]);
    return read;
  }
  const current = read.book.people.find((p) => p.id === personId && p.accountId === accountId)?.email;
  const hashes = new Set<string>();
  if (link) hashes.add(link.emailHash);
  if (current?.trim()) hashes.add(emailHash(current));

  const touched: string[] = [];
  let planLinks = 0;
  for (const partner of read.book.partners.filter((p) => p.accountId === accountId)) {
    const map = await deps.directory.mapFor(company, partner.id);
    if (!map || map.ownerUserId !== owner) continue;
    let here = 0;
    for (const hash of hashes) here += await deps.mapLinks.revokeByEmail([map.mapId], hash, now);
    if (here > 0) touched.push(map.mapId);
    planLinks += here;
  }
  // [builder's call] Nothing changed, nothing recorded: a second Turn off leaves no event. Costs if wrong: one condition.
  if (turnedOff || planLinks > 0) await record(deps, actor, 'partnerAccess.turnOff', target.entry.fileId, [personId, ...ended, ...touched]);
  return ok({ turnedOff, planLinks });
});

/**
 * After a write of the Partners file: turns off every live link of this owner whose person is gone, is now in another
 * account, or whose address no longer hashes the same (the address with its case changed still does). Says how many it
 * ended. Plan links are not touched: they belong to the MAP's own People.
 *
 * `issues` are the rows the write's snapshot could not read. While a People row is among them, a person missing from
 * `book.people` may be that row, so "gone" is not acted on in this sweep: a row that cannot be read is left alone. A
 * person who is there with another account or address still loses the link. Meanwhile the person's own commands refuse
 * them (their row is not found), so nothing is shown or written for them until the row reads again.
 */
export async function endStaleAccess(
  deps: Pick<Deps, 'partnerLinks' | 'clock' | 'log'>, ownerUserId: string, book: PartnerBook, issues: Snapshot<PartnerBook>['issues'],
): Promise<number> {
  const now = deps.clock();
  const peopleUnreadable = issues.some((issue) => issue.tab === SHEET_COPY.TABS.people);
  let ended = 0;
  for (const link of await deps.partnerLinks.liveForOwner(ownerUserId)) {
    const person = book.people.find((p) => p.id === link.personId);
    if (!person && peopleUnreadable) continue;
    const current = person && person.accountId === link.accountId && person.email?.trim() ? emailHash(person.email) : null;
    if (current === link.emailHash) continue;
    // The row it listed, by its id: a link made since is not touched.
    if (await deps.partnerLinks.turnOffLink(link.id, now)) {
      ended += 1;
      logQuietly(deps, 'partner_access_ended', { linkId: link.id });
    }
  }
  return ended;
}
