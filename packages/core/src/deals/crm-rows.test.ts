import { describe, expect, it } from 'vitest';
import { newId } from '../ids';
import { NOW, stamp } from '../test-builders';
import { applyDealChange } from './changes';
import { CRM_ROW_KINDS, crmRowSchema } from './crm-rows';
import type { DealBook } from './types';

const book = (): DealBook => ({ companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm: [] });
const row = { id: 'cr_aaaaaa', kind: 'stage', crmId: 'stage-1', crmName: 'Meeting', desk: 'demo' } as const;

describe('the CRM tab', () => {
  it('makes ids that start with cr_', () => {
    expect(newId('crmRow')).toMatch(/^cr_[0-9a-z]{6}$/);
  });

  it('puts and drops CRM rows by id', () => {
    const put = applyDealChange(book(), { kind: 'crmPut', row }, stamp());
    expect(put.ok && put.value.crm).toEqual([{ ...row, updatedAt: NOW, updatedBy: 'Ruth' }]);
    expect(put.ok && put.entityId).toBe('cr_aaaaaa');
    if (!put.ok) return;
    const replaced = applyDealChange(put.value, { kind: 'crmPut', row: { ...row, desk: 'won' } }, stamp());
    expect(replaced.ok && replaced.value.crm).toEqual([{ ...row, desk: 'won', updatedAt: NOW, updatedBy: 'Ruth' }]);
    if (!replaced.ok) return;
    const dropped = applyDealChange(replaced.value, { kind: 'crmDrop', id: 'cr_aaaaaa' }, stamp());
    expect(dropped.ok && dropped.value.crm).toEqual([]);
    expect(applyDealChange(replaced.value, { kind: 'crmDrop', id: 'cr_zzzzzz' }, stamp())).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('refuses an unknown kind', () => {
    const out = applyDealChange(book(), { kind: 'crmPut', row: { ...row, kind: 'colour' as never } }, stamp());
    expect(out).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { kind: expect.any(String) } });
    expect(CRM_ROW_KINDS).toEqual(['stage', 'partner', 'pick', 'problem', 'kept', 'made', 'pipeline', 'totals']);
    expect(crmRowSchema.safeParse({ ...row, updatedAt: null, updatedBy: 'x' }).success).toBe(true);
  });

  it('keeps a CRM deal Desk made, with the registration it came from or none', () => {
    const made = { id: 'cr_made01', kind: 'made', crmId: 'opp-1', crmName: 'Warehouse rollout', desk: 'dr_abc123' } as const;
    const put = applyDealChange(book(), { kind: 'crmPut', row: made }, stamp());
    expect(put.ok && put.value.crm).toEqual([{ ...made, updatedAt: NOW, updatedBy: 'Ruth' }]);
    expect(applyDealChange(book(), { kind: 'crmPut', row: { ...made, desk: '' } }, stamp()).ok).toBe(true);
  });

  it('keeps a ticked pipeline, and the one new deals go to', () => {
    const pipeline = { id: 'cr_pipe01', kind: 'pipeline', crmId: 'default', crmName: 'Sales Pipeline', desk: 'new' } as const;
    const put = applyDealChange(book(), { kind: 'crmPut', row: pipeline }, stamp());
    expect(put.ok && put.value.crm).toEqual([{ ...pipeline, updatedAt: NOW, updatedBy: 'Ruth' }]);
    expect(applyDealChange(book(), { kind: 'crmPut', row: { ...pipeline, desk: 'partners' } }, stamp()).ok).toBe(true);
  });

  it('keeps the CRM’s totals: open, undated and won in a range, each with its numbers as JSON', () => {
    const rows = [
      { id: 'cr_tot001', kind: 'totals', crmId: 'open', crmName: '', desk: '{"deals":140,"value":3200000,"otherCurrency":2}' },
      { id: 'cr_tot002', kind: 'totals', crmId: 'undated', crmName: '', desk: '{"deals":3}' },
      { id: 'cr_tot003', kind: 'totals', crmId: 'won:2026-10-01:2026-11-30', crmName: '', desk: '{"deals":65,"value":1100000,"otherCurrency":0}' },
    ] as const;
    let b = book();
    for (const totals of rows) {
      const put = applyDealChange(b, { kind: 'crmPut', row: totals }, stamp());
      if (!put.ok) throw new Error(put.message);
      b = put.value;
    }
    expect(b.crm).toEqual(rows.map((totals) => ({ ...totals, updatedAt: NOW, updatedBy: 'Ruth' })));
    for (const totals of b.crm) expect(crmRowSchema.parse(totals)).toEqual(totals);
  });

  it('refuses a row with no CRM id', () => {
    expect(applyDealChange(book(), { kind: 'crmPut', row: { ...row, crmId: '' } }, stamp())).toMatchObject({ ok: false, fieldErrors: { crmId: expect.any(String) } });
  });
});
