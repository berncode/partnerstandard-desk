// The page of a person at the partner (`/p`): what it shows (the company's registration rules, the person's own
// registrations) and registering a deal. Every command here is the person's own: it reads the People row and the address
// hash itself on every call (decision 18), so a hand edit of the sheet ends access before the sweep runs, and a person
// sees only their own registrations of their own company: never a deal id, never who changed a row, never another
// person's row. Nothing of a registration is kept in our database or logged; it lives in the company's Deals file.
import {
  registerBlock, type Currency, type DeclineReason, type IsoDate, type IsoDateTime, type PartnerBook, type Person, type RegisterBlock,
  type Registration, type RegistrationChange, type RegistrationRules, type RegistrationState,
} from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { PartnerType } from '@partner-desk/method';
import { z } from 'zod';
import { can, type CommandName } from './access';
import { actorLabel, type Actor, type PartnerPersonActor } from './actor';
import type { Deps } from './deps';
import { withinLimits } from './link-times';
import { emailHash } from './map-links';
import { ownerTimeZone, ownerToday } from './map-shared';
import { FORBIDDEN, fromStore, invalid, ok, record, type CommandResult, type Failure } from './result';
import { hashToken } from './share-tokens';
import { factsRules, refused } from './shared';

/** [builder's call] Ten registrations per link and thirty per IP an hour. Costs if wrong: two constants. */
export const REGISTRATION_LIMITS = { perLink: 10, perIp: 30, windowMs: 3_600_000 } as const;

/** What the person sees of one of their registrations: never its deal id or who changed it. */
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
  protectedUntil: IsoDate | null;
  extended: boolean;
  reason: DeclineReason | null;
  note: string;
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
/** Lengths and the rest are core's to judge, with its own messages; these only keep a hostile body small. */
const submitInput = z.object({
  partnerId: z.string().min(1).max(64), customer: z.string().max(1000), customerWebsite: z.string().max(1000),
  name: z.string().max(1000).optional(), value: z.number().nullable().optional(), workDone: z.string().max(5000),
}).strict();

/** The person the actor is, as the company's files have them right now. */
interface Standing {
  entry: { fileId: string; ownerUserId: string };
  book: PartnerBook;
  person: Person;
  partnerName: string;
  /** The actor as the write must stamp it: the person's name comes from People, never from the session. */
  named: PartnerPersonActor;
}

/**
 * Checks the actor against the company's files, on every call: the Partners file is the actor's owner's, the person is
 * still in People, still of the account the actor was made for, their address still hashes as the link's, and the link
 * is still on with the tick Register deals. A person gone, moved or changed is `forbidden`: the screen ends the session.
 * `can` runs last, with the account the file says (never the actor's own claim) and the ticks both the session and the
 * link's row hold.
 */
async function standing(deps: Deps, actor: Actor, command: CommandName): Promise<{ ok: true; standing: Standing } | Failure> {
  if (actor.kind !== 'partnerPerson') return FORBIDDEN;
  const entry = await deps.directory.partnerBook(actor.companyId);
  if (!entry || entry.ownerUserId !== actor.userId) return FORBIDDEN;
  const read = await deps.partnerBooks.read({ fileId: entry.fileId });
  if (!read.ok) return fromStore(read);
  const book = read.snapshot.value;
  const person = book.people.find((p) => p.id === actor.personId);
  if (!person) return FORBIDDEN;
  const account = book.accounts.find((a) => a.id === person.accountId);
  const link = await liveRegisterLink(deps, actor);
  if (!account || !link || emailHash(person.email ?? '') !== link.emailHash) return FORBIDDEN;
  const named: PartnerPersonActor = { ...actor, name: person.name };
  if (!can(named, command, { ownerUserId: entry.ownerUserId, accountId: person.accountId })) return FORBIDDEN;
  return { ok: true, standing: { entry, book, person, partnerName: account.company, named } };
}

/** The actor's link row as it is now, when it is on and ticks Register deals; else null. */
async function liveRegisterLink(deps: Deps, actor: PartnerPersonActor) {
  const link = await deps.partnerLinks.get(actor.linkId);
  const live = link && link.turnedOffAt === null && link.personId === actor.personId && link.access.includes('registerDeals');
  return live ? link : null;
}

/** A Deals file that can't be used: not there, or its Google access broken. Said the same way, whatever the cause. */
const unavailable = (error: Failure['error'] = 'file_not_found'): Failure => ({ ok: false, error, message: COPY.REGISTER_UNAVAILABLE });
const isUnavailable = (error: Failure['error']): boolean => !['invalid', 'conflict', 'not_found', 'forbidden'].includes(error);

const viewOf = (row: Registration): MyRegistration => ({
  id: row.id, partnerId: row.partnerId, customer: row.customer, customerWebsite: row.customerWebsite, name: row.name, value: row.value,
  registeredOn: row.registeredOn, answerBy: row.answerBy, state: row.state, protectedUntil: row.protectedUntil, extended: row.extendedOn !== null,
  reason: row.reason, note: row.note,
});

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
  if (deals) {
    // A file the person can't use is unavailable, as for a write: `forbidden` always means their access is gone.
    if (deals.ownerUserId !== entry.ownerUserId) return unavailable();
    const read = await deps.dealBooks.read({ fileId: deals.fileId });
    if (!read.ok) return fromStore(read);
    // Their own rows of their own company's partner types: a type removed from Partners takes its registrations out of view.
    rows = read.snapshot.value.registrations.filter((r) => r.registeredById === person.id && mine.some((p) => p.id === r.partnerId));
  }
  const { rules, currency } = await facts;
  return ok({
    personName: person.name, partnerName, rules: { protect: rules.protect, extend: rules.extend, answer: rules.answer }, currency, timeZone: await ownerTimeZone(deps, entry.ownerUserId), now: deps.clock(),
    partnerTypes: mine.map((p) => ({ partnerId: p.id, partnerType: p.partnerType, block: registerBlock(p) })),
    registrations: [...rows].sort((a, b) => b.registeredAt.localeCompare(a.registeredAt)).map(viewOf),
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

  if (!(await liveRegisterLink(deps, named))) return FORBIDDEN;
  const out = await deps.dealBooks.apply({ fileId: deals.fileId }, change, { now: deps.clock(), actor: actorLabel(named) });
  if (!out.ok) return isUnavailable(out.error) ? unavailable(out.error) : fromStore(out);
  const row = out.entityId === null ? undefined : out.snapshot.value.registrations.find((r) => r.id === out.entityId);
  // A register always names the row it made.
  if (!row) throw new Error('registration_without_id');
  await record(deps, named, 'registrations.submit', deals.fileId, [row.id]);
  return ok({ registration: viewOf(row) });
}
