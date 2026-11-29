import { describe, expect, it } from 'vitest';
import type { CrmDeal } from './contract';
import { runCrmContract } from './contract-suite';
import { createFakeCrm } from './fake';
import * as core from '../index';

runCrmContract('fake', async () => {
  const crm = createFakeCrm();
  return { crm, seed: crm };
}, { writes: true });

const DEAL: CrmDeal = {
  id: 'deal-a', name: 'Rollout', company: { id: 'company-northwind', name: 'Northwind', website: 'northwind.example' },
  partnerCompanyIds: ['company-fabrikam'], stage: 'NEW', stageChangedAt: null, amount: null, closeDate: null, ownerName: '',
  updatedAt: '2026-11-01T09:00:00.000Z', deletedAt: null,
};

describe('the fake CRM', () => {
  it('is for tests only: core’s main index doesn’t give it, its own test subpath does', () => {
    expect(Object.keys(core)).not.toContain('createFakeCrm');
  });

  it('starts with Twenty’s stages', async () => {
    const out = await createFakeCrm().inspect();
    expect(out.ok && out.value.stages).toEqual([
      { value: 'NEW', label: 'New', position: 0 },
      { value: 'SCREENING', label: 'Screening', position: 1 },
      { value: 'MEETING', label: 'Meeting', position: 2 },
      { value: 'PROPOSAL', label: 'Proposal', position: 3 },
      { value: 'CUSTOMER', label: 'Customer', position: 4 },
    ]);
  });

  it('fails the next call once when told, and counts every call', async () => {
    const crm = createFakeCrm();
    crm.failNext('auth');
    expect(await crm.changedSince(null, 10)).toEqual({ ok: false, error: 'auth', message: expect.any(String) });
    expect(await crm.changedSince(null, 10)).toEqual({ ok: true, value: { deals: [], next: null } });
    await crm.check();
    expect(crm.requests).toBe(3);
  });

  it('refuses a setup when the key may not change the model, and says so from then on', async () => {
    const crm = createFakeCrm({ mayChangeModel: false });
    expect(await crm.setUp({ partnerLink: true, lostStage: false })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await crm.inspect()).toMatchObject({ ok: true, value: { partnerLink: 'missing', mayChangeModel: false } });
  });

  it('takes its stages, companies and deals from the seed', async () => {
    const crm = createFakeCrm({ stages: [{ value: 'OPEN', label: 'Open', position: 0 }], deals: [DEAL] });
    expect(await crm.inspect()).toMatchObject({ ok: true, value: { stages: [{ value: 'OPEN' }] } });
    expect(await crm.changedSince(null, 10)).toEqual({ ok: true, value: { deals: [DEAL], next: null } });
    expect(await crm.findCompanies({ website: '', name: 'northwind' })).toEqual({ ok: true, value: [DEAL.company] });
  });

  it('records when a deal’s stage changed, as Twenty does', async () => {
    const crm = createFakeCrm({ deals: [DEAL] });
    await crm.update('deal-a', { name: 'Rollout, phase 2' });
    const renamed = await crm.changedSince(null, 10);
    expect(renamed.ok && renamed.value.deals[0]).toMatchObject({ stageChangedAt: null });
    await crm.update('deal-a', { stage: 'MEETING' });
    const moved = await crm.changedSince(null, 10);
    const deal = moved.ok ? moved.value.deals[0]! : null;
    expect(deal?.stageChangedAt).toBe(deal?.updatedAt);
  });

  it('gives copies, so a caller can’t change what it holds', async () => {
    const crm = createFakeCrm({ deals: [DEAL] });
    const out = await crm.changedSince(null, 10);
    if (out.ok) out.value.deals[0]!.partnerCompanyIds.push('company-other');
    expect(await crm.partnerDealIds()).toEqual({ ok: true, value: ['deal-a'] });
    const again = await crm.changedSince(null, 10);
    expect(again.ok && again.value.deals[0]!.partnerCompanyIds).toEqual(['company-fabrikam']);
  });

  it('fails the next write once when told', async () => {
    const crm = createFakeCrm({ deals: [DEAL] });
    crm.failNext('unavailable');
    expect(await crm.trashDeal('deal-a')).toMatchObject({ ok: false, error: 'unavailable' });
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
  });

  it('answers conflict for a website a company in the trash has', async () => {
    const crm = createFakeCrm({ companies: [{ id: 'company-old', name: 'Old', website: 'old.example' }] });
    await crm.trashCompany('company-old');
    expect(await crm.createCompany({ name: 'New', website: 'www.old.example' })).toMatchObject({ ok: false, error: 'conflict' });
    expect(await crm.findCompanies({ website: 'old.example', name: '' })).toEqual({ ok: true, value: [] });
  });
});
