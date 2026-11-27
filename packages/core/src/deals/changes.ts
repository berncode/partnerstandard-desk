// The deals' changes: add, update and delete one deal, alone or in a batch.
import { COPY } from '@partner-desk/copy';
import { newId } from '../ids';
import type { IsoDateTime } from '../partners/types';
import { applyBatch, type BatchResult } from '../shared/batch';
import type { ApplyFailure, ApplyOutcome } from '../shared/outcome';
import { toFieldErrors } from '../shared/schemas';
import type { ChangeStamp } from '../shared/stamp';
import { DEAL_MANAGED, dealSchema } from './schemas';
import { applyRegistrationChange, type RegistrationChange } from './registrations';
import type { Deal, DealBook } from './types';

export type DealChange =
  | { kind: 'add'; values: Record<string, unknown> }
  | { kind: 'update'; id: string; patch: Record<string, unknown>; expectedUpdatedAt?: IsoDateTime | null }
  | { kind: 'delete'; id: string };

/** What the Deals file takes: a deal's change or a registration's. */
export type DealBookChange = DealChange | RegistrationChange;

export const DEAL_COLLECTION = { deal: 'deals', registration: 'registrations' } as const;

export type DealBatchOutcome = BatchResult<DealBook>;

const GONE: ApplyFailure = { ok: false, error: 'not_found', message: COPY.GONE };
const CONFLICT: ApplyFailure = { ok: false, error: 'conflict', message: COPY.CONFLICT };
/** A deal stays with the partner it was added to. */
const PARTNER_FIXED: ApplyFailure = {
  ok: false, error: 'invalid', message: COPY.DEAL_PARTNER_FIXED, fieldErrors: { partnerId: COPY.DEAL_PARTNER_FIXED },
};

/** What a new deal starts with. */
const DEFAULTS = {
  partnerId: '', customer: '', customerWebsite: '', name: '', value: null, status: 'open', closedOn: null, broughtBy: 'partner',
  ourOwner: '', partnerOwnerId: null, nextStep: '',
} as const;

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
      return applyRegistrationChange(book, change, stamp);

    case 'add': {
      const id = (stamp.newId ?? newId)('deal');
      const values = omitKeys(change.values, DEAL_MANAGED);
      const row: Record<string, unknown> = { ...DEFAULTS, ...values, id, updatedAt: stamp.now, updatedBy: stamp.actor };
      row.closedOn = closedOnFor(row, stamp);
      return write(book, -1, row);
    }

    case 'update': {
      const index = book.deals.findIndex((deal) => deal.id === change.id);
      if (index === -1) return GONE;
      const current = book.deals[index]!;
      if (change.expectedUpdatedAt !== undefined && current.updatedAt !== change.expectedUpdatedAt) return CONFLICT;
      if ('partnerId' in change.patch) return PARTNER_FIXED;
      const patch = omitKeys(change.patch, DEAL_MANAGED);
      const row: Record<string, unknown> = { ...current, ...patch, id: current.id, updatedAt: stamp.now, updatedBy: stamp.actor };
      // [builder's call] Moving to won or lost without a date sets today's date; going back to open clears it.
      // A date sent with the patch is kept. An update that leaves the status alone keeps the date it had.
      row.closedOn = 'closedOn' in patch || patch.status !== undefined ? closedOnFor(row, stamp) : current.closedOn;
      return write(book, index, row);
    }

    case 'delete': {
      if (!book.deals.some((deal) => deal.id === change.id)) return GONE;
      return { ok: true, value: { ...book, deals: book.deals.filter((deal) => deal.id !== change.id) }, entityId: null };
    }
  }
}

/** The close date a row should have: none while open, the given one, or else the stamp's day, once won or lost. */
function closedOnFor(row: Record<string, unknown>, stamp: ChangeStamp): unknown {
  if (row.status === 'open') return null;
  if (row.status === 'won' || row.status === 'lost') return row.closedOn ?? stamp.now.slice(0, 10);
  return row.closedOn; // An unknown status fails validation.
}

/** Rewrites the id a change targets when `ids` replaces it. A deal's provisional id is only its own. */
export function remapDealChange<C extends DealBookChange>(change: C, ids: Record<string, string>): C {
  // Only a deal's update and delete name a deal that a batch may have added under a provisional id.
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
