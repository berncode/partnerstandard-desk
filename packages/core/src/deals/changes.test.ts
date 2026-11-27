import { describe, expect, it } from 'vitest';
import { COPY } from '@partner-desk/copy';
import { newId } from '../ids';
import { EARLIER, NOW, stamp } from '../test-builders';
import { applyDealChange, applyDealChanges, remapDealChange, type DealChange } from './changes';
import type { Deal, DealBook } from './types';

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open',
    closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', updatedAt: EARLIER, updatedBy: 'Sam',
    ...over,
  };
}
const book = (...deals: Deal[]): DealBook => ({ companyId: 'co_abcdefghij', deals, registrations: [] });

function ok(b: DealBook, change: DealChange) {
  const out = applyDealChange(b, change, stamp());
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out;
}

describe('applyDealChange', () => {
  it('adds a deal with defaults and the stamp', () => {
    const out = ok(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'Northwind' } });
    expect(out.value.deals).toEqual([{
      id: 'deal_new', partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open',
      closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', updatedAt: NOW, updatedBy: 'Ruth',
    }]);
    expect(out.entityId).toBe('deal_new');
  });

  it('makes ids that start with d_', () => {
    const out = applyDealChange(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'Northwind' } }, { now: NOW, actor: 'Ruth' });
    expect(out.ok && out.entityId).toMatch(/^d_[0-9a-z]{6}$/);
    expect(newId('deal')).toMatch(/^d_/);
  });

  it('refuses a missing or blank customer', () => {
    for (const values of [{ partnerId: 'p_1' }, { partnerId: 'p_1', customer: '   ' }]) {
      expect(applyDealChange(book(), { kind: 'add', values }, stamp()))
        .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { customer: COPY.REQUIRED('Customer') } });
    }
  });

  it('refuses a missing partner', () => {
    expect(applyDealChange(book(), { kind: 'add', values: { customer: 'Northwind' } }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: expect.any(String) } });
  });

  it('refuses a negative value', () => {
    expect(applyDealChange(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'N', value: -1 } }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { value: COPY.NOT_NEGATIVE } });
  });

  it('ignores id, updatedAt and updatedBy in values and patches', () => {
    const added = ok(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'N', id: 'd_hack', updatedAt: EARLIER, updatedBy: 'Evil' } });
    expect(added.value.deals[0]).toMatchObject({ id: 'deal_new', updatedAt: NOW, updatedBy: 'Ruth' });
    const updated = ok(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { id: 'd_hack', updatedAt: EARLIER, updatedBy: 'Evil', nextStep: 'Call' } });
    expect(updated.value.deals[0]).toMatchObject({ id: 'd_aaaaaa', updatedAt: NOW, updatedBy: 'Ruth', nextStep: 'Call' });
  });

  it('sets closedOn to the stamp date when a deal is won without one', () => {
    const out = ok(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { status: 'won' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'won', closedOn: NOW.slice(0, 10) });
  });

  it('keeps a closedOn that comes with the change', () => {
    const out = ok(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { status: 'won', closedOn: '2026-10-01' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'won', closedOn: '2026-10-01' });
  });

  it('keeps the close date when another field of a closed deal changes', () => {
    const closed = deal({ status: 'lost', closedOn: '2026-09-01' });
    const out = ok(book(closed), { kind: 'update', id: 'd_aaaaaa', patch: { nextStep: 'Revisit' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'lost', closedOn: '2026-09-01' });
  });

  it('clears closedOn when a deal goes back to open', () => {
    const closed = deal({ status: 'won', closedOn: '2026-09-01' });
    const out = ok(book(closed), { kind: 'update', id: 'd_aaaaaa', patch: { status: 'open' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'open', closedOn: null });
  });

  it('never moves a deal to another partner', () => {
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { partnerId: 'p_2' } }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.DEAL_PARTNER_FIXED } });
  });

  it('returns a conflict when expectedUpdatedAt is not the row\'s', () => {
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { name: 'x' }, expectedUpdatedAt: NOW }, stamp()))
      .toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { name: 'x' }, expectedUpdatedAt: EARLIER }, stamp()).ok).toBe(true);
  });

  it('returns not_found for an unknown id', () => {
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_zzzzzz', patch: {} }, stamp()))
      .toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(applyDealChange(book(deal()), { kind: 'delete', id: 'd_zzzzzz' }, stamp()))
      .toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
  });

  it('deletes a deal', () => {
    const out = ok(book(deal(), deal({ id: 'd_bbbbbb' })), { kind: 'delete', id: 'd_aaaaaa' });
    expect(out.value.deals.map((d) => d.id)).toEqual(['d_bbbbbb']);
  });
});

describe('applyDealChanges', () => {
  it('writes nothing when one change in three is bad', () => {
    const out = applyDealChanges(book(), [
      { kind: 'add', values: { partnerId: 'p_1', customer: 'A' } },
      { kind: 'add', values: { partnerId: 'p_1', customer: ' ' } },
      { kind: 'add', values: { partnerId: 'p_1', customer: 'C' } },
    ], stamp());
    expect(out).toMatchObject({ ok: false, error: 'invalid', valid: 1, fieldErrors: { customer: expect.any(String) } });
  });

  it('applies all and reports the ids; later changes follow a provisional id', () => {
    const out = applyDealChanges(book(), [
      { kind: 'add', values: { id: 'local', partnerId: 'p_1', customer: 'A' } },
      { kind: 'update', id: 'local', patch: { nextStep: 'Call' } },
    ], stamp(), (_kind, provisional) => `d_${provisional}`);
    expect(out).toMatchObject({ ok: true, entityIds: ['d_local', 'd_local'] });
    if (out.ok) expect(out.value.deals).toMatchObject([{ id: 'd_local', nextStep: 'Call' }]);
  });
});

describe('remapDealChange', () => {
  it('rewrites the target id and leaves adds alone', () => {
    const ids = { local: 'd_real' };
    expect(remapDealChange({ kind: 'update', id: 'local', patch: {} }, ids)).toEqual({ kind: 'update', id: 'd_real', patch: {} });
    expect(remapDealChange({ kind: 'delete', id: 'local' }, ids)).toEqual({ kind: 'delete', id: 'd_real' });
    const add: DealChange = { kind: 'add', values: { id: 'local' } };
    expect(remapDealChange(add, ids)).toBe(add);
  });
});
