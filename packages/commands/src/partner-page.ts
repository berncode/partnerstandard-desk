// The page of a person at the partner (`/p`): what it shows (the company's registration rules, the person's own
// registrations) and registering a deal. Every command here is the person's own: it reads the People row and the address
// hash itself on every call (decision 18), so a hand edit of the sheet ends access before the sweep runs, and a person
// sees only their own registrations of their own company: a deal's facts only as `RegistrationDeal` says (its id, for
// the change of its next step, but never who changed it or when), never who changed a row, never another person's
// row.
// Nothing of a registration is kept in our database or logged; it lives in the company's Deals file.
import {
  dealOfRegistration, openStage, registerBlock, withShownProtection, type Currency, type Deal, type DealStage, type DealStatus, type DeclineReason, type IsoDate,
  type IsoDateTime, type RegisterBlock, type Registration, type RegistrationChange, type RegistrationRules, type RegistrationState,
} from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { PartnerType } from '@partner-desk/method';
import { z } from 'zod';
import { actorLabel, type Actor } from './actor';
import type { Deps } from './deps';
import { withinLimits } from './link-times';
import { ownerTimeZone, ownerToday } from './map-shared';
import { mayChangeNextStep } from './partner-next-step';
import { liveLink, standing } from './partner-standing';
import { FORBIDDEN, fromStore, invalid, ok, record, type CommandResult, type Failure } from './result';
import { hashToken } from './share-tokens';
import { factsRules, refused } from './shared';

/** [builder's call] Ten registrations per link and thirty per IP an hour. Costs if wrong: two constants. */
export const REGISTRATION_LIMITS = { perLink: 10, perIp: 30, windowMs: 3_600_000 } as const;

/**
 * The deal an accepted registration became, as its registrant sees it, field by field: its id, the status, the stage while
 * open (as every screen shows it: none reads as the first), the day it closed, its next step, and whether they may change
 * it. Never who changed it, when, a value or an owner. Safe to answer the registrant because the deal is found by the row's
 * own `dealId` in their own company's book, they registered it, and everything here is what the company shares with a
 * partner already. [builder's call] (plan decision 11) The id is answered for the change of its next step (one input for
 * the person's own page and the company's list). It is never shown on screen; as the page's props (`RegisterPage`'s
 * `page`, every accepted registration with a deal, closed ones too; `NextStepLine`'s; `DealRowAnchor`'s) it reaches the
 * browser only for the person who registered the deal, or for one who already has every shared deal's id as a row key (See
 * all shared deals). The server's checks are the guard (`changeNextStepInView`: the person's company's partner type,
 * running, the person its owner at the partner, the deal open), never the id's secrecy. Costs if wrong: a second way in,
 * by the registration's id. [builder's call] (plan decision 10) The next step is the deal's own only while it is open and
 * only where the page shows it here (the person's own page): `null` once closed, and in the company's list, where the
 * deal's own row above has it. Costs if wrong: one option.
 */
export interface RegistrationDeal {
  /** The deal's id, for the change of its next step. */
  id: string;
  status: DealStatus;
  stage: DealStage | null;
  closedOn: IsoDate | null;
  nextStep: string | null;
  /** Where the next step shows: whether this person may change it (`mayChangeNextStep`, the rule the write checks). */
  mayChangeNextStep: boolean;
}

/** What the person sees of one of their registrations: never who changed it, and its deal only as `RegistrationDeal`. */
export interface MyRegistration {
  id: string;
  partnerId: string;
  customer: string;
  customerWebsite: string;
  name: string;
  value: number | null;
  registeredOn: IsoDate;
  /** When the company promised to answer by. */
  answerBy: IsoDateTime;
  state: RegistrationState;
  /** Only while its deal is open: protection ends with a deal won, lost or removed (owner, 2026-11-27, point 6). */
  protectedUntil: IsoDate | null;
  extended: boolean;
  reason: DeclineReason | null;
  note: string;
  /** An accepted registration whose deal is in the book; else null (waiting, declined, or the deal removed). */
  deal: RegistrationDeal | null;
  /**
   * Only on the person's own rows: the row's stamp while it waits (the time it was registered), else null. It is what
   * Withdraw names, so a row the company answered meanwhile is refused. [builder's call] Never answered once the row is
   * answered, so a change's time stays unseen. In the company's list (ruling F3) only on the person's own waiting rows,
   * while Register deals is ticked; left out of every other row there. Costs if wrong: one optional field and one option.
   */
  updatedAt?: IsoDateTime | null;
}

export interface PartnerTypeOption { partnerId: string; partnerType: PartnerType; block: RegisterBlock | null }

export interface PartnerPage {
  personName: string;
  partnerName: string;
  rules: Pick<RegistrationRules, 'protect' | 'extend' | 'answer'>;
  currency: Currency | null;
  /**
   * [builder's call] `answerBy`, `timeZone` and `now` widen what the person's page reads (the controller's ruling, Task 16
   * review): the time the company promised to answer by, the zone it is shown in, and the command's own clock, so the page
   * never calls `new Date()` to say "was due". Costs if wrong: three fields.
   */
  timeZone: string;
  /** The moment this answer was made. */
  now: IsoDateTime;
  /** Every partner type of the person's company, in Partners order. */
  partnerTypes: PartnerTypeOption[];
  /** Their own, newest registered first. */
  registrations: MyRegistration[];
}

const readInput = z.object({}).strict();
const withdrawInput = z.object({ id: z.string().min(1).max(64), expectedUpdatedAt: z.string().max(64).nullable() }).strict();
/** Lengths and the rest are core's to judge, with its own messages; these only keep a hostile body small. */
const submitInput = z.object({
  partnerId: z.string().min(1).max(64), customer: z.string().max(1000), customerWebsite: z.string().max(1000),
  name: z.string().max(1000).optional(), value: z.number().nullable().optional(), workDone: z.string().max(5000),
}).strict();

/**
 * A Deals file that can't be used: not there, or its Google access broken. Said the same way, whatever the cause. A store's
 * `forbidden` reads as `unavailable`: `forbidden` always means the person's access is gone (part 2's rule).
 */
const unavailable = (error: Failure['error'] = 'file_not_found'): Failure => ({
  ok: false, error: error === 'forbidden' ? 'unavailable' : error, message: COPY.REGISTER_UNAVAILABLE,
});
const isUnavailable = (error: Failure['error']): boolean => !['invalid', 'conflict', 'not_found'].includes(error);

/**
 * A registration as the person at the partner sees it: never its work notes or who changed it. The deal it became is
 * core's `dealOfRegistration` (the row's own `dealId`, of the row's own partner type: a `dealId` edited by hand to another
 * partner's deal reads as no deal) and is answered only as `RegistrationDeal` says. The protection and its extension are
 * answered only while that deal is open (owner, 2026-11-27, point 6), by core's `withShownProtection`, the rule the
 * company's row and agents follow too. `options.nextStep` is false for the company's list, where the deal's own row has
 * the next step. `options.mayChange` says whether the reader may change a deal's next step (`mayChangeNextStep`); asked
 * only where the next step shows, and false without it.
 */
export const myRegistrationOf = (
  row: Registration, deals: readonly Deal[], options: { nextStep: boolean; mayChange?: (deal: Deal) => boolean; stamp?: boolean },
): MyRegistration => {
  const found = dealOfRegistration(row, deals);
  const shown = found?.status === 'open' && options.nextStep;
  const deal: RegistrationDeal | null = found
    ? {
      id: found.id, status: found.status, stage: openStage(found), closedOn: found.closedOn,
      nextStep: shown ? found.nextStep : null,
      mayChangeNextStep: shown && (options.mayChange?.(found) ?? false),
    }
    : null;
  const { protectedUntil, extendedOn } = withShownProtection(row, deals);
  return {
    id: row.id, partnerId: row.partnerId, customer: row.customer, customerWebsite: row.customerWebsite, name: row.name, value: row.value,
    registeredOn: row.registeredOn, answerBy: row.answerBy, state: row.state, protectedUntil, extended: extendedOn !== null,
    reason: row.reason, note: row.note, deal,
    ...(options.stamp ? { updatedAt: row.state === 'waiting' ? row.updatedAt : null } : {}),
  };
};

/**
 * What the person's page shows: the company's rules and currency (their defaults without a Company facts file, which is
 * never made here), every partner type of their company, and their own registrations. Reads record no event.
 */
export async function readMyRegistrations(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<PartnerPage>> {
  if (!readInput.safeParse(input).success) return invalid();
  const who = await standing(deps, actor, 'registrations.mine');
  if (!who.ok) return who;
  const { entry, book, person, partnerName } = who.standing;
  const mine = book.partners.filter((p) => p.accountId === person.accountId);
  const facts = factsRules(deps, who.standing.named.companyId, (found) => found.ownerUserId === entry.ownerUserId);
  const deals = await deps.directory.dealBook(who.standing.named.companyId);
  let rows: Registration[] = [];
  // Without a Deals file there are no rows, so no deal is looked for.
  let dealsOf: Deal[] = [];
  if (deals) {
    // A file the person can't use is unavailable, as for a write, also when the store refuses it: `forbidden` always means
    // their access is gone.
    if (deals.ownerUserId !== entry.ownerUserId) return unavailable();
    const read = await deps.dealBooks.read({ fileId: deals.fileId });
    if (!read.ok) return isUnavailable(read.error) ? unavailable(read.error) : fromStore(read);
    // Their own rows of their own company's partner types: a type removed from Partners takes its registrations out of view.
    dealsOf = read.snapshot.value.deals;
    rows = read.snapshot.value.registrations.filter((r) => r.registeredById === person.id && mine.some((p) => p.id === r.partnerId));
  }
  const { rules, currency } = await facts;
  // Change beside the next step of their own registration's deal: the rule the write checks, with the deal's own type.
  const mayChange = (deal: Deal) => {
    const type = mine.find((p) => p.id === deal.partnerId);
    return type !== undefined && mayChangeNextStep(deal, person.id, type);
  };
  return ok({
    personName: person.name, partnerName, rules: { protect: rules.protect, extend: rules.extend, answer: rules.answer }, currency,
    timeZone: await ownerTimeZone(deps, entry.ownerUserId), now: deps.clock(),
    partnerTypes: mine.map((p) => ({ partnerId: p.id, partnerType: p.partnerType, block: registerBlock(p) })),
    registrations: [...rows].sort((a, b) => b.registeredAt.localeCompare(a.registeredAt))
      .map((r) => myRegistrationOf(r, dealsOf, { nextStep: true, mayChange, stamp: true })),
  });
}

/**
 * Registers a deal for a signed, running partner type of the person's company. The registration is written into the
 * company's Deals file through the store (which refuses the same person's second registration of a customer that waits,
 * or was accepted while its deal is open, with the date of the first), and the event holds its id only. The link's row is read again right
 * before the write: a request already past the session check must not write after a Turn off (ruling 2).
 */
export async function submitRegistration(
  deps: Deps, actor: Actor, input: unknown, meta: { ip: string | null },
): Promise<CommandResult<{ registration: MyRegistration }>> {
  const parsed = submitInput.safeParse(input);
  if (!parsed.success) return invalid();
  const who = await standing(deps, actor, 'registrations.submit');
  if (!who.ok) return who;
  const { entry, book, person, named } = who.standing;
  const { partnerId, customer, customerWebsite, workDone, name, value } = parsed.data;

  const { perLink, perIp, windowMs } = REGISTRATION_LIMITS;
  const within = await withinLimits(deps.rateLimits, [
    { key: `registration:link:${named.linkId}`, limit: perLink },
    { key: `registration:ip:${hashToken(meta.ip ?? 'unknown')}`, limit: perIp },
  ], windowMs, Date.parse(deps.clock()));
  if (!within) return { ok: false, error: 'invalid', message: COPY.REGISTER_LIMITED };

  const partner = book.partners.find((p) => p.id === partnerId && p.accountId === person.accountId);
  if (!partner) return refused('partnerId', COPY.PARTNER_GONE);
  const block = registerBlock(partner);
  if (block !== null) return refused('partnerId', block === 'notSigned' ? COPY.REGISTER_NOT_SIGNED : COPY.REGISTER_ENDED);

  const deals = await deps.directory.dealBook(named.companyId);
  if (!deals || deals.ownerUserId !== entry.ownerUserId) return unavailable();
  const { rules } = await factsRules(deps, named.companyId, (found) => found.ownerUserId === entry.ownerUserId);
  const registeredOn = await ownerToday(deps, entry.ownerUserId);
  const change: RegistrationChange = {
    kind: 'register', registeredOn, answerHours: rules.answer,
    values: {
      partnerId, registeredById: person.id, customer, customerWebsite, workDone,
      ...(name !== undefined ? { name } : {}), ...(value !== undefined ? { value } : {}),
    },
  };

  if (!(await liveLink(deps, named, 'registerDeals'))) return FORBIDDEN;
  const out = await deps.dealBooks.apply({ fileId: deals.fileId }, change, { now: deps.clock(), actor: actorLabel(named) });
  if (!out.ok) return isUnavailable(out.error) ? unavailable(out.error) : fromStore(out);
  const row = out.entityId === null ? undefined : out.snapshot.value.registrations.find((r) => r.id === out.entityId);
  // A register always names the row it made.
  if (!row) throw new Error('registration_without_id');
  await record(deps, named, 'registrations.submit', deals.fileId, [row.id]);
  // A new registration waits, so it has no deal; the book's deals are passed all the same, as every other caller does.
  return ok({ registration: myRegistrationOf(row, out.snapshot.value.deals, { nextStep: true, stamp: true }) });
}

/**
 * The person takes back their own registration while it waits for an answer (owner, 2026-11-29): its row leaves the
 * Deals file, as a removed one does, and the event holds its id only. Core refuses a row that is not theirs (gone), one
 * answered meanwhile (`COPY.REGISTRATION_ANSWERED`) and one changed since the person's page read it (conflict). The
 * link's row is read again right before the write, as registering does.
 */
export async function withdrawRegistration(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<null>> {
  const parsed = withdrawInput.safeParse(input);
  if (!parsed.success) return invalid();
  const who = await standing(deps, actor, 'registrations.withdraw');
  if (!who.ok) return who;
  const { entry, person, named } = who.standing;
  const deals = await deps.directory.dealBook(named.companyId);
  if (!deals || deals.ownerUserId !== entry.ownerUserId) return unavailable();
  if (!(await liveLink(deps, named, 'registerDeals'))) return FORBIDDEN;
  const change: RegistrationChange = {
    kind: 'withdraw', id: parsed.data.id, expectedUpdatedAt: parsed.data.expectedUpdatedAt as IsoDateTime | null, registeredById: person.id,
  };
  const out = await deps.dealBooks.apply({ fileId: deals.fileId }, change, { now: deps.clock(), actor: actorLabel(named) });
  if (!out.ok) return isUnavailable(out.error) ? unavailable(out.error) : fromStore(out);
  await record(deps, named, 'registrations.withdraw', deals.fileId, [parsed.data.id]);
  return ok(null);
}
