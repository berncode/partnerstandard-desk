import { addDeal, changePartner, crmConnect, crmSetUp, ownerOf, readPartners, type Actor } from '@partner-desk/commands';
import { newCompanyFacts, type CrmDeal } from '@partner-desk/core';
import { createFakeCrm } from '@partner-desk/core/crm-fake';
import { makeTestDeps, TEST_NOW } from '@partner-desk/commands/testing';
import { COPY } from '@partner-desk/copy';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnerSession } from '@/server/runtime';

const COMPANY = 'co_aaaaaaaaaa';
const state = vi.hoisted(() => ({ session: null as OwnerSession | null, deps: null as unknown as ReturnType<typeof makeTestDeps> }));
vi.mock('@/server/runtime', () => ({
  currentOwner: async () => state.session,
  depsFor: () => state.deps,
  companyFor: async () => ({ companyId: COMPANY, name: 'Halden' }),
  actorFor: (session: OwnerSession): Actor => ({ kind: 'owner', userId: session.owner.userId, displayName: session.owner.displayName }),
}));

const {
  crmCreateDealAction, crmCustomerMatchesAction, crmEarlierDealsAction, crmLinkDealAction, crmPickTypeAction, crmReadNow, dealAdd, dealChange, dealFlowSet,
  dealRemove, dealsImport, dealsRead, dealsRecreate, overviewTotalsNow,
} = await import('./deals');

const anna: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const session: OwnerSession = { owner: { userId: 'u_anna', displayName: 'Anna' }, email: 'anna@example.test', storage: 'memory', personId: 'u_anna', member: null };

async function partnerType(type: 'reseller' | 'technology'): Promise<string> {
  await readPartners(state.deps, anna, { companyId: COMPANY });
  const send = (change: unknown) => changePartner(state.deps, anna, { companyId: COMPANY, change });
  const account = await send({ kind: 'add', entity: 'account', values: { company: `Acme ${type}` } });
  if (!account.ok || !account.value.entityId) throw new Error('setup');
  const partner = await send({ kind: 'add', entity: 'partner', values: { accountId: account.value.entityId, partnerType: type } });
  if (!partner.ok || !partner.value.entityId) throw new Error('setup');
  return partner.value.entityId;
}

beforeEach(() => {
  state.session = session;
  state.deps = makeTestDeps({ companies: { u_anna: COMPANY } });
});

describe('dealsRead', () => {
  it('answers no deals before the first one, and the deals of one partner type with partnerId', async () => {
    const one = await partnerType('reseller');
    const two = await partnerType('technology');
    expect(await dealsRead({})).toEqual({ ok: true, deals: [], issues: [], flows: [] });
    for (const [partnerId, customer] of [[one, 'Kestrel Bakery'], [one, 'Moss Cafe'], [two, 'Ferry Co']]) {
      expect((await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer } })).ok).toBe(true);
    }
    const all = await dealsRead({});
    expect(all.ok && all.deals.map((d) => d.customer).sort()).toEqual(['Ferry Co', 'Kestrel Bakery', 'Moss Cafe']);
    const mine = await dealsRead({ partnerId: one });
    expect(mine.ok && mine.deals.map((d) => d.customer).sort()).toEqual(['Kestrel Bakery', 'Moss Cafe']);
  });

  it('with withRules also answers the registrations and the rules, filtered to a partner type like the deals', async () => {
    const one = await partnerType('reseller');
    const two = await partnerType('technology');
    expect((await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId: one, customer: 'Kestrel Bakery' } })).ok).toBe(true);
    const fileId = (await state.deps.directory.dealBook(COMPANY))!.fileId;
    for (const [partnerId, site] of [[one, 'one.example'], [two, 'two.example']]) {
      const out = await state.deps.dealBooks.apply({ fileId }, {
        kind: 'register', registeredOn: '2026-11-27', answerHours: 48,
        values: { partnerId, registeredById: 'e_x', customer: `Customer ${site}`, customerWebsite: site, workDone: 'Calls.' },
      }, { now: '2026-11-27T09:30:00.000Z', actor: 'Test' });
      expect(out).toMatchObject({ ok: true });
    }
    const plain = await dealsRead({});
    expect(plain.ok && 'registrations' in plain).toBe(false);
    const all = await dealsRead({ withRules: true });
    expect(all).toMatchObject({ ok: true, rules: { protect: 90, extend: 30, answer: 48, conflict: 'first' } });
    expect(all.ok && all.registrations?.map((r) => r.partnerId).sort()).toEqual([one, two].sort());
    const mine = await dealsRead({ withRules: true, partnerId: one });
    expect(mine.ok && mine.registrations?.map((r) => r.partnerId)).toEqual([one]);
  });

  it('refuses input it does not know, and answers auth when signed out', async () => {
    expect(await dealsRead({ companyId: COMPANY })).toMatchObject({ ok: false, error: 'invalid' });
    state.session = null;
    expect(await dealsRead({})).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });
});

describe('dealFlowSet', () => {
  const LEADS = { registered: 'partner', first_call: null, demo: 'together', negotiation: null } as const;

  it('sets a partner type’s agreement; dealsRead answers it, of that partner type with partnerId', async () => {
    const one = await partnerType('reseller');
    const two = await partnerType('technology');
    // Before the first deal a person's set makes the Deals file, as a first deal does.
    const set = await dealFlowSet({ partnerId: one, leads: LEADS, expectedUpdatedAt: null });
    if (!set.ok) throw new Error(set.message);
    const flow = set.snapshot.value.dealFlows[0]!;
    expect(flow).toMatchObject({ partnerId: one, ...LEADS, updatedBy: 'Anna' });
    expect(await dealFlowSet({ partnerId: two, leads: { ...LEADS, demo: 'us' }, expectedUpdatedAt: null })).toMatchObject({ ok: true });
    const all = await dealsRead({});
    expect(all.ok && all.flows.map((f) => f.partnerId).sort()).toEqual([one, two].sort());
    expect(await dealsRead({ partnerId: one })).toMatchObject({ ok: true, deals: [], flows: [flow] });
    // A second set with the time it answered; one from the first read again is a conflict.
    expect(await dealFlowSet({ partnerId: one, leads: { ...LEADS, negotiation: 'us' }, expectedUpdatedAt: flow.updatedAt })).toMatchObject({ ok: true });
    expect(await dealFlowSet({ partnerId: one, leads: LEADS, expectedUpdatedAt: null }))
      .toMatchObject({ ok: false, error: 'conflict', message: COPY.CONFLICT });
  });

  it('refuses a partner type that is not one of the company’s, input it does not know, and answers auth when signed out', async () => {
    await partnerType('reseller');
    expect(await dealFlowSet({ partnerId: 'p_gone00', leads: LEADS, expectedUpdatedAt: null }))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.PARTNER_GONE } });
    expect(await dealFlowSet({ companyId: 'co_bbbbbbbbbb', partnerId: 'p_gone00', leads: LEADS, expectedUpdatedAt: null })).toMatchObject({ ok: false, error: 'invalid' });
    state.session = null;
    expect(await dealFlowSet({ partnerId: 'p_gone00', leads: LEADS, expectedUpdatedAt: null })).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });
});

describe('dealsRecreate', () => {
  it('lets a gone Deals file go: the list is empty again and the next deal makes a new file', async () => {
    const partnerId = await partnerType('reseller');
    expect((await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } })).ok).toBe(true);
    const old = (await state.deps.directory.dealBook(COMPANY))!.fileId;
    await state.deps.dealBooks.discard({ fileId: old });
    expect(await dealsRead({})).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(await dealsRecreate()).toEqual({ ok: true, value: { companyId: COMPANY, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] });
    expect(await dealsRead({})).toEqual({ ok: true, deals: [], issues: [], flows: [] });
    expect(await dealAdd({ values: { partnerId, customer: 'Moss Cafe' } })).toMatchObject({ ok: true });
    expect((await state.deps.directory.dealBook(COMPANY))!.fileId).not.toBe(old);
  });

  it('leaves a file that still reads as it is', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    const file = (await state.deps.directory.dealBook(COMPANY))!.fileId;
    expect(await dealsRecreate({})).toMatchObject({ ok: true, value: { deals: [expect.objectContaining({ customer: 'Kestrel Bakery' })] } });
    expect((await state.deps.directory.dealBook(COMPANY))!.fileId).toBe(file);
  });

  it('takes no input, and answers auth when signed out', async () => {
    expect(await dealsRecreate({ companyId: COMPANY })).toMatchObject({ ok: false, error: 'invalid' });
    state.session = null;
    expect(await dealsRecreate()).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });
});

describe('dealsRead with the currency', () => {
  it('answers the Company facts currency next to the deals, and null without a Company facts file, which it never makes', async () => {
    const partnerId = await partnerType('reseller');
    expect(await dealsRead({ withCurrency: true })).toEqual({ ok: true, deals: [], issues: [], flows: [], currency: null });
    expect(await state.deps.directory.companyFacts(COMPANY)).toBeNull();
    const made = await state.deps.companyFacts.create(ownerOf(anna), COMPANY, { ...newCompanyFacts(COMPANY), currency: 'GBP' });
    await state.deps.directory.addCompanyFacts({ companyId: COMPANY, ownerUserId: anna.userId, fileId: made.fileId });
    // Before the first deal there is no value to show: Company facts is not read.
    expect(await dealsRead({ withCurrency: true })).toEqual({ ok: true, deals: [], issues: [], flows: [], currency: null });
    const added = await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    if (!added.ok) throw new Error('setup');
    const deal = added.value.snapshot.value.deals[0]!;
    expect(await dealsRead({ withCurrency: true })).toEqual({ ok: true, deals: [deal], issues: [], flows: [], currency: 'GBP' });
    expect(await dealsRead({})).toEqual({ ok: true, deals: [deal], issues: [], flows: [] });
  });
});

describe('the deal writes', () => {
  it('add, change and remove a deal of the signed-in person’s own company', async () => {
    const partnerId = await partnerType('reseller');
    const added = await dealAdd({ values: { partnerId, customer: 'Kestrel Bakery' } });
    if (!added.ok) throw new Error(added.message);
    const deal = added.snapshot.value.deals.find((d) => d.id === added.entityId)!;
    expect(deal).toMatchObject({ customer: 'Kestrel Bakery', status: 'open', closedOn: null });
    const won = await dealChange({ id: deal.id, patch: { status: 'won' }, expectedUpdatedAt: deal.updatedAt });
    expect(won.ok && won.snapshot.value.deals[0]).toMatchObject({ status: 'won', closedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    // Changed since the screen read it (the test clock stands still, so an older time stands for that).
    expect(await dealChange({ id: deal.id, patch: { status: 'lost' }, expectedUpdatedAt: '2020-01-01T00:00:00.000Z' }))
      .toMatchObject({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    const removed = await dealRemove({ id: deal.id });
    expect(removed.ok && removed.snapshot.value.deals).toEqual([]);
  });

  it('imports a partner’s deals in one write', async () => {
    const partnerId = await partnerType('reseller');
    const changes = ['Kestrel Bakery', 'Moss Cafe'].map((customer) => ({ kind: 'add', values: { partnerId, customer } }));
    const imported = await dealsImport({ partnerId, changes });
    expect(imported.ok && imported.added).toBe(2);
  });

  it('takes the company from the session, never from the input, and answers auth when signed out', async () => {
    const partnerId = await partnerType('reseller');
    expect(await dealAdd({ companyId: 'co_bbbbbbbbbb', values: { partnerId, customer: 'X' } })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await dealChange({ companyId: 'co_bbbbbbbbbb', id: 'd_aaaaaa', patch: {} })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await dealRemove({ companyId: 'co_bbbbbbbbbb', id: 'd_aaaaaa' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await dealsImport({ companyId: 'co_bbbbbbbbbb', partnerId, changes: [] })).toMatchObject({ ok: false, error: 'invalid' });
    state.session = null;
    expect(await dealAdd({ values: { partnerId, customer: 'X' } })).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });
});

describe('the CRM on the Deals page', () => {
  const connect = async (matched = true) => {
    const saved = await state.deps.crmConnections.save({ userId: 'u_anna', companyId: COMPANY, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
    if (matched) await state.deps.crmConnections.markMatched(saved.id, '2026-11-27T09:00:00.000Z');
    return saved;
  };

  it('dealsRead answers the CRM only when asked: none without a connection, else its status, problems and stage names', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    expect(await dealsRead({ withCrm: true })).toMatchObject({ ok: true, crm: null });
    const saved = await connect();
    await state.deps.crmConnections.markRead(saved.id, { cursor: null, at: '2026-11-27T09:10:00.000Z', full: false });
    const fileId = (await state.deps.directory.dealBook(COMPANY))!.fileId;
    const stamp = { now: '2026-11-27T09:10:00.000Z', actor: 'From Twenty' };
    await state.deps.dealBooks.apply({ fileId }, { kind: 'crmPut', row: { id: 'cr_stage1', kind: 'stage', crmId: 'NEGOTIATION', crmName: 'Haggling', desk: 'negotiation' } }, stamp);
    await state.deps.dealBooks.apply({ fileId }, { kind: 'crmPut', row: { id: 'cr_prob01', kind: 'problem', crmId: 'crm-9', crmName: 'Rollout', desk: 'currency:USD' } }, stamp);
    const out = await dealsRead({ withCrm: true });
    expect(out).toMatchObject({
      ok: true,
      crm: {
        name: 'Twenty', status: 'active', matched: true, lastReadAt: '2026-11-27T09:10:00.000Z', stageLabels: { NEGOTIATION: 'Haggling' },
        problems: [{ crmDealId: 'crm-9', dealName: 'Rollout', kind: 'currency', detail: 'USD' }],
      },
    });
    expect(out.ok && typeof (out.crm as { timeZone: string }).timeZone).toBe('string');
    expect(JSON.stringify(out)).not.toMatch(/k-1234/);
    expect(await dealsRead({ withCrm: false })).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('crmReadNow reads the CRM once: refused before the stages are matched, done after', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    const saved = await connect(false);
    expect(await crmReadNow()).toMatchObject({ ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING });
    await state.deps.crmConnections.markMatched(saved.id, '2026-11-27T09:00:00.000Z');
    expect(await crmReadNow()).toEqual({ ok: true, changed: 0, more: false });
    state.session = null;
    expect(await crmReadNow()).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });

  it('crmReadNow reads the CRM’s totals too when the button asks, never on the page’s read when it opens (Rulings E, Q)', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    const saved = await connect();
    // The full pass ran just now: only the button asks for the totals.
    await state.deps.crmConnections.markRead(saved.id, { cursor: null, at: TEST_NOW, full: true });
    const totals = vi.spyOn(state.deps.fakeCrms.twenty, 'totals');
    // The Deals page's and the partner Deals tab's read on opening.
    expect(await crmReadNow()).toEqual({ ok: true, changed: 0, more: false });
    expect(totals).not.toHaveBeenCalled();
    // The Read now button.
    expect(await crmReadNow({ totals: true })).toEqual({ ok: true, changed: 0, more: false });
    expect(totals).toHaveBeenCalledTimes(1);
    expect(await crmReadNow({ totals: 'yes' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crmReadNow({ companyId: 'co_bbbbbbbbbb' })).toMatchObject({ ok: false, error: 'invalid' });
    const read = await state.deps.dealBooks.read({ fileId: (await state.deps.directory.dealBook(COMPANY))!.fileId });
    expect(read.ok && read.snapshot.value.crm.filter((r) => r.kind === 'totals').map((r) => r.crmId)).toEqual([
      'open', 'undated', 'won:2026-10-01:2026-10-28', 'won:2026-07-01:2026-09-30', 'won:2025-10-29:2026-10-28',
    ]);
  });

  it('overviewTotalsNow reads the CRM’s totals for the Overview, never forced: fresh totals are not read again', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    const saved = await connect(false);
    expect(await overviewTotalsNow()).toMatchObject({ ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING });
    await state.deps.crmConnections.markMatched(saved.id, '2026-11-27T09:00:00.000Z');
    const totals = vi.spyOn(state.deps.fakeCrms.twenty, 'totals');
    const sync = vi.spyOn(state.deps.fakeCrms.twenty, 'changedSince');
    expect(await overviewTotalsNow()).toEqual({ ok: true, read: true });
    expect(totals).toHaveBeenCalledTimes(1);
    // Only the totals: no read of the deals.
    expect(sync).not.toHaveBeenCalled();
    const read = await state.deps.dealBooks.read({ fileId: (await state.deps.directory.dealBook(COMPANY))!.fileId });
    expect(read.ok && read.snapshot.value.crm.filter((r) => r.kind === 'totals').map((r) => r.crmId)).toEqual([
      'open', 'undated', 'won:2026-10-01:2026-10-28', 'won:2026-07-01:2026-09-30', 'won:2025-10-29:2026-10-28',
    ]);
    // Read again at the same moment: fresh even by Twenty's limit of 0, and not forced, so the CRM isn't asked.
    expect(await overviewTotalsNow()).toEqual({ ok: true, read: false });
    expect(totals).toHaveBeenCalledTimes(1);
    state.session = null;
    expect(await overviewTotalsNow()).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });

  it('the read on opening a page reads the totals too when it runs the day’s full pass, at most once a day (Ruling U)', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    const saved = await connect();
    // The last full pass a day ago: this read runs the day's.
    await state.deps.crmConnections.markRead(saved.id, { cursor: null, at: '2026-10-27T10:00:00.000Z', full: true });
    const totals = vi.spyOn(state.deps.fakeCrms.twenty, 'totals');
    expect(await crmReadNow()).toEqual({ ok: true, changed: 0, more: false });
    expect(state.deps.crmConnections.rows[0]!.lastFullAt).toBe(TEST_NOW);
    expect(totals).toHaveBeenCalledTimes(1);
    // The next opening the same day: no full pass, no totals.
    expect(await crmReadNow()).toEqual({ ok: true, changed: 0, more: false });
    expect(totals).toHaveBeenCalledTimes(1);
  });

  it('crmReadNow puts a partner added in Desk into HubSpot at once, not only with the daily pass (Ruling 4)', async () => {
    await partnerType('reseller');
    expect((await crmConnect(state.deps, anna, { companyId: COMPANY, kind: 'hubspot', key: 'pat-eu1-key-1234' })).ok).toBe(true);
    expect((await crmSetUp(state.deps, anna, { companyId: COMPANY, lostStage: false, field: { make: 'Partner' } })).ok).toBe(true);
    const saved = state.deps.crmConnections.rows[0]!;
    await state.deps.crmConnections.markMatched(saved.id, TEST_NOW);
    // The full pass ran just now: the daily one isn't due.
    await state.deps.crmConnections.markRead(saved.id, { cursor: null, at: TEST_NOW, full: true });
    await partnerType('technology');
    expect(await crmReadNow()).toEqual({ ok: true, changed: 0, more: false });
    const choices = await state.deps.fakeCrms.hubspot.choices!.list();
    expect(choices.ok && choices.value.map((c) => c.label)).toEqual(['Acme reseller', 'Acme technology']);
  });

  it('dealsRead names the CRM deals PartnerStandard Desk added there (the CRM tab’s made rows)', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    await connect();
    const fileId = (await state.deps.directory.dealBook(COMPANY))!.fileId;
    await state.deps.dealBooks.apply({ fileId }, { kind: 'crmPut', row: { id: 'cr_made01', kind: 'made', crmId: 'opp-made', crmName: 'Rollout', desk: '' } },
      { now: '2026-11-27T09:10:00.000Z', actor: 'Anna' });
    expect(await dealsRead({ withCrm: true })).toMatchObject({ ok: true, crm: { made: ['opp-made'] } });
  });

  it('crmPickTypeAction saves the pick for the signed-in person’s company, and answers no file', async () => {
    const partnerId = await partnerType('reseller');
    await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Kestrel Bakery' } });
    await connect();
    expect(await crmPickTypeAction({ crmDealId: 'crm-9', partnerId })).toEqual({ ok: true });
    const fileId = (await state.deps.directory.dealBook(COMPANY))!.fileId;
    const read = await state.deps.dealBooks.read({ fileId });
    expect(read.ok && read.snapshot.value.crm).toEqual([expect.objectContaining({ kind: 'pick', crmId: 'crm-9', desk: partnerId })]);
    expect(await crmPickTypeAction({ companyId: 'co_bbbbbbbbbb', crmDealId: 'crm-9', partnerId })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crmPickTypeAction({ crmDealId: 'crm-9', partnerId: 'p_nobody' })).toMatchObject({ ok: false });
    state.session = null;
    expect(await crmPickTypeAction({ crmDealId: 'crm-9', partnerId })).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });
});

describe('writing deals to Twenty from the Deals page', () => {
  const NORTHWIND = { id: 'crm-nw', name: 'Northwind', website: 'northwind.example' };
  const OPEN_DEAL: CrmDeal = {
    id: 'opp-1', name: 'Northwind rollout', company: NORTHWIND, partnerCompanyIds: [], stage: 'NEW', stageChangedAt: null, amount: null, closeDate: null,
    ownerName: 'Ruth Meyer', updatedAt: '2026-11-20T09:00:00.000Z', deletedAt: null,
  };
  /** A reseller with one open deal here (Northwind), and Twenty connected and matched, with one deal at Northwind. */
  async function world() {
    const crm = createFakeCrm({ companies: [NORTHWIND], deals: [OPEN_DEAL] });
    state.deps.crmFor = () => crm;
    const partnerId = await partnerType('reseller');
    const added = await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer: 'Northwind', customerWebsite: 'https://northwind.example' } });
    if (!added.ok || !added.value.entityId) throw new Error('setup');
    const saved = await state.deps.crmConnections.save({ userId: 'u_anna', companyId: COMPANY, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
    await state.deps.crmConnections.markMatched(saved.id, '2026-11-27T09:00:00.000Z');
    const fileId = (await state.deps.directory.dealBook(COMPANY))!.fileId;
    await state.deps.dealBooks.apply({ fileId }, { kind: 'crmPut', row: { id: 'cr_stage1', kind: 'stage', crmId: 'NEW', crmName: 'New', desk: 'registered' } },
      { now: '2026-11-27T09:00:00.000Z', actor: 'Anna' });
    return { crm, partnerId, dealId: added.value.entityId };
  }
  const NO_DEAL = { lookedUp: true, companies: [NORTHWIND], deals: [{ id: 'opp-1', name: 'Northwind rollout', stageLabel: 'New', ownerName: 'Ruth Meyer', partner: { kind: 'none' } }] };

  it('crmCustomerMatchesAction answers what Twenty has at a website for a partner type', async () => {
    const { partnerId } = await world();
    expect(await crmCustomerMatchesAction({ website: 'https://www.northwind.example', partnerId })).toEqual({ ok: true, ...NO_DEAL });
  });

  it('crmEarlierDealsAction answers the open deals only here, with what Twenty has at each customer', async () => {
    const { dealId } = await world();
    expect(await crmEarlierDealsAction()).toEqual({ ok: true, more: false, deals: [{ dealId, matches: NO_DEAL }] });
    expect(await crmEarlierDealsAction({ after: dealId })).toEqual({ ok: true, more: false, deals: [] });
  });

  it('crmLinkDealAction links a deal here to the deal in Twenty, and answers the file', async () => {
    const { crm, dealId } = await world();
    const out = await crmLinkDealAction({ dealId, crmDealId: 'opp-1' });
    expect(out.ok && out.snapshot.value.deals.find((d) => d.id === dealId)?.crmId).toBe('opp-1');
    const there = await crm.deal('opp-1', { until: Number.MAX_SAFE_INTEGER });
    expect(there.ok && there.value?.partnerCompanyIds).toHaveLength(1);
  });

  it('crmCreateDealAction creates a deal here in Twenty, and answers the file', async () => {
    const { dealId } = await world();
    const out = await crmCreateDealAction({ dealId });
    const crmId = out.ok ? out.snapshot.value.deals.find((d) => d.id === dealId)?.crmId : undefined;
    expect(crmId).toEqual(expect.any(String));
    expect(crmId).not.toBe('opp-1');
  });

  it('takes the company from the session, never from the input, refuses keys it doesn’t know, and answers auth when signed out', async () => {
    const { partnerId, dealId } = await world();
    const other = { companyId: 'co_bbbbbbbbbb' };
    expect(await crmCustomerMatchesAction({ ...other, website: 'northwind.example', partnerId })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crmEarlierDealsAction(other)).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crmLinkDealAction({ ...other, dealId, crmDealId: 'opp-1' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crmCreateDealAction({ ...other, dealId })).toMatchObject({ ok: false, error: 'invalid' });
    state.session = null;
    for (const out of [
      await crmCustomerMatchesAction({ website: 'northwind.example', partnerId }), await crmEarlierDealsAction(),
      await crmLinkDealAction({ dealId, crmDealId: 'opp-1' }), await crmCreateDealAction({ dealId }),
    ]) expect(out).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });

  it('dealRemove passes the answer to Remove’s question: delete moves the deal in Twenty to its trash', async () => {
    const { crm, dealId } = await world();
    expect((await crmLinkDealAction({ dealId, crmDealId: 'opp-1' })).ok).toBe(true);
    // Connected, a deal from Twenty needs the answer.
    expect(await dealRemove({ id: dealId })).toMatchObject({ ok: false, error: 'invalid' });
    const removed = await dealRemove({ id: dealId, inCrm: 'delete' });
    expect(removed.ok && removed.snapshot.value.deals).toEqual([]);
    expect(await crm.deal('opp-1', { until: Number.MAX_SAFE_INTEGER })).toEqual({ ok: true, value: null });
  });

  it('dealRemove refuses an answer about the CRM without one connected', async () => {
    const partnerId = await partnerType('reseller');
    const added = await dealAdd({ values: { partnerId, customer: 'Kestrel Bakery' } });
    if (!added.ok) throw new Error(added.message);
    expect(await dealRemove({ id: added.entityId, inCrm: 'keep' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await dealRemove({ id: added.entityId, inCrm: 'keep', extra: 1 })).toMatchObject({ ok: false, error: 'invalid' });
  });
});
