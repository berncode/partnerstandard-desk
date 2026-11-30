import { describe, expect, it } from 'vitest';
import type { CrmChoice, CrmDeal, CrmResult } from './contract';
import { runCrmContract } from './contract-suite';
import { createFakeCrm } from './fake';
import * as core from '../index';

runCrmContract('fake', async () => {
  const crm = createFakeCrm();
  return { crm, seed: crm };
}, { writes: true, totals: true });

runCrmContract('fake hubspot', async () => {
  const crm = createFakeCrm({ kind: 'hubspot' });
  return { crm, seed: crm };
}, { writes: true, totals: true });

const ACME: CrmChoice = { value: 'x1', label: 'Acme', hidden: false };
const OLD: CrmChoice = { value: 'x2', label: 'Old', hidden: true };
const THEIR_FIELD = { name: 'partner', label: 'Partner', type: 'select' as const, choices: [ACME, OLD] };
const NORTHWIND_CHOICE: CrmChoice = { value: 'a_k3m9x2', label: 'Northwind', hidden: false };

const must = <T>(out: CrmResult<T>): T => {
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out.value;
};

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

  it('is caught up, at the last walk page, at the latest time it holds, with the lowest id (Ruling 31)', async () => {
    const crm = createFakeCrm({ deals: [DEAL, { ...DEAL, id: 'deal-b', partnerCompanyIds: [], updatedAt: '2026-11-02T09:00:00.000Z' }] });
    expect(await crm.changedSince(null, 10, undefined, { partnersOnly: true })).toEqual({
      ok: true, value: { deals: [DEAL], next: null, caughtUp: { updatedAt: '2026-11-02T09:00:00.000Z', id: '' } },
    });
    // A change moves past it.
    await crm.update('deal-b', { partnerCompanyIds: ['company-fabrikam'] });
    const after = must(await crm.changedSince({ updatedAt: '2026-11-02T09:00:00.000Z', id: '' }, 10));
    expect(after.deals.map((d) => d.id)).toEqual(['deal-b']);
  });

  it('keeps its totals fresh for as long as the seed says, none by default; a totals read is a call like any', async () => {
    expect(createFakeCrm({ totalsFreshMs: 15 * 60_000 }).traits.totalsFreshMs).toBe(15 * 60_000);
    const crm = createFakeCrm({ deals: [{ ...DEAL, stage: 'CUSTOMER', closeDate: '2026-11-02' }] });
    const query = { wonStages: ['CUSTOMER'], openStages: ['NEW'], ranges: [{ key: 'november', from: '2026-11-01', to: '2026-11-30' }], today: '2026-11-30', currency: 'EUR' };
    crm.failNext('unavailable');
    expect(await crm.totals(query)).toMatchObject({ ok: false, error: 'unavailable' });
    expect(await crm.totals(query)).toEqual({
      ok: true, value: { won: { november: { deals: 1, value: 0, otherCurrency: 0 } }, open: { deals: 0, value: 0, otherCurrency: 0 }, undated: 0 },
    });
    expect(crm.requests).toBe(2);
  });

  it('names partners by company in Twenty’s way, and has no choices', async () => {
    const crm = createFakeCrm();
    expect(crm.kind).toBe('twenty');
    expect(crm.traits).toEqual({ partners: 'companies', trashInChanges: true, uniqueWebsites: true, totalsFreshMs: 0 });
    expect(crm.choices).toBeUndefined();
    await crm.partner({ id: 'company-fabrikam', name: 'Fabrikam' });
    expect(await crm.searchCompanies('fabrikam')).toEqual({ ok: true, value: [{ id: 'company-fabrikam', name: 'Fabrikam', website: '' }] });
  });
});

describe('the fake CRM as HubSpot', () => {
  it('has HubSpot’s traits, its home and where a deal opens', async () => {
    const crm = createFakeCrm({ kind: 'hubspot' });
    expect(crm.kind).toBe('hubspot');
    expect(crm.traits).toEqual({ partners: 'choices', trashInChanges: false, uniqueWebsites: false, totalsFreshMs: 0 });
    expect(crm.choices).toBeDefined();
    expect(await crm.check()).toEqual({ ok: true, value: { version: expect.any(String), home: 'https://app.hubspot.com/contacts/1234567' } });
    expect(crm.dealUrl('19')).toBe('https://app.hubspot.com/contacts/1234567/record/0-3/19');
  });

  it('has two pipelines with HubSpot’s stages, and Lost from the start', async () => {
    const setup = must(await createFakeCrm({ kind: 'hubspot' }).inspect());
    // HubSpot's own pipeline, the default.
    expect(setup.pipelines).toEqual([{ id: 'default', label: 'Sales Pipeline', position: 0, isDefault: true }, { id: 'p2', label: 'Renewals', position: 1 }]);
    expect(setup.stages.map(({ value, pipelineId, outcome, position }) => [value, pipelineId, outcome, position])).toEqual([
      ['default:appointmentscheduled', 'default', 'open', 0], ['default:qualifiedtobuy', 'default', 'open', 1],
      ['default:presentationscheduled', 'default', 'open', 2], ['default:decisionmakerboughtin', 'default', 'open', 3],
      ['default:contractsent', 'default', 'open', 4], ['default:closedwon', 'default', 'won', 5], ['default:closedlost', 'default', 'lost', 6],
      ['p2:p2open', 'p2', 'open', 7], ['p2:p2won', 'p2', 'won', 8], ['p2:p2lost', 'p2', 'lost', 9],
    ]);
    expect(setup).toMatchObject({ partnerLink: 'missing', lostStage: true, mayChangeModel: null });
    expect(setup.partnerField).toBeUndefined();
  });

  it('says what field it finds: missing, theirs, wrong type, ours', async () => {
    expect(must(await createFakeCrm({ kind: 'hubspot' }).inspect()).partnerLink).toBe('missing');
    expect(must(await createFakeCrm({ kind: 'hubspot', accountField: THEIR_FIELD }).inspect())).toMatchObject({
      partnerLink: 'theirs', partnerField: { name: 'partner', label: 'Partner', ours: false },
    });
    expect(must(await createFakeCrm({ kind: 'hubspot', accountField: { name: 'partner_text', label: ' partner ', type: 'text' } }).inspect())).toMatchObject({
      partnerLink: 'wrong_type', partnerField: { name: 'partner_text', label: ' partner ', ours: false },
    });
    // A dropdown with another label is none of Desk's business.
    expect(must(await createFakeCrm({ kind: 'hubspot', accountField: { ...THEIR_FIELD, label: 'Reseller' } }).inspect()).partnerLink).toBe('missing');

    const crm = createFakeCrm({ kind: 'hubspot' });
    const made = must(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [NORTHWIND_CHOICE] } }));
    expect(made).toMatchObject({ partnerLink: 'present', partnerField: { name: 'partnerstandard_desk_partner', label: 'Partner', ours: true } });
    expect(await crm.inspect()).toEqual({ ok: true, value: made });
    expect(await crm.choices!.list()).toEqual({ ok: true, value: [NORTHWIND_CHOICE] });
  });

  it('puts choices: adds and changes its own, keeps the others in place', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', accountField: THEIR_FIELD });
    expect(await crm.choices!.list()).toMatchObject({ ok: false, error: 'not_found' });
    expect(await crm.choices!.put([NORTHWIND_CHOICE])).toMatchObject({ ok: false, error: 'not_found' });
    const used = must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } }));
    expect(used).toMatchObject({ partnerLink: 'present', partnerField: { name: 'partner', label: 'Partner', ours: false } });

    expect(await crm.choices!.put([NORTHWIND_CHOICE, { ...ACME }])).toEqual({ ok: true, value: { choices: [ACME, OLD, NORTHWIND_CHOICE], wrote: true } });
    const renamed = { ...NORTHWIND_CHOICE, label: 'Northwind Traders', hidden: true };
    expect(await crm.choices!.put([renamed])).toEqual({ ok: true, value: { choices: [ACME, OLD, renamed], wrote: true } });
    expect(await crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD, renamed] });

    const before = crm.requests;
    expect(await crm.choices!.put([renamed, ACME])).toEqual({ ok: true, value: { choices: [ACME, OLD, renamed], wrote: false } });
    expect(crm.requests).toBe(before + 1);
    // A change is a read and a write.
    expect(await crm.choices!.put([{ ...renamed, hidden: false }])).toMatchObject({ ok: true });
    expect(crm.requests).toBe(before + 3);
  });

  it('keeps choice labels unique, trimmed and in any case: a new choice with a label there is left out, a rename onto one keeps its old label', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', accountField: THEIR_FIELD });
    must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } }));
    // A hidden choice's label counts too: 'Acme ', 'acme' and ' OLD' are the labels 'Acme' and 'Old' (Ruling 32).
    const litware = { value: 'a_5', label: 'Litware', hidden: false };
    const put = await crm.choices!.put([
      { value: 'a_1', label: 'Acme', hidden: false }, { value: 'a_2', label: ' OLD', hidden: false }, { value: 'a_3', label: 'Acme ', hidden: false },
      { value: 'a_4', label: 'acme', hidden: false }, litware,
    ]);
    expect(put).toEqual({ ok: true, value: { choices: [ACME, OLD, litware], wrote: true } });
    expect(await crm.choices!.put([{ value: 'a_5', label: 'old', hidden: true }])).toEqual({ ok: true, value: { choices: [ACME, OLD, { ...litware, hidden: true }], wrote: true } });

    const made = createFakeCrm({ kind: 'hubspot' });
    must(await made.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [NORTHWIND_CHOICE, { value: 'a_2', label: 'NORTHWIND', hidden: true }] } }));
    expect(await made.choices!.list()).toEqual({ ok: true, value: [NORTHWIND_CHOICE] });
  });

  it('uses the account’s dropdown only by its name and only as a dropdown, and never makes an empty one', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', accountField: { name: 'partner_text', label: 'Partner', type: 'text' } });
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner_text' } })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'unknown' } })).toMatchObject({ ok: false, error: 'invalid' });
    // A dropdown the account has that inspect doesn't name: never the field Desk uses (Ruling 34).
    await crm.accountField({ name: 'deal_source', label: 'Source', type: 'select', choices: [ACME] });
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'deal_source' } })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crm.setUp({ partnerLink: true, lostStage: false })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Desk partner', choices: [] } })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: ' PARTNER ', choices: [NORTHWIND_CHOICE] } })).toMatchObject({ ok: false, error: 'conflict' });
    expect(must(await crm.inspect()).partnerLink).toBe('wrong_type');
    const made = must(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Desk partner', choices: [NORTHWIND_CHOICE] } }));
    expect(made).toMatchObject({ partnerLink: 'present', partnerField: { name: 'partnerstandard_desk_partner', label: 'Desk partner', ours: true } });
    // Once there, a setup needs no field.
    expect(await crm.setUp({ partnerLink: true, lostStage: true })).toEqual({ ok: true, value: made });
  });

  it('refuses a key that may not change deal properties, naming the right, where it writes them', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', accountField: THEIR_FIELD, mayChangeModel: false });
    const refused = { ok: false, error: 'forbidden', right: 'crm.schemas.deals.write' };
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Desk partner', choices: [NORTHWIND_CHOICE] } })).toMatchObject(refused);
    expect(must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } })).partnerLink).toBe('present');
    expect(await crm.choices!.put([NORTHWIND_CHOICE])).toMatchObject(refused);
    expect(await crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD] });
  });

  it('fails the next choices call once when told, and no other call', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', accountField: THEIR_FIELD });
    crm.failChoicesNext('forbidden');
    expect(await crm.check()).toMatchObject({ ok: true });
    must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } }));
    expect(await crm.choices!.put([NORTHWIND_CHOICE])).toEqual({ ok: false, error: 'forbidden', message: expect.any(String) });
    expect(await crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD] });
  });

  it('names a deal’s partner by a choice of the field it uses, and writes only a choice the field has', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', accountField: THEIR_FIELD });
    must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } }));
    const deal = { name: 'Rollout', companyId: null, partnerCompanyId: 'x2', stage: 'default:appointmentscheduled', amount: null };
    const made = must(await crm.createDeal(deal));
    expect(made.partnerCompanyIds).toEqual(['x2']);
    expect(await crm.createDeal({ ...deal, partnerCompanyId: 'a_unknown' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crm.setPartner(made.id, 'a_unknown')).toMatchObject({ ok: false, error: 'invalid' });
    expect(must(await crm.setPartner(made.id, 'x1')).partnerCompanyIds).toEqual(['x1']);
    expect(must(await crm.setPartner(made.id, null)).partnerCompanyIds).toEqual([]);
    expect(await crm.partnerDealIds()).toEqual({ ok: true, value: [] });
  });

  it('refuses a deal in a currency the account lacks, when it is told which it has', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', currencies: ['USD', 'GBP'] });
    await crm.partner({ id: 'a_1', name: 'Fabrikam' });
    const deal = { name: 'Rollout', companyId: null, partnerCompanyId: 'a_1', stage: 'default:appointmentscheduled', amount: { value: 5000, currency: 'EUR' } };
    expect(await crm.createDeal(deal)).toEqual({ ok: false, error: 'invalid', message: expect.any(String), currency: 'EUR' });
    expect(must(await crm.createDeal({ ...deal, amount: { value: 5000, currency: 'GBP' } })).amount).toEqual({ value: 5000, currency: 'GBP' });
    // Not told: any currency.
    const any = createFakeCrm({ kind: 'hubspot' });
    await any.partner({ id: 'a_1', name: 'Fabrikam' });
    expect(must(await any.createDeal(deal)).amount).toEqual({ value: 5000, currency: 'EUR' });
  });

  it('says which currencies a deal may be in: those it is told, else any (Ruling 33)', async () => {
    const told = createFakeCrm({ kind: 'hubspot', currencies: ['USD', 'GBP'] });
    expect([await told.takes!('GBP'), await told.takes!('EUR')]).toEqual([{ ok: true, value: true }, { ok: true, value: false }]);
    expect(await createFakeCrm({ kind: 'hubspot' }).takes!('EUR')).toEqual({ ok: true, value: true });
    expect(createFakeCrm().takes).toBeUndefined();
  });

  it('keeps a deal in the trash out of its changes, and takes a second trash as done', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', deals: [DEAL] });
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
    expect(await crm.changedSince(null, 10)).toEqual({ ok: true, value: { deals: [], next: null } });
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
    expect(await crm.trashDeal('deal-unknown')).toEqual({ ok: true, value: null });
    expect(await crm.setPartner('deal-a', null)).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('makes a second company with a website another has', async () => {
    const crm = createFakeCrm({ kind: 'hubspot', companies: [{ id: 'company-old', name: 'Old', website: 'old.example' }] });
    expect(must(await crm.createCompany({ name: 'New', website: 'www.old.example' }))).toMatchObject({ name: 'New', website: 'old.example' });
  });
});
