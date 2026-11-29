// The company's own commands for the registrations of the people at its partners: reading them, accepting, declining and
// extending the protection once, and the count of the ones that wait. Accepting, declining and extending are a person's,
// never an agent's (`can` refuses an agent; they are owner-only commands). A registration's content lives in the Deals
// file only: an event holds ids, never a customer, a deal or a note.
import {
  REGISTRATION_STATES, registrationConflicts, waitingForAnswer, withShownProtection,
  type DealBook, type PartnerBook, type Registration, type RegistrationChange, type RegistrationConflicts,
} from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import { can, type CommandName } from './access';
import type { Actor } from './actor';
import { acceptInCrm, crmChoiceInput } from './crm-push';
import type { Deps } from './deps';
import { crmWrites, dealsEntry, partnerBookOf, stampOf, withCompany } from './deals';
import { ownerToday } from './map-shared';
import { companyOf, ownCompanyOnly } from './own-company';
import { fromStore, invalid, isOwner, NOT_FOUND_FILE, ok, record, type CommandResult, type Failure } from './result';
import { factsRules, refused } from './shared';

const companyId = z.string().regex(/^co_[0-9a-z]{10}$/);
const id = z.string().min(1).max(64);
const expected = z.string().max(64).nullable();
/**
 * `withConflicts` adds the answer view: for each registration returned, every other deal and registration of the same
 * customer. [builder's call] It is opt-in, so the plain read keeps the shape the brief fixed. Costs if wrong: the screen
 * computes the same view from `readDeals` with `registrationConflicts`.
 * `asShown` answers each registration as the screens show it (core's `withShownProtection`): its `protectedUntil` and
 * `extendedOn` only while the deal it became is open (owner, 2026-11-27, point 6), for agents and the REST API.
 * [builder's call] Opt-in too, so the answer email still names the protection the accept gave, whatever became of the
 * deal since. Costs if wrong: one input.
 */
const readInput = z.object({
  companyId, partnerId: id.optional(), state: z.enum(REGISTRATION_STATES).optional(), withConflicts: z.literal(true).optional(),
  asShown: z.literal(true).optional(),
}).strict();
/** `crm`: how the deal gets to the connected CRM (crm-push.ts); needed while connected, refused while not. */
const acceptInput = z.object({ companyId, id, expectedUpdatedAt: expected, crm: crmChoiceInput.optional() }).strict();
/** The reason is core's to judge ('maybe' is refused there with the shared message); this keeps a hostile body small. */
const declineInput = z.object({
  companyId, id, expectedUpdatedAt: expected, reason: z.string().max(64), note: z.string().max(2000).optional(),
}).strict();
const extendInput = z.object({ companyId, id, expectedUpdatedAt: expected }).strict();

export type RegistrationsRead = { registrations: Registration[]; issues: Snapshot<DealBook>['issues']; conflicts?: Record<string, RegistrationConflicts> };

/**
 * The company's registrations, earliest registered first, those of one partner type and one state when given (and with
 * `withConflicts`, each one's other deals and registrations of the same customer). Before the first deal there is no
 * Deals file: none, and nothing is made. A read records no event. An agent reads, at every level.
 */
export const readRegistrations = ownCompanyOnly(async function readRegistrations(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<RegistrationsRead>> {
  const parsed = readInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, partnerId, state, withConflicts, asShown } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'registrations.read');
  if (!target.ok) return target;
  if (!target.entry) return ok({ registrations: [], issues: [] });
  const read = await deps.dealBooks.read({ fileId: target.entry.fileId });
  if (!read.ok) return fromStore(read);
  const book = read.snapshot.value;
  const rows = book.registrations
    .filter((row) => (partnerId === undefined || row.partnerId === partnerId) && (state === undefined || row.state === state))
    .sort((a, b) => a.registeredAt.localeCompare(b.registeredAt));
  const value: RegistrationsRead = { registrations: asShown ? rows.map((row) => withShownProtection(row, book.deals)) : rows, issues: read.snapshot.issues };
  if (withConflicts) {
    value.conflicts = Object.fromEntries(rows.map((row) => [row.id, registrationConflicts(book, row.id) ?? { deals: [], registrations: [] }]));
  }
  return ok(value);
});

/** Whose of the Company facts file the rules are read from: the actor's own, as `readDeals` reads it. */
const mayReadFacts = (actor: Actor) => (facts: { ownerUserId: string }) => isOwner(actor, facts) && can(actor, 'companyFacts.read', facts);

/** The company's Deals file for an answer: there must be one, and it must be the actor's. */
async function answerTarget(deps: Deps, actor: Actor, company: string, command: CommandName): Promise<{ ok: true; fileId: string } | Failure> {
  const target = await dealsEntry(deps, actor, company, command);
  if (!target.ok) return target;
  return target.entry ? { ok: true, fileId: target.entry.fileId } : NOT_FOUND_FILE;
}

/**
 * Accepts a waiting registration: it becomes an open deal brought by the partner, protected for the days of Company
 * facts from the day it came in. The deal's partner's owner is the person who registered, when they are still in People
 * on that partner's account, else nobody. The deal and the registration are written in one write; a second answer, or an
 * answer on an old screen, is a conflict and writes nothing. A registration whose partner type is no longer in Partners
 * is refused as `addDeal` refuses it (COPY.PARTNER_GONE), and nothing is written. Event: the registration's id and the deal's.
 * While the CRM is connected (`crmWrites`), `crm` says how the deal gets there (create it, or link it to a deal there),
 * and the CRM is written first (`acceptInCrm`); without it the accept is refused, as `crm` is while not connected.
 */
export const acceptRegistration = ownCompanyOnly(async function acceptRegistration(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook>; dealId: string }>> {
  const parsed = acceptInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, id: registrationId, expectedUpdatedAt, crm } = parsed.data;
  const target = await answerTarget(deps, actor, company, 'registrations.accept');
  if (!target.ok) return target;
  if (((await crmWrites(deps, company)) === null) !== (crm === undefined)) return invalid();
  const { fileId } = target;
  const current = await deps.dealBooks.read({ fileId });
  if (!current.ok) return fromStore(current);
  const row = current.snapshot.value.registrations.find((r) => r.id === registrationId);
  // A registration that is gone, or answered, is the store's to refuse: the Partners file is read for a waiting one only.
  let partnerOwnerId: string | null = null;
  let partnerBook: PartnerBook | null = null;
  if (row && row.state === 'waiting') {
    const partners = await partnerBookOf(deps, actor, company);
    if (!partners.ok) return partners;
    partnerBook = partners.book;
    const partner = partners.book.partners.find((p) => p.id === row.partnerId);
    // A partner type gone from Partners (a hand edit, or removed since this screen read) takes no new deal, as `addDeal`.
    if (!partner) return refused('partnerId', COPY.PARTNER_GONE);
    const person = partners.book.people.find((p) => p.id === row.registeredById);
    if (person && person.accountId === partner.accountId) partnerOwnerId = person.id;
  }
  const { rules } = await factsRules(deps, company, mayReadFacts(actor));
  const change: Extract<RegistrationChange, { kind: 'accept' }> = {
    kind: 'accept', id: registrationId, expectedUpdatedAt, today: await ownerToday(deps, actor.userId),
    protectDays: rules.protect, partnerOwnerId,
  };
  if (crm !== undefined) {
    return acceptInCrm(deps, actor, { company, fileId, book: current.snapshot.value, change, partners: partnerBook, choice: crm });
  }
  const out = await deps.dealBooks.apply({ fileId }, change, stampOf(deps, actor));
  if (!out.ok) return fromStore(out);
  // An accept always names the deal it made.
  if (out.entityId === null) throw new Error('registration_accept_without_deal');
  await record(deps, actor, 'registrations.accept', fileId, [registrationId, out.entityId]);
  return ok({ snapshot: withCompany(out.snapshot, company), dealId: out.entityId });
});

/**
 * Declines a waiting registration with one of the three published reasons and an optional line. Event: the
 * registration's id.
 */
export const declineRegistration = ownCompanyOnly(async function declineRegistration(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = declineInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, id: registrationId, expectedUpdatedAt, reason, note } = parsed.data;
  const target = await answerTarget(deps, actor, company, 'registrations.decline');
  if (!target.ok) return target;
  const change: RegistrationChange = {
    kind: 'decline', id: registrationId, expectedUpdatedAt, today: await ownerToday(deps, actor.userId), reason, note,
  };
  const out = await deps.dealBooks.apply({ fileId: target.fileId }, change, stampOf(deps, actor));
  if (!out.ok) return fromStore(out);
  await record(deps, actor, 'registrations.decline', target.fileId, [registrationId]);
  return ok({ snapshot: withCompany(out.snapshot, company) });
});

/**
 * Extends an accepted registration's protection once, by the days of Company facts, while its deal is open (also after
 * the protection ended: decision 13). Event: the registration's id and its deal's.
 */
export const extendRegistration = ownCompanyOnly(async function extendRegistration(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = extendInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, id: registrationId, expectedUpdatedAt } = parsed.data;
  const target = await answerTarget(deps, actor, company, 'registrations.extend');
  if (!target.ok) return target;
  const { rules } = await factsRules(deps, company, mayReadFacts(actor));
  const change: RegistrationChange = {
    kind: 'extend', id: registrationId, expectedUpdatedAt, today: await ownerToday(deps, actor.userId), extendDays: rules.extend,
  };
  const out = await deps.dealBooks.apply({ fileId: target.fileId }, change, stampOf(deps, actor));
  if (!out.ok) return fromStore(out);
  const dealId = out.snapshot.value.registrations.find((r) => r.id === registrationId)?.dealId;
  await record(deps, actor, 'registrations.extend', target.fileId, dealId ? [registrationId, dealId] : [registrationId]);
  return ok({ snapshot: withCompany(out.snapshot, company) });
});

/**
 * The sidebar's count, as `countProposals` is: the registrations of the actor's own company that wait for an answer, for
 * a person of the company (`actor.kind === 'owner'`, a member within their role). Anyone else, an agent included, gets 0,
 * not a refusal, and the Deals file is not read for them. It counts what This week lists (`waitingForAnswer`): a
 * registration of a partner type gone from Partners is not counted. No Deals file, one that isn't the actor's, or a
 * Deals or Partners file that can't be read (even by a throw): 0, so the page never fails for it. Both reads go through
 * the app's read cache. Records no event. [builder's call] A file that can't be read counts 0, not an error: a sidebar
 * number must not break a page. Costs if wrong: the sidebar shows no number while the file is down.
 */
export async function countWaitingRegistrations(deps: Deps, actor: Actor): Promise<CommandResult<{ total: number }>> {
  const none = ok({ total: 0 });
  if (actor.kind !== 'owner') return none;
  try {
    const company = await companyOf(deps, actor.userId);
    const entry = await deps.directory.dealBook(company);
    if (!entry || !isOwner(actor, entry) || !can(actor, 'registrations.read', entry)) return none;
    const read = await deps.dealBooks.read({ fileId: entry.fileId });
    if (!read.ok) return none;
    const partners = await partnerBookOf(deps, actor, company);
    return partners.ok ? ok({ total: waitingForAnswer(read.snapshot.value, partners.book).length }) : none;
  } catch {
    return none;
  }
}
