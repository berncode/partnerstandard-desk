// A registration: a person at a partner says "I am working on this customer", and the company accepts or declines.
// The rules of the Registrations tab of the Deals file. Pure: the commands layer reads the file and the Company facts.
import { z } from 'zod';
import { COPY } from '@partner-desk/copy';
import { newId } from '../ids';
import type { IsoDate, IsoDateTime } from '../partners/types';
import { addDays } from '../maps/dates';
import type { Rules } from '../programs/types';
import type { ApplyFailure, ApplyOutcome } from '../shared/outcome';
import { dayLabel } from '../shared/day';
import { idSchema, isoDateSchema, toFieldErrors, updatedAtSchema, updatedBySchema } from '../shared/schemas';
import type { ChangeStamp } from '../shared/stamp';
import { domainOf } from '../website';
import { keptFor } from './kept';
import { earlierRegistration } from './registration-views';
import { DEAL_CUSTOMER_MAX, DEAL_NAME_MAX, DEAL_WEBSITE_MAX, dealSchema } from './schemas';
import type { Deal, DealBook } from './types';

export const REGISTRATION_STATES = ['waiting', 'accepted', 'declined'] as const;
export type RegistrationState = (typeof REGISTRATION_STATES)[number];
/** The three reasons Company facts publishes (COPY.FACTS_TURN_DOWN), in its order. */
export const DECLINE_REASONS = ['known', 'details', 'further'] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];
/** [builder's call] "One or two lines" of what the person has done so far. Costs if wrong: one constant. */
export const REGISTRATION_WORK_MAX = 500;
/** As a deal's next step. */
export const REGISTRATION_NOTE_MAX = 300;

export interface Registration {
  /** 'dr_' + 6 characters. */
  id: string;
  /** A Partners row (one partner type) of the person's company. Fixed. */
  partnerId: string;
  /** A People id: the signed-in person. Fixed. */
  registeredById: string;
  customer: string;
  /** Required here, must have a domain. */
  customerWebsite: string;
  /** The field "Deal": '' when none. */
  name: string;
  value: number | null;
  /** "What you have done so far". */
  workDone: string;
  registeredAt: IsoDateTime;
  /** The owner's date when it came in: protection counts from it. */
  registeredOn: IsoDate;
  answerBy: IsoDateTime;
  state: RegistrationState;
  answeredOn: IsoDate | null;
  reason: DeclineReason | null;
  note: string;
  protectedUntil: IsoDate | null;
  extendedOn: IsoDate | null;
  /** The deal it became: a Deals row of this file. */
  dealId: string | null;
  updatedAt: IsoDateTime | null;
  updatedBy: string;
}

export type RegistrationChange =
  | { kind: 'register'; values: Record<string, unknown>; registeredOn: IsoDate; answerHours: number }
  /**
   * Accepts a waiting registration and adds its deal, which shows the CRM deal `crmId` when one is given (Desk made it,
   * or linked it, in the CRM just now; one off the list gets back what its kept row holds for the registration's partner
   * type). With `ontoDealId` it adds none: the registration is accepted onto that deal of the list, the CRM deal it was
   * linked to. Never both.
   */
  | {
    kind: 'accept'; id: string; expectedUpdatedAt: IsoDateTime | null; today: IsoDate; protectDays: number; partnerOwnerId: string | null;
    crmId?: string; ontoDealId?: string;
  }
  | { kind: 'decline'; id: string; expectedUpdatedAt: IsoDateTime | null; today: IsoDate; reason: unknown; note: unknown }
  | { kind: 'extend'; id: string; expectedUpdatedAt: IsoDateTime | null; today: IsoDate; extendDays: number }
  | { kind: 'deleteRegistration'; id: string }
  /** The person who registered it takes back a registration that still waits (plan, Ruling 1): its row goes. */
  | { kind: 'withdraw'; id: string; expectedUpdatedAt: IsoDateTime | null; registeredById: string };

export type RegistrationRules = Pick<Rules, 'protect' | 'extend' | 'answer' | 'conflict'>;
export const DEFAULT_REGISTRATION_RULES: RegistrationRules = { protect: 90, extend: 30, answer: 48, conflict: 'first' };

/** Fields the app sets; a register's values never carry them. */
export const REGISTRATION_MANAGED = [
  'id', 'registeredAt', 'registeredOn', 'answerBy', 'state', 'answeredOn', 'reason', 'note', 'protectedUntil', 'extendedOn', 'dealId',
  'updatedAt', 'updatedBy',
] as const;

const short = (max: number) => z.string().max(max, COPY.DEAL_TOO_LONG(max));

export const registrationSchema = z.object({
  id: idSchema,
  partnerId: z.string(COPY.REQUIRED('Partner')).min(1, COPY.REQUIRED('Partner')),
  registeredById: z.string(COPY.REQUIRED('Registered by')).min(1, COPY.REQUIRED('Registered by')),
  customer: z.string(COPY.REQUIRED('Customer')).trim().min(1, COPY.REQUIRED('Customer')).max(DEAL_CUSTOMER_MAX, COPY.DEAL_TOO_LONG(DEAL_CUSTOMER_MAX)),
  customerWebsite: z.string(COPY.REGISTRATION_WEBSITE).max(DEAL_WEBSITE_MAX, COPY.DEAL_TOO_LONG(DEAL_WEBSITE_MAX))
    .refine((site) => domainOf(site) !== null, COPY.REGISTRATION_WEBSITE),
  name: short(DEAL_NAME_MAX),
  value: z.number(COPY.NOT_NEGATIVE).min(0, COPY.NOT_NEGATIVE).nullable(),
  workDone: z.string(COPY.REQUIRED('What you have done so far')).trim()
    .min(1, COPY.REQUIRED('What you have done so far')).max(REGISTRATION_WORK_MAX, COPY.DEAL_TOO_LONG(REGISTRATION_WORK_MAX)),
  registeredAt: z.string().min(1),
  registeredOn: isoDateSchema,
  answerBy: z.string().min(1),
  state: z.enum(REGISTRATION_STATES),
  answeredOn: isoDateSchema.nullable(),
  reason: z.enum(DECLINE_REASONS).nullable(),
  note: short(REGISTRATION_NOTE_MAX),
  protectedUntil: isoDateSchema.nullable(),
  extendedOn: isoDateSchema.nullable(),
  dealId: idSchema.nullable(),
  updatedAt: updatedAtSchema,
  updatedBy: updatedBySchema,
}) satisfies z.ZodType<Registration>;

const GONE: ApplyFailure = { ok: false, error: 'not_found', message: COPY.GONE };
const CONFLICT: ApplyFailure = { ok: false, error: 'conflict', message: COPY.CONFLICT };
const ANSWERED: ApplyFailure = { ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED };
const invalid = (message: string, fieldErrors?: Record<string, string>): ApplyFailure =>
  fieldErrors ? { ok: false, error: 'invalid', message, fieldErrors } : { ok: false, error: 'invalid', message };

/** What a new registration starts with. */
const DEFAULTS = { name: '', value: null } as const;

function withoutManaged(values: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...values };
  for (const key of REGISTRATION_MANAGED) delete copy[key];
  return copy;
}

/** Validates `row` and puts it in place of registration `index` (or at the end when index is -1); `deals` replaces the deals. */
function write(book: DealBook, index: number, row: Record<string, unknown>, deals: Deal[] = book.deals): ApplyOutcome<DealBook> {
  const result = registrationSchema.safeParse(row);
  if (!result.success) return invalid(COPY.FIX_FIELDS, toFieldErrors(result.error));
  const registrations = book.registrations.slice();
  if (index === -1) registrations.push(result.data);
  else registrations[index] = result.data;
  return { ok: true, value: { ...book, deals, registrations }, entityId: result.data.id };
}

/**
 * Finds a registration that must still wait and match `expectedUpdatedAt`. The state is checked first, so a second
 * answer reads "answered". With `registeredById`, only among that person's own: another person's is not there for them.
 */
function waitingOne(
  book: DealBook, id: string, expectedUpdatedAt: IsoDateTime | null, registeredById?: string,
): { ok: true; index: number; current: Registration } | { ok: false; failure: ApplyFailure } {
  const index = book.registrations.findIndex((row) => row.id === id && (registeredById === undefined || row.registeredById === registeredById));
  if (index === -1) return { ok: false, failure: GONE };
  const current = book.registrations[index]!;
  if (current.state !== 'waiting') return { ok: false, failure: ANSWERED };
  if (current.updatedAt !== expectedUpdatedAt) return { ok: false, failure: CONFLICT };
  return { ok: true, index, current };
}

export function applyRegistrationChange(book: DealBook, change: RegistrationChange, stamp: ChangeStamp): ApplyOutcome<DealBook> {
  switch (change.kind) {
    case 'register': {
      const row: Record<string, unknown> = {
        ...DEFAULTS, ...withoutManaged(change.values),
        id: (stamp.newId ?? newId)('registration'), state: 'waiting', registeredAt: stamp.now, registeredOn: change.registeredOn,
        answerBy: new Date(Date.parse(stamp.now) + change.answerHours * 3_600_000).toISOString(),
        answeredOn: null, reason: null, note: '', protectedUntil: null, extendedOn: null, dealId: null,
        updatedAt: stamp.now, updatedBy: stamp.actor,
      };
      const out = write(book, -1, row);
      if (!out.ok) return out;
      // The check runs on the file as the store read it just before the save.
      const added = out.value.registrations[out.value.registrations.length - 1]!;
      const earlier = earlierRegistration(book, added);
      if (earlier !== null) {
        const day = dayLabel(earlier.registeredOn);
        const message = earlier.state === 'waiting' ? COPY.REGISTER_TWICE(day) : COPY.REGISTER_TWICE_OPEN(day);
        return invalid(message, { customer: message });
      }
      return out;
    }

    case 'accept': {
      if (change.crmId !== undefined && change.ontoDealId !== undefined) return invalid(COPY.FIX_FIELDS);
      const found = waitingOne(book, change.id, change.expectedUpdatedAt);
      if (!found.ok) return found.failure;
      const { current, index } = found;
      const acceptedWith = (dealId: string) => ({
        ...current, state: 'accepted', answeredOn: change.today, protectedUntil: addDays(current.registeredOn, change.protectDays),
        dealId, updatedAt: stamp.now, updatedBy: stamp.actor,
      });
      if (change.ontoDealId !== undefined) {
        const onto = ontoDeal(book, current, change.ontoDealId, change.partnerOwnerId, stamp);
        if (!onto.ok) return onto;
        const out = write(book, index, acceptedWith(change.ontoDealId), onto.deals);
        return out.ok ? { ...out, entityId: change.ontoDealId } : out;
      }
      // [builder's call] As a read's `crmSet` does: a deal the file already shows for this CRM deal came in since the
      // command looked, so it is refused and asked again (the deal then reads as on the list). One CRM deal is never two
      // rows. Costs if wrong: none known.
      if (change.crmId !== undefined && book.deals.some((deal) => deal.crmId === change.crmId)) return CONFLICT;
      // A CRM deal off the list under the registration's partner type (a seller cleared its partner there earlier, ruling
      // F2) comes back as it would on a read: its Desk id (unless another deal has it now) and Desk-only fields from its
      // kept row, which goes, so an earlier registration of it still names it. As onto a deal of the list: the partner
      // brought it when nobody had said, and the accept's person owns it at the partner when nobody did. [builder's
      // call] Its lead only when it was set at Registered, the stage the deal starts at here. Costs if wrong: a lead set
      // at a later stage is lost.
      const back = change.crmId === undefined ? null : keptFor(book.crm, change.crmId, current.partnerId);
      const fields = back?.fields;
      // [builder's call] The deal starts at the first stage since the accept's own day (`today`, the company's), not the
      // stamp's UTC day. Costs if wrong: a day off around midnight.
      const dealRow: Record<string, unknown> = {
        id: fields !== undefined && !book.deals.some((deal) => deal.id === fields.id) ? fields.id : (stamp.newId ?? newId)('deal'),
        partnerId: current.partnerId, customer: current.customer, customerWebsite: current.customerWebsite,
        name: current.name, value: current.value, status: 'open', stage: 'registered', stageSince: change.today, closedOn: null,
        broughtBy: fields === undefined || fields.broughtBy === 'unset' ? 'partner' : fields.broughtBy, ourOwner: '',
        partnerOwnerId: fields?.partnerOwnerId ?? change.partnerOwnerId, nextStep: fields?.nextStep ?? '',
        lead: fields?.leadStage === 'registered' ? fields.lead : null, crmId: change.crmId ?? null,
        updatedAt: stamp.now, updatedBy: stamp.actor,
      };
      const dealResult = dealSchema.safeParse(dealRow);
      if (!dealResult.success) return invalid(COPY.FIX_FIELDS, toFieldErrors(dealResult.error));
      const deal = dealResult.data;
      const out = write(book, index, acceptedWith(deal.id), [...book.deals, deal]);
      if (!out.ok) return out;
      const crm = back === null ? out.value.crm : out.value.crm.filter((row) => row.id !== back.row.id);
      return { ...out, value: { ...out.value, crm }, entityId: deal.id };
    }

    case 'decline': {
      const found = waitingOne(book, change.id, change.expectedUpdatedAt);
      if (!found.ok) return found.failure;
      if (!DECLINE_REASONS.some((reason) => reason === change.reason)) {
        return invalid(COPY.REGISTRATION_REASON, { reason: COPY.REGISTRATION_REASON });
      }
      // [builder's call] A note that is not text counts as no note, as a missing one does. Costs if wrong: one refusal.
      const note = typeof change.note === 'string' ? change.note.trim() : '';
      const row = {
        ...found.current, state: 'declined', reason: change.reason, note, answeredOn: change.today,
        updatedAt: stamp.now, updatedBy: stamp.actor,
      };
      return write(book, found.index, row);
    }

    case 'extend': {
      const index = book.registrations.findIndex((row) => row.id === change.id);
      if (index === -1) return GONE;
      const current = book.registrations[index]!;
      if (current.updatedAt !== change.expectedUpdatedAt) return CONFLICT;
      if (current.state !== 'accepted' || current.protectedUntil === null) return invalid(COPY.REGISTRATION_NOT_ACCEPTED);
      if (current.extendedOn !== null) return invalid(COPY.REGISTRATION_EXTENDED_ONCE);
      const deal = book.deals.find((d) => d.id === current.dealId);
      if (deal === undefined || deal.status !== 'open') return invalid(COPY.REGISTRATION_EXTEND_CLOSED);
      const row = {
        ...current, protectedUntil: addDays(current.protectedUntil, change.extendDays), extendedOn: change.today,
        updatedAt: stamp.now, updatedBy: stamp.actor,
      };
      return write(book, index, row);
    }

    case 'deleteRegistration': {
      if (!book.registrations.some((row) => row.id === change.id)) return GONE;
      return {
        ok: true, value: { ...book, registrations: book.registrations.filter((row) => row.id !== change.id) }, entityId: null,
      };
    }

    case 'withdraw': {
      // [builder's call] Found among the person's own first, so another person's reads as gone, answered or not. Costs
      // if wrong: none known.
      const found = waitingOne(book, change.id, change.expectedUpdatedAt, change.registeredById);
      if (!found.ok) return found.failure;
      return { ok: true, value: { ...book, registrations: book.registrations.filter((_, at) => at !== found.index) }, entityId: null };
    }
  }
}

/**
 * The deals once a registration is accepted onto the deal `dealId` of the list: it must be there, under the
 * registration's partner type, and open. Nobody had said who brought it: the partner did. Nobody owned it at the partner:
 * the accept's person does. Its other fields stay. [builder's call] Saved with the stamp only when one of those two
 * changes, so the deal open in another tab meets no conflict for nothing. Costs if wrong: none known.
 */
function ontoDeal(
  book: DealBook, registration: Registration, dealId: string, partnerOwnerId: string | null, stamp: ChangeStamp,
): { ok: true; deals: Deal[] } | ApplyFailure {
  const at = book.deals.findIndex((deal) => deal.id === dealId);
  if (at === -1) return GONE;
  const deal = book.deals[at]!;
  if (deal.partnerId !== registration.partnerId) return invalid(COPY.REGISTRATION_ONTO_OTHER_TYPE);
  if (deal.status !== 'open') return invalid(COPY.REGISTRATION_ONTO_CLOSED);
  const broughtBy = deal.broughtBy === 'unset' ? 'partner' : deal.broughtBy;
  const owner = deal.partnerOwnerId ?? partnerOwnerId;
  if (broughtBy === deal.broughtBy && owner === deal.partnerOwnerId) return { ok: true, deals: book.deals };
  const result = dealSchema.safeParse({ ...deal, broughtBy, partnerOwnerId: owner, updatedAt: stamp.now, updatedBy: stamp.actor });
  if (!result.success) return invalid(COPY.FIX_FIELDS, toFieldErrors(result.error));
  const deals = book.deals.slice();
  deals[at] = result.data;
  return { ok: true, deals };
}
