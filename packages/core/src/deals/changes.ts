// The deals' changes: add, update and delete one deal, alone or in a batch, and the next step the deal's owner at the
// partner sets from their own page. A deal's stage and the day it got there follow the rules here, beside its status,
// and so does its lead for that stage. A partner type's deal-flow agreement is set in deal-flow.ts.
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import { newId } from '../ids';
import type { IsoDateTime } from '../partners/types';
import { applyBatch, type BatchResult } from '../shared/batch';
import type { ApplyFailure, ApplyOutcome } from '../shared/outcome';
import { toFieldErrors } from '../shared/schemas';
import type { ChangeStamp } from '../shared/stamp';
import { applyCrmRowChange, type CrmRowChange } from './crm-rows';
import { applyDealFlowChange, type DealFlowChange } from './deal-flow';
import { DEAL_MANAGED, dealSchema } from './schemas';
import { applyRegistrationChange, type RegistrationChange } from './registrations';
import { openStage } from './stages';
import { DEAL_STAGES, type Deal, type DealBook } from './types';

/**
 * `crmOff` on an update or a delete: no CRM is connected (none, disconnected, or not matched yet), so a deal from the
 * CRM is changed or removed as a deal Desk holds; it keeps its CRM id. Without it, the CRM holds that deal's fields, and
 * `crmName` is the connected CRM's name, which its refusals say ("Change this in HubSpot."); Twenty when not given.
 */
export type DealChange =
  | { kind: 'add'; values: Record<string, unknown> }
  | { kind: 'update'; id: string; patch: Record<string, unknown>; expectedUpdatedAt?: IsoDateTime | null; crmOff?: true; crmName?: string }
  | { kind: 'delete'; id: string; crmOff?: true; crmName?: string }
  /**
   * The deal's owner at the partner changes its next step from their own page (joint pipeline, decision 12): only a deal
   * of `partnerIds` (their company's partner types) whose partner's owner is `partnerOwnerId`, while it is open, and only
   * while its next step is still `expectedNextStep`. Nothing else of the deal changes.
   */
  | { kind: 'setNextStep'; id: string; nextStep: string; expectedNextStep: string; partnerOwnerId: string; partnerIds: readonly string[] }
  /**
   * The CRM sync sets a deal: without an `id` it adds one (brought by not set yet, no next step, no lead, no partner
   * owner), or, with `restore`, gives a deal back the Desk id and Desk-only fields it had before it left the list; with
   * an `id` it overwrites only what the CRM holds and keeps the deal's Desk-only fields. The stage and its day are taken
   * as the CRM says; of `update`'s rules only the lead's applies: a lead holds for the stage it was set at.
   */
  | { kind: 'crmSet'; id?: string; values: CrmDealValues; restore?: CrmKeptFields }
  /** The CRM sync removes a deal that left the CRM (its partner cleared, or deleted there): only a deal with a CRM ID. */
  | { kind: 'crmRemove'; id: string }
  /**
   * A person links an open deal Desk holds to the CRM deal `crmId` (made or found there): once, and only to a CRM deal no
   * other deal shows.
   */
  | { kind: 'crmLink'; id: string; crmId: string };

/**
 * The fields of a deal a connected CRM holds: Desk shows them and the sync writes them, a screen never changes them
 * on a deal from the CRM while it is connected (`crmOff`). The CRM id and the day of the stage come with them
 * (`CrmDealValues`).
 */
export const CRM_HELD_FIELDS = ['customer', 'customerWebsite', 'name', 'value', 'status', 'stage', 'closedOn', 'ourOwner'] as const;

/** What the sync sets on a deal from the CRM: the CRM-held fields, the CRM id, the day of its stage and its partner type. */
export type CrmDealValues = Pick<
  Deal, 'partnerId' | 'crmId' | 'customer' | 'customerWebsite' | 'name' | 'value' | 'status' | 'stage' | 'stageSince' | 'closedOn' | 'ourOwner'
>;

/**
 * What a CRM deal gets back when it returns to the list under the partner type it had (a `kept` row, read-plan.ts):
 * its Desk id, unless another deal has it now, and its Desk-only fields, the lead already judged for its stage.
 */
export type CrmKeptFields = Pick<Deal, 'id' | 'broughtBy' | 'lead' | 'partnerOwnerId' | 'nextStep'>;

/** Why the partner's owner may not change a deal's next step: it isn't theirs, or it is won or lost. */
export type PartnerNextStepBlock = 'notYours' | 'closed';

/**
 * Why the person `partnerOwnerId` at the partner may not change this deal's next step, or null: they may. Not theirs
 * comes first, so a closed deal of someone else reads as not theirs. The rule a write checks on the file as it saves,
 * and the one the person's page reads for its Change button (with the partner type running, in the commands).
 */
export function partnerNextStepBlock(deal: Pick<Deal, 'partnerOwnerId' | 'status'>, partnerOwnerId: string): PartnerNextStepBlock | null {
  if (deal.partnerOwnerId !== partnerOwnerId) return 'notYours';
  return deal.status === 'open' ? null : 'closed';
}

/** What the Deals file takes: a deal's change, a registration's, a partner type's deal-flow agreement, or a CRM row's. */
export type DealBookChange = DealChange | RegistrationChange | DealFlowChange | CrmRowChange;

export const DEAL_COLLECTION = { deal: 'deals', registration: 'registrations', dealFlow: 'dealFlows', crmRow: 'crm' } as const;

export type DealBatchOutcome = BatchResult<DealBook>;

const GONE: ApplyFailure = { ok: false, error: 'not_found', message: COPY.GONE };
const CONFLICT: ApplyFailure = { ok: false, error: 'conflict', message: COPY.CONFLICT };
/** A deal stays with the partner it was added to. */
const PARTNER_FIXED: ApplyFailure = {
  ok: false, error: 'invalid', message: COPY.DEAL_PARTNER_FIXED, fieldErrors: { partnerId: COPY.DEAL_PARTNER_FIXED },
};
/**
 * [builder's call] A deal's stage is moved, never emptied (ruled after the review of the stages' first task): an update's
 * stage is one of the four. A deal at no stage is only an old row or a cell the codec could not read, and reads as the
 * first. Costs if wrong: one refusal.
 */
const STAGE_PICK: ApplyFailure = { ok: false, error: 'invalid', message: COPY.DEAL_STAGE_PICK, fieldErrors: { stage: COPY.DEAL_STAGE_PICK } };
/**
 * A lead named for a deal that is won or lost after the change (plan decision 13, pre-flight finding 15): a closed deal
 * shows none. Judged on the patch, never on the row as saved, so a lead typed by hand on a won row locks nothing.
 */
const LEAD_CLOSED: ApplyFailure = { ok: false, error: 'invalid', message: COPY.DEAL_LEAD_CLOSED, fieldErrors: { lead: COPY.DEAL_LEAD_CLOSED } };
/** The partner's owner's change refused, in the words their page shows: not at a field, since the deal itself is the cause. */
const NEXT_STEP_BLOCKED: Readonly<Record<PartnerNextStepBlock, ApplyFailure>> = {
  notYours: { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_YOURS },
  closed: { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_CLOSED },
};

/** What a new deal starts with. */
const DEFAULTS = {
  partnerId: '', customer: '', customerWebsite: '', name: '', value: null, status: 'open', closedOn: null, broughtBy: 'partner',
  ourOwner: '', partnerOwnerId: null, nextStep: '', crmId: null,
} as const;

/**
 * The refusals of a deal the connected CRM holds, in its name: the change's `crmName`, else Twenty's (core doesn't know
 * which CRM a deal came from; the commands name the one connected).
 */
const crmRemoveRefusal = (crm: string): ApplyFailure => ({ ok: false, error: 'invalid', message: COPY.CRM_REMOVE_THERE(crm) });
/** `crmRemove` of a deal Desk made itself: only a person removes that. */
const CRM_REMOVE_ONLY: ApplyFailure = { ok: false, error: 'invalid', message: COPY.FIX_FIELDS };
/**
 * `crmLink` of a deal won or lost meanwhile (final review, A-M2): history, never linked, in the words the command uses
 * for one it reads closed.
 */
const LINK_CLOSED: ApplyFailure = { ok: false, error: 'invalid', message: COPY.REGISTRATION_ONTO_CLOSED };
/** A CRM-held field of a deal from the CRM, named in a patch: refused at the first such field, in the CRM's name. */
const crmHeldBlock = (patch: Record<string, unknown>, crm: string): ApplyFailure | null => {
  const field = CRM_HELD_FIELDS.find((key) => key in patch);
  const message = COPY.CRM_HELD(crm);
  return field === undefined ? null : { ok: false, error: 'invalid', message, fieldErrors: { [field]: message } };
};

function omitKeys(values: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const copy = { ...values };
  for (const key of keys) delete copy[key];
  return copy;
}

/** Validates `row` and puts it in place of deal `index` (or at the end when index is -1). */
function write(book: DealBook, index: number, row: Record<string, unknown>): ApplyOutcome<DealBook> {
  const result = dealSchema.safeParse(row);
  if (!result.success) {
    return { ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: toFieldErrors(result.error) };
  }
  const deals = book.deals.slice();
  if (index === -1) deals.push(result.data);
  else deals[index] = result.data;
  return { ok: true, value: { ...book, deals }, entityId: result.data.id };
}

export function applyDealChange(book: DealBook, change: DealBookChange, stamp: ChangeStamp): ApplyOutcome<DealBook> {
  switch (change.kind) {
    case 'register':
    case 'accept':
    case 'decline':
    case 'extend':
    case 'deleteRegistration':
    case 'withdraw':
      return applyRegistrationChange(book, change, stamp);

    case 'setFlow':
      return applyDealFlowChange(book, change, stamp);

    case 'crmPut':
    case 'crmDrop':
      return applyCrmRowChange(book, change, stamp);

    case 'crmSet': {
      const values = { ...change.values };
      if (change.id === undefined) {
        // The conflict check of a read: a deal the file already shows for this CRM deal was added by another read since
        // this one read the file. Refused, so the reader reads the file again; one CRM deal is never two rows.
        if (values.crmId !== null && book.deals.some((deal) => deal.crmId === values.crmId)) return CONFLICT;
        const back = change.restore;
        // Its old Desk id when no other deal has it now, so a held review's line and an event still point to it.
        const id = back !== undefined && !book.deals.some((deal) => deal.id === back.id) ? back.id : (stamp.newId ?? newId)('deal');
        return write(book, -1, {
          ...DEFAULTS, ...values, id, broughtBy: back?.broughtBy ?? 'unset', nextStep: back?.nextStep ?? '',
          lead: values.status === 'open' ? back?.lead ?? null : null, partnerOwnerId: back?.partnerOwnerId ?? null, updatedAt: stamp.now, updatedBy: stamp.actor,
        });
      }
      const index = book.deals.findIndex((deal) => deal.id === change.id);
      if (index === -1) return GONE;
      const current = book.deals[index]!;
      // The deal stays with its partner type; every other value is the CRM's. Its lead follows the rule of an update: a
      // move, Won, Lost or reopening in the CRM clears the lead set for the stage it had (final review, A3).
      const row: Record<string, unknown> = { ...current, ...omitKeys(values, ['partnerId']), id: current.id, updatedAt: stamp.now, updatedBy: stamp.actor };
      row.lead = leadFor(current, row, {});
      return write(book, index, row);
    }

    case 'add': {
      const id = (stamp.newId ?? newId)('deal');
      // [builder's call] A new deal starts at the first stage, since the stamp's day, whatever stage it was given (a
      // pasted one included), won or lost too. Costs if wrong: one key taken from the values.
      // [builder's call] (plan decision 13) It starts as agreed, too: a lead it was given is dropped, as its stage is.
      // Costs if wrong: a pasted lead is lost.
      const values = omitKeys(change.values, [...DEAL_MANAGED, 'stage', 'lead']);
      const row: Record<string, unknown> = {
        ...DEFAULTS, ...values, id, stage: 'registered', stageSince: dayOf(stamp), lead: null, crmId: null, updatedAt: stamp.now, updatedBy: stamp.actor,
      };
      row.closedOn = closedOnFor(row, stamp);
      return write(book, -1, row);
    }

    case 'update': {
      const index = book.deals.findIndex((deal) => deal.id === change.id);
      if (index === -1) return GONE;
      const current = book.deals[index]!;
      if (change.expectedUpdatedAt !== undefined && current.updatedAt !== change.expectedUpdatedAt) return CONFLICT;
      if ('partnerId' in change.patch) return PARTNER_FIXED;
      const held = current.crmId !== null && change.crmOff !== true ? crmHeldBlock(change.patch, change.crmName ?? CRM_NAMES.twenty) : null;
      if (held !== null) return held;
      const patch = omitKeys(change.patch, DEAL_MANAGED);
      // Checked before anything else of the patch, so a refused stage never opens, closes or dates the deal.
      if (patch.stage !== undefined && !(DEAL_STAGES as readonly unknown[]).includes(patch.stage)) return STAGE_PICK;
      const row: Record<string, unknown> = { ...current, ...patch, id: current.id, updatedAt: stamp.now, updatedBy: stamp.actor };
      // [builder's call] A stage sent without a status opens a won or lost deal at that stage, as the row's Stage control
      // does. Costs if wrong: one rule.
      const reopened = patch.stage !== undefined && patch.status === undefined && current.status !== 'open';
      if (reopened) row.status = 'open';
      // [builder's call] Moving to won or lost without a date sets today's date; going back to open clears it.
      // A date sent with the patch is kept. An update that leaves the status alone keeps the date it had.
      row.closedOn = 'closedOn' in patch || patch.status !== undefined || reopened ? closedOnFor(row, stamp) : current.closedOn;
      row.stageSince = stageSinceFor(current, row, stamp);
      if (patch.lead !== undefined && patch.lead !== null && (row.status === 'won' || row.status === 'lost')) return LEAD_CLOSED;
      row.lead = leadFor(current, row, patch);
      return write(book, index, row);
    }

    case 'delete': {
      const found = book.deals.find((deal) => deal.id === change.id);
      if (!found) return GONE;
      // A deal from the connected CRM is removed there, or by clearing its partner there; a read removes it here
      // (`crmRemove`). With no CRM connected, it goes as a deal Desk holds.
      if (found.crmId !== null && change.crmOff !== true) return crmRemoveRefusal(change.crmName ?? CRM_NAMES.twenty);
      return { ok: true, value: { ...book, deals: book.deals.filter((deal) => deal.id !== change.id) }, entityId: null };
    }

    case 'crmRemove': {
      const found = book.deals.find((deal) => deal.id === change.id);
      if (!found) return GONE;
      if (found.crmId === null) return CRM_REMOVE_ONLY;
      return { ok: true, value: { ...book, deals: book.deals.filter((deal) => deal.id !== change.id) }, entityId: null };
    }

    case 'crmLink': {
      const index = book.deals.findIndex((deal) => deal.id === change.id);
      if (index === -1) return GONE;
      const current = book.deals[index]!;
      // It shows a CRM deal already: linked or created in another tab since the person looked (final review, A-M1).
      if (current.crmId !== null) return CONFLICT;
      if (current.status !== 'open') return LINK_CLOSED;
      // Another deal shows that CRM deal already (a read brought it meanwhile): one CRM deal is never two rows.
      if (book.deals.some((deal) => deal.crmId === change.crmId)) return CONFLICT;
      return write(book, index, { ...current, crmId: change.crmId, updatedAt: stamp.now, updatedBy: stamp.actor });
    }

    case 'setNextStep': {
      // Found by its id among the partner types of the person's company only: another company's deal is not there.
      const index = book.deals.findIndex((deal) => deal.id === change.id && change.partnerIds.includes(deal.partnerId));
      if (index === -1) return GONE;
      const current = book.deals[index]!;
      const block = partnerNextStepBlock(current, change.partnerOwnerId);
      if (block !== null) return NEXT_STEP_BLOCKED[block];
      // [builder's call] (plan decision 12) The conflict is judged on the text itself, as the file has it now: a stage
      // moved meanwhile is no conflict. Costs if wrong: an expectedUpdatedAt, which would show the person the row's time.
      if (current.nextStep !== change.expectedNextStep) return CONFLICT;
      return write(book, index, { ...current, nextStep: change.nextStep.trim(), updatedAt: stamp.now, updatedBy: stamp.actor });
    }
  }
}

/** The stamp's day, as a deal's Closed on and the day of its stage are set. */
const dayOf = (stamp: ChangeStamp) => stamp.now.slice(0, 10);

/** The close date a row should have: none while open, the given one, or else the stamp's day, once won or lost. */
function closedOnFor(row: Record<string, unknown>, stamp: ChangeStamp): unknown {
  if (row.status === 'open') return null;
  if (row.status === 'won' || row.status === 'lost') return row.closedOn ?? dayOf(stamp);
  return row.closedOn; // An unknown status fails validation.
}

/**
 * The day an updated deal got to its stage: the stamp's day when the deal is open after the change and either was won
 * or lost before it or its stage changed; else the day it had. So a deal closed keeps its stage and day, unshown, and
 * one opened again returns to that stage since the day it opened; a deal saved before stages keeps no day until a stage
 * is picked.
 */
function stageSinceFor(current: Deal, row: Record<string, unknown>, stamp: ChangeStamp): unknown {
  if (row.status !== 'open') return current.stageSince;
  return current.status !== 'open' || row.stage !== current.stage ? dayOf(stamp) : current.stageSince;
}

/**
 * An updated deal's lead (plan decision 13): the one the patch names; else none once the stage it shows changes (a
 * move, Won, Lost or reopening: the deal follows the agreement again, the spec's rule); else the one it had. A deal at
 * no stage shows Registered, so picking Registered for it is no move.
 */
function leadFor(current: Deal, row: Record<string, unknown>, patch: Record<string, unknown>): unknown {
  if (patch.lead !== undefined) return patch.lead;
  const shown = openStage({ status: row.status as Deal['status'], stage: row.stage as Deal['stage'] });
  return shown === openStage(current) ? current.lead : null;
}

/** Rewrites the id a change targets when `ids` replaces it. A deal's provisional id is only its own. */
export function remapDealChange<C extends DealBookChange>(change: C, ids: Record<string, string>): C {
  // Only a deal's update and delete name a deal that a batch may have added under a provisional id. A next step set from
  // the partner's page names a deal already in the file, and comes alone; an agreement names a partner type, not a deal.
  if (change.kind !== 'update' && change.kind !== 'delete') return change;
  return { ...change, id: ids[change.id] ?? change.id };
}

/**
 * Applies `changes` in order, all or nothing. An add may carry a provisional `values.id`; its deal gets the id `idFor`
 * gives (by default a new one from the stamp) and later changes that name the provisional id follow it.
 */
export function applyDealChanges(
  book: DealBook, changes: DealBookChange[], stamp: ChangeStamp,
  idFor: (kind: string, provisional: string) => string = () => (stamp.newId ?? newId)('deal'),
): DealBatchOutcome {
  return applyBatch(book, changes, stamp, {
    apply: applyDealChange,
    remap: remapDealChange,
    provisionalOf: (change) =>
      change.kind === 'add' && typeof change.values.id === 'string' ? { provisional: change.values.id, entity: 'deal' } : null,
    hasId: (b, id) => b.deals.some((deal: Deal) => deal.id === id),
    idFor,
  });
}
