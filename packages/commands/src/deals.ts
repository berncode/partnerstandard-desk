// The deals a company works on with its partners: one Deals file per company, made on its first deal (the deals list's
// spec, issue 7). Reading never makes it; adding, importing and removing are a person's, changing a deal an agent's too,
// and so is setting a partner type's deal-flow agreement.
import {
  applyDealChange, applyDealChanges, DEAL_LEADS, DEFAULT_REGISTRATION_RULES, MAX_DEAL_ROWS, type CrmRow, type Currency, type DealBook,
  type DealBookChange, type DealChange, type DealFlowChange, type DealFlowLeads, type PartnerBook, type RegistrationRules,
} from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import type { CreatedFile, Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import { can, type CommandName } from './access';
import { actorLabel, ownerOf, type Actor } from './actor';
import type { CrmConnection } from './crm-connections';
import { connectedOf, CRM_COMMAND_BUDGET_MS, crmFailed, deadlineIn } from './crm-shared';
import type { Deps } from './deps';
import { DuplicateEntry } from './directory';
import { ownCompanyOnly } from './own-company';
import { createFailed, FORBIDDEN, fromStore, invalid, isOwner, NOT_FOUND_FILE, ok, record, type CommandResult, type Failure } from './result';
import { factsCurrency, factsRules, refused } from './shared';

const companyId = z.string().regex(/^co_[0-9a-z]{10}$/);
const id = z.string().min(1).max(64);
/** A deal's fields as a person or an agent sends them; core checks each one when the change is applied. */
const fields = z.record(z.string(), z.unknown());
const readInput = z.object({ companyId, withCurrency: z.literal(true).optional(), withRules: z.literal(true).optional() }).strict();
const addInput = z.object({ companyId, values: fields }).strict();
const changeInput = z.object({ companyId, id, patch: fields, expectedUpdatedAt: z.string().max(64).nullable().optional() }).strict();
/** `inCrm`: the answer to Remove's question for a deal from the connected CRM (`removeDeal`). */
const removeInput = z.object({ companyId, id, inCrm: z.enum(['delete', 'keep']).optional() }).strict();
const recreateInput = z.object({ companyId }).strict();
/** All four stages, each one of the three leads or none (null), and the agreement's time as read (null: none yet). */
const lead = z.enum(DEAL_LEADS).nullable();
const leadsInput = z.object({ registered: lead, first_call: lead, demo: lead, negotiation: lead }).strict() satisfies z.ZodType<DealFlowLeads>;
const setFlowInput = z.object({ companyId, partnerId: id, leads: leadsInput, expectedUpdatedAt: z.string().max(64).nullable() }).strict();
/**
 * An import's rows, as the screen built them from the preview: adds only, at most `MAX_DEAL_ROWS`. An empty import is
 * refused, so it never makes a file with nothing in it [builder's call].
 */
const importInput = z.object({
  companyId, partnerId: id, changes: z.array(z.object({ kind: z.literal('add'), values: fields }).strict()).min(1).max(MAX_DEAL_ROWS),
}).strict();

type DealsEntry = { fileId: string; ownerUserId: string };

/** The book with the company id the directory names: `_meta` can be edited by hand. */
export const withCompany = (snapshot: Snapshot<DealBook>, company: string): Snapshot<DealBook> => ({
  ...snapshot, value: { ...snapshot.value, companyId: company },
});

export const stampOf = (deps: Deps, actor: Actor) => ({ now: deps.clock(), actor: actorLabel(actor) });

/** An agent's deal-flow set before the company's first deal: not found, so the API answers 404, in words of its own. */
const FIRST_DEAL_FIRST: Failure = { ok: false, error: 'file_not_found', message: COPY.AGENT_DEAL_FLOW_FIRST_DEAL };

/** A company's deals before its first deal: no file, nothing in it. */
export const emptyBook = (company: string): DealBook => ({ companyId: company, deals: [], registrations: [], dealFlows: [], crm: [] });

/**
 * The company's connection while Desk writes its deals to the CRM (Ruling P1), the one meaning of "connected": matched,
 * and active or waiting for a new key (a write then answers that the key was refused, and changes nothing). Null: not
 * connected (no connection, disconnected, or not matched yet), so a deal from the CRM is changed and removed in Desk only (`crmOff`).
 */
export async function crmWrites(deps: Deps, company: string): Promise<CrmConnection | null> {
  const connection = await deps.crmConnections.forCompany(company);
  if (connection === null || connection.matchedAt === null) return null;
  return connection.status === 'active' || connection.status === 'needs_key' ? connection : null;
}

/**
 * Once the company's CRM connection is matched (a key the CRM refused since too), a new deal starts in the CRM, with
 * its partner picked there: Add deal and Paste a table are off (design "The deals list"). Null without a connection,
 * and before the match: until then the Deals list works as without a CRM (final review, C2).
 */
async function startsInCrm(deps: Deps, company: string): Promise<Failure | null> {
  const connection = await crmWrites(deps, company);
  return connection ? { ok: false, error: 'invalid', message: COPY.CRM_ADD_THERE(CRM_NAMES[connection.kind]) } : null;
}

/**
 * The company's Deals file for `command`, or null before its first deal. Someone who doesn't own it can't tell it
 * exists. Before the first deal the Partners file stands in: a company whose Partners file is someone else's is "not
 * found" too, and the access check runs on it (on the actor's own files when there is none either). [builder's call]
 * Costs if wrong: only reachable when two people share a company id, and then the second can't start the list.
 */
export async function dealsEntry(
  deps: Deps, actor: Actor, company: string, command: CommandName,
): Promise<{ ok: true; entry: DealsEntry | null } | Failure> {
  const entry = await deps.directory.dealBook(company);
  if (entry) {
    if (!isOwner(actor, entry)) return NOT_FOUND_FILE;
    return can(actor, command, entry) ? { ok: true, entry } : FORBIDDEN;
  }
  const partners = await deps.directory.partnerBook(company);
  if (partners && !isOwner(actor, partners)) return NOT_FOUND_FILE;
  return can(actor, command, partners ?? { ownerUserId: actor.userId }) ? { ok: true, entry: null } : FORBIDDEN;
}

/**
 * The company's Partners file as it is now, for the checks of a deal's partner and partner's owner: read straight from
 * the store, so it records no read and never makes the file (as `readPartners` would). No file, or one that can't be
 * read: the store's own answer, and nothing is written.
 */
export async function partnerBookOf(deps: Deps, actor: Actor, company: string): Promise<{ ok: true; book: PartnerBook } | Failure> {
  const entry = await deps.directory.partnerBook(company);
  if (!entry || !isOwner(actor, entry)) return NOT_FOUND_FILE;
  if (!can(actor, 'partners.read', entry)) return FORBIDDEN;
  const read = await deps.partnerBooks.read({ fileId: entry.fileId });
  return read.ok ? { ok: true, book: read.snapshot.value } : fromStore(read);
}

/**
 * A deal's partner is a row of this company's Partners tab, and its partner's owner, when set, one of the people of
 * that partner's account. Null when both hold. A partner's owner who isn't there reads "This item no longer exists"
 * (COPY.GONE), as for any row that is gone [builder's call]. A partner that isn't a Partners row, a missing `partnerId`
 * too, reads COPY.PARTNER_GONE [builder's call: costs if wrong, one copy key].
 */
function checkReferences(book: PartnerBook, partnerId: unknown, partnerOwnerId: unknown): Failure | null {
  const partner = book.partners.find((p) => p.id === partnerId);
  if (!partner) return refused('partnerId', COPY.PARTNER_GONE);
  if (partnerOwnerId === undefined || partnerOwnerId === null) return null;
  return book.people.some((p) => p.id === partnerOwnerId && p.accountId === partner.accountId) ? null : refused('partnerOwnerId', COPY.GONE);
}

/**
 * Makes the company's Deals file, on its first deal. Only a person, never an agent: `can` refuses an agent adding or
 * importing already, and this holds even so. Two first adds at once end with one file; the loser's is thrown away and
 * the winner's is used.
 */
async function makeDealBook(deps: Deps, actor: Actor, company: string): Promise<{ ok: true; fileId: string } | Failure> {
  if (actor.kind !== 'owner') return FORBIDDEN;
  let created: CreatedFile;
  try {
    created = await deps.dealBooks.create(ownerOf(actor), company);
  } catch (error) {
    return createFailed(error);
  }
  try {
    await deps.directory.addDealBook({ companyId: company, ownerUserId: actor.userId, fileId: created.fileId });
    return { ok: true, fileId: created.fileId };
  } catch (error) {
    await deps.dealBooks.discard({ fileId: created.fileId });
    if (!(error instanceof DuplicateEntry)) throw error;
    // A second first add won the race: add to the winner's file, and ours is gone.
    const winner = await deps.directory.dealBook(company);
    if (!winner) throw error;
    return isOwner(actor, winner) ? { ok: true, fileId: winner.fileId } : NOT_FOUND_FILE;
  }
}

/**
 * The company's Deals file, made when it has none (giving a person at a partner the first Register deals tick makes it:
 * the spec's builder's call). A person's, never an agent's, as `makeDealBook` holds. A file that is there is answered as
 * it is, when it is the actor's; the caller has run its own access check.
 */
export async function ensureDealBook(deps: Deps, actor: Actor, company: string): Promise<{ ok: true; fileId: string } | Failure> {
  const entry = await deps.directory.dealBook(company);
  if (entry) return isOwner(actor, entry) ? { ok: true, fileId: entry.fileId } : NOT_FOUND_FILE;
  return makeDealBook(deps, actor, company);
}

/**
 * The deals as read; with `withCurrency` the Company facts currency their values are in (null when not known); with
 * `withRules` the registration rules of Company facts as they are now.
 */
export type DealsRead = Snapshot<DealBook> & { currency?: Currency | null; rules?: RegistrationRules };

/**
 * Reads the company's deals. Before the first deal there is no file: an empty book, and nothing is made. With
 * `withCurrency`, also the Company facts currency, read through the directory and the store, and only when there is a
 * Deals file (no deal has a value to show before): no Company facts file is made, no event recorded, and a file that
 * is missing, not the actor's to read or can't be read answers null. With `withRules`, also `rules`, through
 * `factsRules` (DEFAULT_REGISTRATION_RULES without a usable Company facts file). [builder's call] Before the first deal
 * `rules` are the defaults and Company facts is not read, as for the currency: no registration exists to be judged by
 * them. Costs if wrong: one read of Company facts here.
 */
export const readDeals = ownCompanyOnly(async function readDeals(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<DealsRead>> {
  const parsed = readInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, withCurrency, withRules } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'deals.read');
  if (!target.ok) return target;
  const empty: Snapshot<DealBook> = { value: emptyBook(company), issues: [] };
  const extras = (currency: Currency | null, rules: RegistrationRules): Omit<DealsRead, keyof Snapshot<DealBook>> => ({
    ...(withCurrency ? { currency } : {}), ...(withRules ? { rules } : {}),
  });
  if (!target.entry) return ok({ ...empty, ...extras(null, DEFAULT_REGISTRATION_RULES) });
  const mayRead = (facts: { ownerUserId: string }) => isOwner(actor, facts) && can(actor, 'companyFacts.read', facts);
  // Read beside the deals, not after them.
  const facts = withRules ? factsRules(deps, company, mayRead) : null;
  const currency = withCurrency && !facts ? factsCurrency(deps, company, mayRead) : null;
  const read = await deps.dealBooks.read({ fileId: target.entry.fileId });
  // A read records no event (the owner, 2026-11-14).
  if (!read.ok) return fromStore(read);
  const found = facts ? await facts : null;
  const rules = found?.rules ?? DEFAULT_REGISTRATION_RULES;
  return ok({ ...withCompany(read.snapshot, company), ...extras(found ? found.currency : await currency, rules) });
});

/** Adds one deal to a partner. The first deal makes the company's Deals file; a deal core refuses makes none. */
export const addDeal = ownCompanyOnly(async function addDeal(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook>; entityId: string }>> {
  const parsed = addInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, values } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'deals.add');
  if (!target.ok) return target;
  const inCrm = await startsInCrm(deps, company);
  if (inCrm) return inCrm;
  const partners = await partnerBookOf(deps, actor, company);
  if (!partners.ok) return partners;
  const references = checkReferences(partners.book, values.partnerId, values.partnerOwnerId);
  if (references) return references;
  const change: DealChange = { kind: 'add', values };
  const stamp = stampOf(deps, actor);
  let fileId = target.entry?.fileId;
  if (fileId === undefined) {
    const tried = applyDealChange(emptyBook(company), change, stamp);
    if (!tried.ok) return fromStore(tried);
    const made = await makeDealBook(deps, actor, company);
    if (!made.ok) return made;
    fileId = made.fileId;
  }
  const out = await deps.dealBooks.apply({ fileId }, change, stamp);
  if (!out.ok) return fromStore(out);
  // An add always names the row it made.
  if (out.entityId === null) throw new Error('deal_add_without_id');
  // [builder's call] Every deal event carries ids only, with no change kind (a partner event carries one for its "last
  // changed"). Costs if wrong: a later "last changed" for deals has nothing to filter by.
  await record(deps, actor, 'deals.add', fileId, [out.entityId]);
  return ok({ snapshot: withCompany(out.snapshot, company), entityId: out.entityId });
});

/**
 * Changes one deal. Only a new partner's owner needs the Partners file (one read); a deal's partner never changes, and
 * core refuses a patch that tries.
 */
export const changeDeal = ownCompanyOnly(async function changeDeal(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = changeInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, id: dealId, patch, expectedUpdatedAt } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'deals.change');
  if (!target.ok) return target;
  if (!target.entry) return NOT_FOUND_FILE;
  const { fileId } = target.entry;
  if (patch.partnerOwnerId !== undefined && patch.partnerOwnerId !== null && !('partnerId' in patch)) {
    const current = await deps.dealBooks.read({ fileId });
    if (!current.ok) return fromStore(current);
    const deal = current.snapshot.value.deals.find((d) => d.id === dealId);
    // A deal that is gone is the store's to refuse, as for any other patch.
    if (deal) {
      const partners = await partnerBookOf(deps, actor, company);
      if (!partners.ok) return partners;
      const references = checkReferences(partners.book, deal.partnerId, patch.partnerOwnerId);
      if (references) return references;
    }
  }
  // Not connected (none, off, not matched yet): a deal from the CRM is changed as a Desk deal, with its last values.
  // Connected: its refusal names the CRM (fix wave F7).
  const connection = await crmWrites(deps, company);
  const change: DealChange = {
    kind: 'update', id: dealId, patch, ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}),
    ...(connection === null ? { crmOff: true as const } : { crmName: CRM_NAMES[connection.kind] }),
  };
  const out = await deps.dealBooks.apply({ fileId }, change, stampOf(deps, actor));
  if (!out.ok) return fromStore(out);
  await record(deps, actor, 'deals.change', fileId, [dealId]);
  return ok({ snapshot: withCompany(out.snapshot, company) });
});

/**
 * Sets a partner type's deal-flow agreement (plan decision 14): who leads each of its deals' four stages, all four sent,
 * from a read at `expectedUpdatedAt` (null: the partner type had none); a set from an older read is a conflict and
 * writes nothing. The partner must be a row of the company's Partners tab (COPY.PARTNER_GONE at `partnerId`). An agent
 * at level change may, a viewer and a person at a partner may not. [builder's call] Before the first deal there is no
 * Deals file: a person's set makes it, as a first deal does, and only when core takes the set; an agent's answers not
 * found, since an agent never makes the file, with words of its own (final review B1: the file is not in the trash, it
 * is not made yet). Costs if wrong: an agent waits for a person's first deal. The event names the partner type's id
 * only. A deal's own lead is a field of its update (`changeDeal`), not a command of its own.
 */
export const setDealFlow = ownCompanyOnly(async function setDealFlow(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = setFlowInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, partnerId, leads, expectedUpdatedAt } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'deals.setFlow');
  if (!target.ok) return target;
  if (!target.entry && actor.kind !== 'owner') return FIRST_DEAL_FIRST;
  const partners = await partnerBookOf(deps, actor, company);
  if (!partners.ok) return partners;
  if (!partners.book.partners.some((p) => p.id === partnerId)) return refused('partnerId', COPY.PARTNER_GONE);
  const change: DealFlowChange = { kind: 'setFlow', partnerId, leads, expectedUpdatedAt };
  const stamp = stampOf(deps, actor);
  let fileId = target.entry?.fileId;
  if (fileId === undefined) {
    const tried = applyDealChange(emptyBook(company), change, stamp);
    if (!tried.ok) return fromStore(tried);
    const made = await ensureDealBook(deps, actor, company);
    if (!made.ok) return made;
    fileId = made.fileId;
  }
  const out = await deps.dealBooks.apply({ fileId }, change, stamp);
  if (!out.ok) return fromStore(out);
  await record(deps, actor, 'deals.setFlow', fileId, [partnerId]);
  return ok({ snapshot: withCompany(out.snapshot, company) });
});

/** A CRM deal's rows on the CRM tab that go with it when a person removes it: Desk made it, its problems, kept fields, pick. */
const REMOVED_WITH_DEAL: ReadonlySet<CrmRow['kind']> = new Set(['made', 'problem', 'kept', 'pick']);

/** A CRM deal a person removed: its row on the list and its rows on the CRM tab, as the file has them (none gone meanwhile). */
function crmRemoval(book: DealBook, dealId: string, crmId: string): DealBookChange[] {
  return [
    ...(book.deals.some((deal) => deal.id === dealId) ? [{ kind: 'crmRemove', id: dealId } as const] : []),
    ...book.crm.filter((row) => row.crmId === crmId && REMOVED_WITH_DEAL.has(row.kind)).map((row) => ({ kind: 'crmDrop', id: row.id }) as const),
  ];
}

/**
 * Removes one deal. A person's, never an agent's. While connected (`crmWrites`), a deal from the CRM needs the person's
 * answer to Remove's question (`inCrm`, the owner, 2026-11-29: it asks every time): `delete` moves it to the CRM's trash,
 * `keep` clears its partner there; one the CRM no longer has (in the trash already, or gone) counts as done. Only once the
 * CRM took it do the deal and its rows on the CRM tab leave the Deals file, in one write (planned again once when the file
 * changed meanwhile); a CRM that refuses changes nothing. Not connected, a deal from the CRM goes as a deal Desk holds
 * (`crmOff`), and nothing is sent to the CRM. A Desk deal goes as before. [builder's call] `inCrm` is refused (invalid)
 * where it can't be done (not connected, a Desk deal), so a person's "delete it there too" is never dropped unsaid. Costs
 * if wrong: a screen that sends it there anyway reads "Fix the fields". Event: the deal's id.
 */
export const removeDeal = ownCompanyOnly(async function removeDeal(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = removeInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, id: dealId, inCrm } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'deals.remove');
  if (!target.ok) return target;
  if (!target.entry) return NOT_FOUND_FILE;
  const { fileId } = target.entry;
  const stamp = stampOf(deps, actor);
  const removed = async (snapshot: Snapshot<DealBook>) => {
    await record(deps, actor, 'deals.remove', fileId, [dealId]);
    return ok({ snapshot: withCompany(snapshot, company) });
  };
  const connection = await crmWrites(deps, company);
  /**
   * The deal goes from Desk only, as a deal Desk holds (`crmOff`: not connected, so a deal from the CRM too); connected,
   * a deal from the CRM is refused in the CRM's name (fix wave F7).
   */
  const here = async (crmOff: boolean) => {
    const off = crmOff || connection === null ? { crmOff: true as const } : { crmName: CRM_NAMES[connection.kind] };
    const out = await deps.dealBooks.apply({ fileId }, { kind: 'delete', id: dealId, ...off }, stamp);
    return out.ok ? removed(out.snapshot) : fromStore(out);
  };
  if (connection === null) return inCrm === undefined ? here(true) : invalid();

  const read = await deps.dealBooks.read({ fileId });
  if (!read.ok) return fromStore(read);
  const deal = read.snapshot.value.deals.find((row) => row.id === dealId);
  // A deal that is gone is the store's to refuse, as a Desk deal's removal, whatever the answer.
  if (deal === undefined) return here(false);
  const { crmId } = deal;
  if (crmId === null) return inCrm === undefined ? here(false) : invalid();
  if (inCrm === undefined) return invalid();
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  const sent = inCrm === 'delete' ? await connected.crm.trashDeal(crmId, deadline) : await connected.crm.setPartner(crmId, null, deadline);
  // In the trash already, or gone for good: nothing is left to do there.
  if (!sent.ok && sent.error !== 'not_found') return crmFailed(deps, connected.connection, sent);

  let snapshot = read.snapshot;
  for (let attempt = 1; ; attempt++) {
    const changes = crmRemoval(snapshot.value, dealId, crmId);
    if (changes.length === 0) return removed(snapshot);
    const out = await deps.dealBooks.applyMany({ fileId }, changes, stamp);
    if (out.ok) return removed(out.snapshot);
    // A read changed the file meanwhile (a row gone, or the file written): planned again, once. The CRM has it already;
    // what the file couldn't take is the next read's (the deal in the trash, or its partner cleared).
    if (attempt > 1 || (out.error !== 'conflict' && out.error !== 'not_found')) return fromStore(out);
    const again = await deps.dealBooks.read({ fileId });
    if (!again.ok) return fromStore(again);
    snapshot = again.snapshot;
  }
});

/**
 * Starts the Deals list again when its file is gone: the directory's pointer is removed, so the company is back before
 * its first deal (an empty list, and the next deal makes a new file). No empty file is made now [builder's call: the
 * Deals file is made lazily everywhere else. Costs if wrong: one `create` call here], except while a live personal link
 * of the company ticks Register deals: then the new file is made at once, as giving that tick made the first one, so the
 * people at the partner can go on registering. A failure to make it is passed on, and the next try makes it. A file that
 * still reads is left as it is; any other failure is passed on and nothing is removed. A person's, never an agent's.
 */
export const recreateDealBook = ownCompanyOnly(async function recreateDealBook(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<Snapshot<DealBook>>> {
  const parsed = recreateInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'deals.recreate');
  if (!target.ok) return target;
  const empty: Snapshot<DealBook> = { value: emptyBook(company), issues: [] };
  if (target.entry) {
    const { fileId } = target.entry;
    const read = await deps.dealBooks.read({ fileId });
    if (read.ok) return ok(withCompany(read.snapshot, company));
    // Only a file that is really gone is let go. Any other trouble is passed on.
    if (read.error !== 'file_not_found') return fromStore(read);
    // False: another call got there first, and there is nothing more to record.
    if (await deps.directory.removeDealBook({ companyId: company, fileId })) await record(deps, actor, 'deals.recreate', fileId, []);
  }
  if (await someoneMayRegister(deps, actor.userId, company)) {
    const made = await makeDealBook(deps, actor, company);
    if (!made.ok) return made;
  }
  return ok(empty);
});

/** Whether a live personal link of the company (an idle one too: a new link revives it) ticks Register deals. */
async function someoneMayRegister(deps: Deps, ownerUserId: string, company: string): Promise<boolean> {
  const links = await deps.partnerLinks.liveForOwner(ownerUserId);
  return links.some((link) => link.companyId === company && link.turnedOffAt === null && link.access.includes('registerDeals'));
}

/**
 * A pasted table's deals for one partner, in one write or none. The screen built the changes from the preview, and
 * still nothing is trusted: every one is an add for `partnerId`, there are at most `MAX_DEAL_ROWS`, the partner and
 * every partner's owner are checked, and the first import makes the Deals file only when core takes every row.
 */
export const importDeals = ownCompanyOnly(async function importDeals(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook>; added: number }>> {
  const parsed = importInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, partnerId, changes: rows } = parsed.data;
  if (rows.some((row) => row.values.partnerId !== partnerId)) return invalid();
  const target = await dealsEntry(deps, actor, company, 'deals.import');
  if (!target.ok) return target;
  const inCrm = await startsInCrm(deps, company);
  if (inCrm) return inCrm;
  const partners = await partnerBookOf(deps, actor, company);
  if (!partners.ok) return partners;
  const partner = checkReferences(partners.book, partnerId, null);
  if (partner) return partner;
  for (const [index, row] of rows.entries()) {
    const references = checkReferences(partners.book, partnerId, row.values.partnerOwnerId);
    // As for a refusal at apply time: how many rows came before the one refused. [builder's call] Costs if wrong:
    // nothing, the screen may ignore it.
    if (references) return { ...references, valid: index };
  }
  const changes: DealChange[] = rows.map((row) => ({ kind: 'add', values: row.values }));
  const stamp = stampOf(deps, actor);
  let fileId = target.entry?.fileId;
  if (fileId === undefined) {
    const tried = applyDealChanges(emptyBook(company), changes, stamp);
    if (!tried.ok) return fromStore(tried);
    const made = await makeDealBook(deps, actor, company);
    if (!made.ok) return made;
    fileId = made.fileId;
  }
  const out = await deps.dealBooks.applyMany({ fileId }, changes, stamp);
  if (!out.ok) return fromStore(out);
  const added = out.entityIds.filter((entityId): entityId is string => entityId !== null);
  await record(deps, actor, 'deals.import', fileId, added);
  return ok({ snapshot: withCompany(out.snapshot, company), added: added.length });
});
