import { type CrmCompany, type CrmDeal, type CrmResult, type DealBook, type DealBookChange } from '@partner-desk/core';
import { createFakeCrm } from '@partner-desk/core/crm-fake';
import { COPY } from '@partner-desk/copy';
import { describe, expect, it, vi } from 'vitest';
import type { Actor } from './actor';
import { crmConnect, crmDisconnect, crmMatch, crmSetUp, crmSync } from './crm';
import { crmCreateDeal, crmCustomerMatches, crmEarlierDeals, crmLinkDeal, type CustomerMatches } from './crm-push';
import { addDeal, changeDeal, removeDeal } from './deals';
import { changePartner, readPartners } from './partners';
import { acceptRegistration } from './registrations';
import { FORBIDDEN } from './result';
import { makeTestDeps, TEST_NOW } from './testing';

const companyId = 'co_aaaaaaaaaa';
const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
  kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
});

/** Litware is a partner matched in Desk; Northwind a customer; Contoso Partners a partner of the CRM that Desk doesn't know. */
const LITWARE: CrmCompany = { id: 'crm-lit', name: 'Litware', website: 'litware.example' };
const NORTHWIND: CrmCompany = { id: 'crm-nw', name: 'Northwind', website: 'northwind.example' };
const CONTOSO: CrmCompany = { id: 'crm-contoso', name: 'Contoso Partners', website: 'contoso.example' };

const at = (minute: number) => new Date(Date.UTC(2026, 9, 20, 9, 0) + minute * 60_000).toISOString();
const crmDeal = (id: string, over: Partial<CrmDeal>): CrmDeal => ({
  id, name: id, company: null, partnerCompanyIds: [], stage: 'NEW', stageChangedAt: null, amount: null, closeDate: null, ownerName: 'Ruth Meyer',
  updatedAt: at(0), deletedAt: null, ...over,
});
/** At Northwind: one at a stage with no match, one with no partner, one naming Contoso Partners, one won, one naming Litware. */
const DEALS: CrmDeal[] = [
  crmDeal('opp-odd', { name: 'Northwind audit', company: NORTHWIND, stage: 'DISCOVERY', ownerName: '', updatedAt: at(0) }),
  crmDeal('opp-free', { name: 'Northwind rollout', company: NORTHWIND, stage: 'MEETING', updatedAt: at(1) }),
  crmDeal('opp-contoso', { name: 'Northwind pilot', company: NORTHWIND, partnerCompanyIds: ['crm-contoso'], updatedAt: at(2) }),
  crmDeal('opp-won', { name: 'Northwind 2025', company: NORTHWIND, stage: 'CUSTOMER', updatedAt: at(3) }),
  crmDeal('opp-lit', { name: 'Northwind expansion', company: NORTHWIND, partnerCompanyIds: ['crm-lit'], stage: 'PROPOSAL', updatedAt: at(4) }),
];
const STAGES = [
  { crmValue: 'NEW', crmLabel: 'New', desk: 'registered' }, { crmValue: 'SCREENING', crmLabel: 'Screening', desk: 'first_call' },
  { crmValue: 'MEETING', crmLabel: 'Meeting', desk: 'demo' }, { crmValue: 'PROPOSAL', crmLabel: 'Proposal', desk: 'negotiation' },
  { crmValue: 'CUSTOMER', crmLabel: 'Customer', desk: 'won' },
];

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

type Ids = { litReseller: string; fabReseller: string };

/**
 * A company with two partners: Litware (a reseller, matched to Twenty's Litware; Lena sells there) and Fabrikam (a
 * reseller with no match; Sara sells there). `earlier`: Desk deals added before Twenty was connected. Then Twenty is
 * connected, set up and matched, and its first read brings Northwind expansion onto the list. Events cleared.
 */
async function world(options: {
  companies?: CrmCompany[]; deals?: CrmDeal[]; earlier?: (ids: Ids) => Record<string, unknown>[]; stages?: object[]; connect?: boolean;
  /** Who sets it all up: the owner, or a company server's admin. */
  as?: Actor;
} = {}) {
  const as = options.as ?? owner;
  const deps = makeTestDeps({ companies: { [as.userId]: companyId } });
  const crm = createFakeCrm({ companies: options.companies ?? [LITWARE, NORTHWIND, CONTOSO], deals: options.deals ?? DEALS });
  deps.crmFor = () => crm;
  await readPartners(deps, as, { companyId });
  const add = async (entity: string, values: Record<string, unknown>) =>
    value(await changePartner(deps, as, { companyId, change: { kind: 'add', entity, values } as never })).entityId!;
  const litware = await add('account', { company: 'Litware', website: 'https://litware.example' });
  const fabrikam = await add('account', { company: 'Fabrikam', website: 'fabrikam.example' });
  const lena = await add('person', { accountId: litware, name: 'Lena Ortiz', role: 'seller', email: 'lena@litware.example' });
  const sara = await add('person', { accountId: fabrikam, name: 'Sara Diaz', role: 'seller', email: 'sara@fabrikam.example' });
  const litReseller = await add('partner', { accountId: litware, partnerType: 'reseller' });
  const fabReseller = await add('partner', { accountId: fabrikam, partnerType: 'reseller' });
  const earlier: string[] = [];
  for (const values of options.earlier?.({ litReseller, fabReseller }) ?? []) {
    const { stage, ...rest } = values;
    const added = value(await addDeal(deps, as, { companyId, values: rest })).entityId;
    if (stage !== undefined) value(await changeDeal(deps, as, { companyId, id: added, patch: { stage } }));
    earlier.push(added);
  }
  if (options.connect !== false) {
    value(await crmConnect(deps, as, { companyId, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'twenty-key-1234' }));
    value(await crmSetUp(deps, as, { companyId, lostStage: false }));
    value(await crmMatch(deps, as, { companyId, stages: options.stages ?? STAGES, partners: [{ crmCompanyId: 'crm-lit', crmName: 'Litware', accountId: litware }] }));
  }
  const fileId = (await deps.directory.dealBook(companyId))?.fileId ?? null;
  deps.events.events.length = 0;
  return { deps, crm, litware, fabrikam, lena, sara, litReseller, fabReseller, earlier, fileId: fileId! };
}
type World = Awaited<ReturnType<typeof world>>;

async function bookOf(w: World): Promise<DealBook> {
  const read = await w.deps.dealBooks.read({ fileId: w.fileId });
  if (!read.ok) throw new Error('unreadable');
  return read.snapshot.value;
}
/** The id of the deal the fake CRM made on the first `createDeal` a spy saw. */
async function madeId(spy: { mock: { results: { value: unknown }[] } }): Promise<string> {
  const out = (await spy.mock.results[0]!.value) as CrmResult<CrmDeal>;
  if (!out.ok) throw new Error('createDeal');
  return out.value.id;
}
const events = (w: World) => w.deps.events.events.map((e) => [e.command, e.entityIds]);
const connection = (w: World) => w.deps.crmConnections.rows[0]!;
const deskIdOf = async (w: World, crmId: string) => (await bookOf(w)).deals.find((d) => d.crmId === crmId)!.id;

/** A registration that waits for an answer, as a person at the partner sends it. */
async function register(w: World, partnerId: string, registeredById: string, values: Record<string, unknown>): Promise<string> {
  const out = await w.deps.dealBooks.apply({ fileId: w.fileId }, {
    kind: 'register', registeredOn: '2026-10-27', answerHours: 48, values: { partnerId, registeredById, workDone: 'Calls.', ...values },
  }, { now: '2026-10-27T09:00:00.000Z', actor: 'Test' });
  if (!out.ok) throw new Error(`register: ${JSON.stringify(out)}`);
  w.deps.events.events.length = 0;
  return out.entityId!;
}
const stampOfRegistration = async (w: World, id: string) => (await bookOf(w)).registrations.find((r) => r.id === id)!.updatedAt;
const accept = async (w: World, id: string, crm?: unknown) =>
  acceptRegistration(w.deps, owner, { companyId, id, expectedUpdatedAt: await stampOfRegistration(w, id), ...(crm === undefined ? {} : { crm }) });
/** Lena's registration of Northwind, with a deal name and a value. */
const lenasNorthwind = (w: World) => register(w, w.litReseller, w.lena, { customer: 'Northwind', customerWebsite: 'https://northwind.example', name: 'Northwind cloud', value: 8000 });

describe('crmCustomerMatches', () => {
  it('lists the company with the same domain and its open deals, each with its stage, owner and partner; records nothing', async () => {
    const w = await world();
    const onList = await deskIdOf(w, 'opp-lit');
    const out = value(await crmCustomerMatches(w.deps, owner, { companyId, website: 'https://www.northwind.example/en', partnerId: w.litReseller }));
    expect(out).toEqual<CustomerMatches>({
      lookedUp: true,
      companies: [NORTHWIND],
      deals: [
        { id: 'opp-lit', name: 'Northwind expansion', stageLabel: 'Proposal', ownerName: 'Ruth Meyer', partner: { kind: 'this', dealId: onList } },
        { id: 'opp-contoso', name: 'Northwind pilot', stageLabel: 'New', ownerName: 'Ruth Meyer', partner: { kind: 'other', name: 'Contoso Partners' } },
        { id: 'opp-free', name: 'Northwind rollout', stageLabel: 'Meeting', ownerName: 'Ruth Meyer', partner: { kind: 'none' } },
        // A stage with no match shows the CRM's value; only a stage matched to won or lost leaves a deal out.
        { id: 'opp-odd', name: 'Northwind audit', stageLabel: 'DISCOVERY', ownerName: '', partner: { kind: 'none' } },
      ],
    });
    // For Fabrikam, Litware's deal names another partner.
    const fab = value(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: w.fabReseller }));
    expect(fab.deals[0]).toMatchObject({ id: 'opp-lit', partner: { kind: 'other', name: 'Litware' } });
    expect(w.deps.events.events).toEqual([]);
  });

  it('looks nothing up for a free mail website or none', async () => {
    const w = await world();
    const requests = w.crm.requests;
    for (const website of ['gmail.com', 'https://www.GMX.de', '']) {
      expect(await crmCustomerMatches(w.deps, owner, { companyId, website, partnerId: w.litReseller }))
        .toEqual({ ok: true, value: { lookedUp: false, companies: [], deals: [] } });
    }
    expect(w.crm.requests).toBe(requests);
  });

  it('a website Twenty has no company for: looked up, nothing found', async () => {
    const w = await world();
    expect(value(await crmCustomerMatches(w.deps, owner, { companyId, website: 'kestrel.example', partnerId: w.litReseller })))
      .toEqual({ lookedUp: true, companies: [], deals: [] });
  });

  it('refuses a partner type that isn’t in Partners, a refused key, and before the match', async () => {
    const w = await world();
    expect(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: 'p_gone01' }))
      .toMatchObject({ ok: false, message: COPY.PARTNER_GONE });
    w.crm.failNext('auth');
    expect(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: w.litReseller }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(connection(w).status).toBe('needs_key');
    const bare = await world({ connect: false });
    expect(await crmCustomerMatches(bare.deps, owner, { companyId, website: 'northwind.example', partnerId: bare.litReseller }))
      .toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
  });
});

describe('acceptRegistration with Twenty connected', () => {
  it('Create adds the customer and the unmatched partner to Twenty, then the deal at the stage matched to Registered with its value', async () => {
    const w = await world();
    const id = await register(w, w.fabReseller, w.sara, { customer: 'Kestrel Bakery', customerWebsite: 'https://kestrel.example', name: 'Kestrel pilot', value: 5000 });
    const out = value(await accept(w, id, { mode: 'create' }));
    const book = await bookOf(w);
    expect(out.snapshot.value).toEqual(book);

    // In Twenty: the two companies, and the deal naming both.
    const kestrel = value(await w.crm.findCompanies({ website: 'kestrel.example', name: '' }))[0]!;
    const fabrikam = value(await w.crm.findCompanies({ website: 'fabrikam.example', name: '' }))[0]!;
    expect(kestrel).toMatchObject({ name: 'Kestrel Bakery', website: 'kestrel.example' });
    expect(fabrikam).toMatchObject({ name: 'Fabrikam', website: 'fabrikam.example' });
    const deal = book.deals.find((d) => d.id === out.dealId)!;
    const inCrm = value(await w.crm.deal(deal.crmId!))!;
    expect(inCrm).toMatchObject({
      name: 'Kestrel pilot', company: kestrel, partnerCompanyIds: [fabrikam.id], stage: 'NEW', amount: { value: 5000, currency: 'EUR' }, ownerName: '',
    });

    // In Desk: the accepted deal carries the CRM id; the CRM tab says Desk made it, and matches Fabrikam now.
    expect(deal).toMatchObject({ partnerId: w.fabReseller, broughtBy: 'partner', partnerOwnerId: w.sara, status: 'open', stage: 'registered', value: 5000 });
    expect(book.registrations.find((r) => r.id === id)).toMatchObject({ state: 'accepted', dealId: out.dealId });
    expect(book.crm.filter((r) => r.kind === 'made').map((r) => [r.crmId, r.crmName, r.desk])).toEqual([[inCrm.id, 'Kestrel pilot', id]]);
    expect(book.crm.filter((r) => r.kind === 'partner').map((r) => [r.crmId, r.crmName, r.desk])).toEqual([
      ['crm-lit', 'Litware', w.litware], [fabrikam.id, 'Fabrikam', w.fabrikam],
    ]);
    // Read back once, as Twenty has it now.
    expect(deal).toMatchObject({ customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example', updatedBy: 'From Twenty' });
    expect(events(w)).toEqual([['registrations.accept', [id, out.dealId]], ['crm.sync', [out.dealId]]]);
    expect(JSON.stringify(w.deps.events.events)).not.toMatch(/Kestrel|Fabrikam/);
  });

  it('Create reuses a Twenty company with the partner’s website, and the deal is named after the customer when it has no name', async () => {
    const fab: CrmCompany = { id: 'crm-fab', name: 'Fabrikam Inc', website: 'fabrikam.example' };
    const w = await world({ companies: [LITWARE, NORTHWIND, CONTOSO, fab] });
    const id = await register(w, w.fabReseller, w.sara, { customer: 'Northwind', customerWebsite: 'northwind.example' });
    const create = vi.spyOn(w.crm, 'createCompany');
    const out = value(await accept(w, id, { mode: 'create' }));
    expect(create).not.toHaveBeenCalled();
    const book = await bookOf(w);
    const crmId = book.deals.find((d) => d.id === out.dealId)!.crmId!;
    expect(value(await w.crm.deal(crmId))).toMatchObject({ name: 'Northwind', company: NORTHWIND, partnerCompanyIds: ['crm-fab'], amount: null });
    expect(book.crm.filter((r) => r.kind === 'partner').map((r) => [r.crmId, r.crmName, r.desk])).toContainEqual(['crm-fab', 'Fabrikam Inc', w.fabrikam]);
  });

  it('a free mail website: the customer is looked up by name only and created with no website; a company of the same name is reused', async () => {
    const w = await world();
    const id = await register(w, w.litReseller, w.lena, { customer: 'Kestrel Bakery', customerWebsite: 'gmail.com' });
    const find = vi.spyOn(w.crm, 'findCompanies');
    const out = value(await accept(w, id, { mode: 'create' }));
    expect(find).toHaveBeenCalledWith({ website: '', name: 'Kestrel Bakery' }, expect.anything());
    const crmId = (await bookOf(w)).deals.find((d) => d.id === out.dealId)!.crmId!;
    const made = value(await w.crm.deal(crmId))!;
    expect(made.company).toMatchObject({ name: 'Kestrel Bakery', website: '' });
    expect(made.partnerCompanyIds).toEqual(['crm-lit']);

    const seeded: CrmCompany = { id: 'crm-kestrel', name: 'Kestrel Bakery', website: '' };
    const again = await world({ companies: [LITWARE, NORTHWIND, CONTOSO, seeded] });
    const second = await register(again, again.litReseller, again.lena, { customer: 'Kestrel Bakery', customerWebsite: 'gmail.com' });
    const create = vi.spyOn(again.crm, 'createCompany');
    const reused = value(await accept(again, second, { mode: 'create' }));
    expect(create).not.toHaveBeenCalled();
    const reusedId = (await bookOf(again)).deals.find((d) => d.id === reused.dealId)!.crmId!;
    expect(value(await again.crm.deal(reusedId))!.company).toEqual(seeded);
  });

  it('the customer’s website taken by a company in Twenty’s trash: says so, and writes nothing', async () => {
    const w = await world({ companies: [LITWARE, CONTOSO], deals: [] });
    await w.crm.company({ id: 'crm-nw-old', name: 'Northwind', website: 'northwind.example' });
    await w.crm.trashCompany('crm-nw-old');
    const id = await lenasNorthwind(w);
    const before = await bookOf(w);
    const deals = vi.spyOn(w.crm, 'createDeal');
    expect(await accept(w, id, { mode: 'create' })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_IN_TRASH('Twenty', 'northwind.example') });
    expect(deals).not.toHaveBeenCalled();
    expect(await bookOf(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('Link sets this partner on a Twenty deal that names none', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    const out = value(await accept(w, id, { mode: 'link', crmDealId: 'opp-free' }));
    expect(value(await w.crm.deal('opp-free'))!.partnerCompanyIds).toEqual(['crm-lit']);
    const book = await bookOf(w);
    const deal = book.deals.find((d) => d.id === out.dealId)!;
    // As Twenty has it: its name and stage; nothing says Desk made it.
    expect(deal).toMatchObject({ crmId: 'opp-free', partnerId: w.litReseller, name: 'Northwind rollout', stage: 'demo', broughtBy: 'partner', partnerOwnerId: w.lena });
    expect(book.crm.filter((r) => r.kind === 'made')).toEqual([]);
    expect(book.registrations.find((r) => r.id === id)).toMatchObject({ state: 'accepted', dealId: out.dealId });
    expect(events(w)).toEqual([['registrations.accept', [id, out.dealId]], ['crm.sync', [out.dealId]]]);
  });

  it('Link to a deal that names another partner says which, and writes nothing anywhere', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    const before = await bookOf(w);
    const setPartner = vi.spyOn(w.crm, 'setPartner');
    expect(await accept(w, id, { mode: 'link', crmDealId: 'opp-contoso' }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.CRM_LINK_OTHER('Twenty', 'Contoso Partners') });
    expect(setPartner).not.toHaveBeenCalled();
    expect(value(await w.crm.deal('opp-contoso'))!.partnerCompanyIds).toEqual(['crm-contoso']);
    expect(await bookOf(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('Link to a deal that is won, or that Twenty no longer has, is refused', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    expect(await accept(w, id, { mode: 'link', crmDealId: 'opp-won' })).toEqual({ ok: false, error: 'invalid', message: COPY.REGISTRATION_ONTO_CLOSED });
    expect(await accept(w, id, { mode: 'link', crmDealId: 'opp-nowhere' })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect((await bookOf(w)).registrations.find((r) => r.id === id)!.state).toBe('waiting');
  });

  it('Link to a deal already on the list accepts onto it: no second deal, and Twenty isn’t changed', async () => {
    const w = await world();
    const onList = await deskIdOf(w, 'opp-lit');
    const id = await lenasNorthwind(w);
    const setPartner = vi.spyOn(w.crm, 'setPartner');
    const out = value(await accept(w, id, { mode: 'link', crmDealId: 'opp-lit' }));
    expect(out.dealId).toBe(onList);
    expect(setPartner).not.toHaveBeenCalled();
    const book = await bookOf(w);
    expect(book.deals.filter((d) => d.crmId === 'opp-lit')).toHaveLength(1);
    expect(book.deals.find((d) => d.id === onList)).toMatchObject({ broughtBy: 'partner', partnerOwnerId: w.lena });
    expect(book.registrations.find((r) => r.id === id)).toMatchObject({ state: 'accepted', dealId: onList });
  });

  it('Link to a deal a seller cleared in Twenty earlier gives it back its Desk id: the earlier registration and its next step stay after a read (F2)', async () => {
    const w = await world();
    const deskId = await deskIdOf(w, 'opp-lit');
    const first = await lenasNorthwind(w);
    expect(value(await accept(w, first, { mode: 'link', crmDealId: 'opp-lit' })).dealId).toBe(deskId);
    value(await changeDeal(w.deps, owner, { companyId, id: deskId, patch: { nextStep: 'Book the demo' } }));
    // A seller clears the partner in Twenty: the next read takes the deal off the list.
    await w.crm.update('opp-lit', { partnerCompanyIds: [] });
    value(await crmSync(w.deps, owner, { companyId }));
    expect((await bookOf(w)).deals.some((d) => d.crmId === 'opp-lit')).toBe(false);

    // Lena registers it again, and it is linked to that Twenty deal: Desk sets the partner there again.
    const second = await register(w, w.litReseller, w.lena, { customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Expansion' });
    expect(value(await accept(w, second, { mode: 'link', crmDealId: 'opp-lit' })).dealId).toBe(deskId);
    expect(value(await w.crm.deal('opp-lit'))!.partnerCompanyIds).toEqual(['crm-lit']);
    value(await crmSync(w.deps, owner, { companyId, full: true }));
    const book = await bookOf(w);
    expect(book.deals.filter((d) => d.crmId === 'opp-lit')).toEqual([expect.objectContaining({ id: deskId, partnerId: w.litReseller, nextStep: 'Book the demo' })]);
    expect(book.registrations.filter((r) => r.state === 'accepted').map((r) => r.dealId)).toEqual([deskId, deskId]);
    expect(book.crm.filter((r) => r.crmId === 'opp-lit' && (r.kind === 'kept' || r.kind === 'problem'))).toEqual([]);
  });

  it('when the Deals file refuses after Create (answered in another tab), the new Twenty deal goes to the trash and the answer is the conflict', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    const created = vi.spyOn(w.crm, 'createDeal');
    const log = vi.fn();
    w.deps.log = log;
    const applyMany = w.deps.dealBooks.applyMany.bind(w.deps.dealBooks);
    let answered = false;
    w.deps.dealBooks.applyMany = async (ref, changes, stamp) => {
      if (!answered && changes.some((c: DealBookChange) => c.kind === 'accept')) {
        answered = true;
        const declined = await w.deps.dealBooks.apply(ref, {
          kind: 'decline', id, expectedUpdatedAt: await stampOfRegistration(w, id), today: '2026-10-28', reason: 'known', note: '',
        }, { now: TEST_NOW, actor: 'Anna' });
        if (!declined.ok) throw new Error('decline');
      }
      return applyMany(ref, changes, stamp);
    };
    expect(await accept(w, id, { mode: 'create' })).toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    const crmId = await madeId(created);
    expect(await w.crm.deal(crmId)).toEqual({ ok: true, value: null });
    expect((await bookOf(w)).deals.some((d) => d.crmId === crmId)).toBe(false);
    expect(log).toHaveBeenCalledWith('crm_write_undone', { crmDealId: crmId });
    expect(w.deps.events.events).toEqual([]);
  });

  it('when Twenty refuses that trash too, the deal stays there as this partner’s: the next matches show it, on the list after a read', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    const created = vi.spyOn(w.crm, 'createDeal');
    const log = vi.fn();
    w.deps.log = log;
    const applyMany = w.deps.dealBooks.applyMany.bind(w.deps.dealBooks);
    w.deps.dealBooks.applyMany = async (ref, changes, stamp) => {
      if (changes.some((c: DealBookChange) => c.kind === 'accept')) {
        w.deps.dealBooks.applyMany = applyMany;
        // The file can't be written, and Twenty doesn't answer the undo either.
        w.crm.failNext('unavailable');
        return { ok: false, error: 'unavailable', message: COPY.CONFLICT };
      }
      return applyMany(ref, changes, stamp);
    };
    expect(await accept(w, id, { mode: 'create' })).toMatchObject({ ok: false, error: 'unavailable' });
    const crmId = await madeId(created);
    expect(log).toHaveBeenCalledWith('crm_undo_failed', { crmDealId: crmId });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Northwind/);

    const before = value(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: w.litReseller }));
    expect(before.deals.find((d) => d.id === crmId)).toMatchObject({ partner: { kind: 'this', dealId: null } });
    value(await crmSync(w.deps, owner, { companyId }));
    const after = value(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: w.litReseller }));
    expect(after.deals.find((d) => d.id === crmId)).toMatchObject({ partner: { kind: 'this', dealId: await deskIdOf(w, crmId) } });
  });

  it('two links of one registration at once: the one that loses leaves the partner the winner set in Twenty', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    const stamp = await stampOfRegistration(w, id);
    const log = vi.fn();
    w.deps.log = log;
    const applyMany = w.deps.dealBooks.applyMany.bind(w.deps.dealBooks);
    let first: Promise<Awaited<ReturnType<typeof acceptRegistration>>> | null = null;
    w.deps.dealBooks.applyMany = async (ref, changes, stamped) => {
      // The second tab's Link, sent at the same time, gets its file write in first.
      if (first === null && changes.some((c: DealBookChange) => c.kind === 'accept')) {
        first = acceptRegistration(w.deps, owner, { companyId, id, expectedUpdatedAt: stamp, crm: { mode: 'link', crmDealId: 'opp-free' } });
        await first;
      }
      return applyMany(ref, changes, stamped);
    };
    expect(await acceptRegistration(w.deps, owner, { companyId, id, expectedUpdatedAt: stamp, crm: { mode: 'link', crmDealId: 'opp-free' } }))
      .toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    const won = value(await first!);
    expect(value(await w.crm.deal('opp-free'))!.partnerCompanyIds).toEqual(['crm-lit']);
    expect((await bookOf(w)).deals.find((d) => d.id === won.dealId)).toMatchObject({ crmId: 'opp-free' });
    expect(log).toHaveBeenCalledWith('crm_undo_skipped', { crmDealId: 'opp-free' });
    expect(log).not.toHaveBeenCalledWith('crm_write_undone', expect.anything());
  });

  it('a refused key changes nothing, in Twenty or in Desk', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    await w.deps.crmConnections.markNeedsKey(connection(w).id);
    const before = await bookOf(w);
    const requests = w.crm.requests;
    expect(await accept(w, id, { mode: 'create' })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(w.crm.requests).toBe(requests);
    expect(await bookOf(w)).toEqual(before);
  });

  it('a 403 on a write says the key was refused and leaves the connection as it is', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    const setPartner = w.crm.setPartner.bind(w.crm);
    w.crm.setPartner = async (...args) => {
      w.crm.failNext('forbidden');
      return setPartner(...args);
    };
    expect(await accept(w, id, { mode: 'link', crmDealId: 'opp-free' })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(connection(w).status).toBe('active');
    expect((await bookOf(w)).registrations.find((r) => r.id === id)!.state).toBe('waiting');
  });

  it('needs the choice while connected, and refuses one while not connected', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    expect(await accept(w, id)).toEqual({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS });
    expect(await accept(w, id, { mode: 'link' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await accept(w, id, { mode: 'later' })).toMatchObject({ ok: false, error: 'invalid' });
    await w.deps.crmConnections.deleteForUser('u1');
    expect(await accept(w, id, { mode: 'create' })).toEqual({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS });
    // Not connected, as before: a deal in Desk only.
    const out = value(await accept(w, id));
    expect((await bookOf(w)).deals.find((d) => d.id === out.dealId)!.crmId).toBeNull();
  });

  it('a registration whose deal was removed since breaks nothing: matches, reads and the next accept work', async () => {
    const w = await world();
    const first = await lenasNorthwind(w);
    const accepted = value(await accept(w, first, { mode: 'link', crmDealId: 'opp-free' }));
    value(await removeDeal(w.deps, owner, { companyId, id: accepted.dealId, inCrm: 'keep' }));
    expect((await bookOf(w)).registrations.find((r) => r.id === first)).toMatchObject({ state: 'accepted', dealId: accepted.dealId });
    value(await crmSync(w.deps, owner, { companyId, full: true }));
    expect(value(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: w.litReseller })).deals.find((d) => d.id === 'opp-free'))
      .toMatchObject({ partner: { kind: 'none' } });
    const second = await register(w, w.fabReseller, w.sara, { customer: 'Northwind', customerWebsite: 'northwind.example' });
    expect((await accept(w, second, { mode: 'link', crmDealId: 'opp-free' })).ok).toBe(true);
  });

  it('a registration answered already is refused before Twenty is asked', async () => {
    const w = await world();
    const id = await lenasNorthwind(w);
    const stale = await stampOfRegistration(w, id);
    value(await accept(w, id, { mode: 'link', crmDealId: 'opp-free' }));
    const requests = w.crm.requests;
    expect(await acceptRegistration(w.deps, owner, { companyId, id, expectedUpdatedAt: stale, crm: { mode: 'create' } }))
      .toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    expect(w.crm.requests).toBe(requests);
  });

  it('gives every call to Twenty one deadline, 40 seconds from the start', async () => {
    const w = await world();
    const id = await register(w, w.fabReseller, w.sara, { customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example' });
    const calls = [vi.spyOn(w.crm, 'findCompanies'), vi.spyOn(w.crm, 'createCompany'), vi.spyOn(w.crm, 'createDeal'), vi.spyOn(w.crm, 'deal')];
    value(await accept(w, id, { mode: 'create' }));
    const deadlines = calls.flatMap((spy) => spy.mock.calls.map((call) => call.at(-1)));
    expect(deadlines.length).toBeGreaterThanOrEqual(6);
    for (const deadline of deadlines) expect(deadline).toMatchObject({ until: Date.parse(TEST_NOW) + 40_000 });
  });
});

describe('the deals Desk had before Twenty was connected', () => {
  const MANY = (ids: Ids) => [
    ...Array.from({ length: 12 }, (_, i) => ({ partnerId: ids.litReseller, customer: `Customer ${String(11 - i).padStart(2, '0')}`, customerWebsite: `c${i}.example` })),
    { partnerId: ids.litReseller, customer: 'Aardvark', customerWebsite: 'aardvark.example', status: 'won' },
  ];

  it('lists the open Desk-only deals, 10 a call, ordered by customer, each with what Twenty has at its customer', async () => {
    const w = await world({ earlier: MANY });
    const first = value(await crmEarlierDeals(w.deps, owner, { companyId }));
    const book = await bookOf(w);
    const customerOf = (dealId: string) => book.deals.find((d) => d.id === dealId)!.customer;
    expect(first.deals.map((d) => customerOf(d.dealId))).toEqual(Array.from({ length: 10 }, (_, i) => `Customer ${String(i).padStart(2, '0')}`));
    expect(first.deals[0]!.matches).toEqual({ lookedUp: true, companies: [], deals: [] });
    expect(first.more).toBe(true);
    const rest = value(await crmEarlierDeals(w.deps, owner, { companyId, after: first.deals.at(-1)!.dealId }));
    expect(rest.deals.map((d) => customerOf(d.dealId))).toEqual(['Customer 10', 'Customer 11']);
    expect(rest.more).toBe(false);
    // The won deal and the deal from Twenty are not among them.
    expect([...first.deals, ...rest.deals].map((d) => d.dealId)).not.toContain(await deskIdOf(w, 'opp-lit'));
    expect(w.deps.events.events).toEqual([]);
  });

  it('links an earlier deal to its deal in Twenty: the partner is set there, and the deal shows Twenty’s values', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example', ourOwner: 'Ben', nextStep: 'Call' }] });
    const dealId = w.earlier[0]!;
    const listed = value(await crmEarlierDeals(w.deps, owner, { companyId }));
    expect(listed.deals).toEqual([{ dealId, matches: expect.objectContaining({ lookedUp: true, companies: [NORTHWIND] }) }]);
    expect(listed.deals[0]!.matches.deals.find((d) => d.id === 'opp-free')!.partner).toEqual({ kind: 'none' });

    const out = value(await crmLinkDeal(w.deps, owner, { companyId, dealId, crmDealId: 'opp-free' }));
    expect(value(await w.crm.deal('opp-free'))!.partnerCompanyIds).toEqual(['crm-lit']);
    const deal = out.snapshot.value.deals.find((d) => d.id === dealId)!;
    expect(deal).toMatchObject({ crmId: 'opp-free', name: 'Northwind rollout', stage: 'demo', nextStep: 'Call' });
    expect(out.snapshot.value).toEqual(await bookOf(w));
    expect(events(w)).toEqual([['crm.linkDeal', [dealId]], ['crm.sync', [dealId]]]);
    expect(value(await crmEarlierDeals(w.deps, owner, { companyId })).deals).toEqual([]);
  });

  it('refuses to link an earlier deal to a deal of another partner, or to one on the list already', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example' }] });
    const dealId = w.earlier[0]!;
    const before = await bookOf(w);
    expect(await crmLinkDeal(w.deps, owner, { companyId, dealId, crmDealId: 'opp-contoso' }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.CRM_LINK_OTHER('Twenty', 'Contoso Partners') });
    expect(await crmLinkDeal(w.deps, owner, { companyId, dealId, crmDealId: 'opp-lit' })).toMatchObject({ ok: false, error: 'conflict' });
    expect(await bookOf(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('creates an earlier deal in Twenty, at the stage matched to its own, with the partner and the customer added there', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.fabReseller, customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example', name: 'Kestrel pilot', value: 3000, stage: 'first_call' }] });
    const dealId = w.earlier[0]!;
    const out = value(await crmCreateDeal(w.deps, owner, { companyId, dealId }));
    const deal = out.snapshot.value.deals.find((d) => d.id === dealId)!;
    const inCrm = value(await w.crm.deal(deal.crmId!))!;
    const fabrikam = value(await w.crm.findCompanies({ website: 'fabrikam.example', name: '' }))[0]!;
    expect(inCrm).toMatchObject({ name: 'Kestrel pilot', stage: 'SCREENING', amount: { value: 3000, currency: 'EUR' }, partnerCompanyIds: [fabrikam.id] });
    expect(inCrm.company).toMatchObject({ name: 'Kestrel Bakery', website: 'kestrel.example' });
    expect(deal).toMatchObject({ partnerId: w.fabReseller, stage: 'first_call', value: 3000 });
    const crmRows = out.snapshot.value.crm;
    expect(crmRows.filter((r) => r.kind === 'made').map((r) => [r.crmId, r.desk])).toEqual([[inCrm.id, '']]);
    expect(crmRows.filter((r) => r.kind === 'partner').map((r) => r.desk)).toContain(w.fabrikam);
    expect(events(w)).toEqual([['crm.createDeal', [dealId]], ['crm.sync', [dealId]]]);
  });

  it('creates none when no Twenty stage is matched to the deal’s stage, and changes nothing in Twenty', async () => {
    const stages = STAGES.map((s) => (s.crmValue === 'MEETING' ? { ...s, desk: 'first_call' } : s));
    const w = await world({ stages, earlier: (ids) => [{ partnerId: ids.fabReseller, customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example', stage: 'demo' }] });
    const requests = w.crm.requests;
    expect(await crmCreateDeal(w.deps, owner, { companyId, dealId: w.earlier[0]! }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.CRM_NO_STAGE_FOR('Twenty', 'Demo') });
    expect(w.crm.requests).toBe(requests);
  });

  it('a won earlier deal stays as history: neither linked nor created', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example', status: 'won' }] });
    expect(await crmCreateDeal(w.deps, owner, { companyId, dealId: w.earlier[0]! })).toEqual({ ok: false, error: 'invalid', message: COPY.REGISTRATION_ONTO_CLOSED });
    expect(await crmLinkDeal(w.deps, owner, { companyId, dealId: w.earlier[0]!, crmDealId: 'opp-free' }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.REGISTRATION_ONTO_CLOSED });
  });

  it('when the Deals file refuses after Create, the new deal goes to Twenty’s trash', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example' }] });
    const created = vi.spyOn(w.crm, 'createDeal');
    w.deps.dealBooks.applyMany = async () => ({ ok: false, error: 'unavailable', message: COPY.CONFLICT });
    expect(await crmCreateDeal(w.deps, owner, { companyId, dealId: w.earlier[0]! })).toMatchObject({ ok: false, error: 'unavailable' });
    const crmId = await madeId(created);
    expect(await w.crm.deal(crmId)).toEqual({ ok: true, value: null });
  });

  it('when the Deals file refuses after Link, the partner set in Twenty is cleared again', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example' }] });
    w.deps.dealBooks.applyMany = async () => ({ ok: false, error: 'unavailable', message: COPY.CONFLICT });
    expect(await crmLinkDeal(w.deps, owner, { companyId, dealId: w.earlier[0]!, crmDealId: 'opp-free' })).toMatchObject({ ok: false, error: 'unavailable' });
    expect(value(await w.crm.deal('opp-free'))!.partnerCompanyIds).toEqual([]);
  });
});

describe('removeDeal with Twenty connected', () => {
  /** The world with Northwind expansion on the list, and rows of it on the CRM tab: made by Desk, a pick, a problem. */
  async function withRows() {
    const w = await world();
    const dealId = await deskIdOf(w, 'opp-lit');
    const rows = [
      { kind: 'made', desk: '' }, { kind: 'pick', desk: w.litReseller }, { kind: 'problem', desk: 'same:d_aaaaaa' }, { kind: 'kept', desk: '{}' },
    ].map((row, i) => ({ kind: 'crmPut' as const, row: { id: `cr_rm000${i}`, crmId: 'opp-lit', crmName: 'Northwind expansion', ...row } as never }));
    const out = await w.deps.dealBooks.applyMany({ fileId: w.fileId }, rows, { now: TEST_NOW, actor: 'Test' });
    if (!out.ok) throw new Error('rows');
    return { ...w, dealId };
  }

  it('Also delete it: to Twenty’s trash, and the deal and its rows on the CRM tab leave Desk', async () => {
    const w = await withRows();
    const out = value(await removeDeal(w.deps, owner, { companyId, id: w.dealId, inCrm: 'delete' }));
    expect(await w.crm.deal('opp-lit')).toEqual({ ok: true, value: null });
    const book = await bookOf(w);
    expect(out.snapshot.value).toEqual(book);
    expect(book.deals.some((d) => d.id === w.dealId)).toBe(false);
    expect(book.crm.filter((r) => r.crmId === 'opp-lit')).toEqual([]);
    expect(book.crm.filter((r) => r.kind === 'stage')).toHaveLength(5);
    expect(book.crm.filter((r) => r.kind === 'partner')).toHaveLength(1);
    expect(events(w)).toEqual([['deals.remove', [w.dealId]]]);
  });

  it('Keep it: the partner is cleared in Twenty, and the deal stays off the list after a read', async () => {
    const w = await withRows();
    value(await removeDeal(w.deps, owner, { companyId, id: w.dealId, inCrm: 'keep' }));
    expect(value(await w.crm.deal('opp-lit'))).toMatchObject({ partnerCompanyIds: [], deletedAt: null });
    value(await crmSync(w.deps, owner, { companyId, full: true }));
    const book = await bookOf(w);
    expect(book.deals.some((d) => d.crmId === 'opp-lit')).toBe(false);
    expect(book.crm.filter((r) => r.crmId === 'opp-lit')).toEqual([]);
  });

  it('a 403 from Twenty changes nothing and says the key was refused', async () => {
    const w = await withRows();
    const before = await bookOf(w);
    for (const inCrm of ['delete', 'keep'] as const) {
      w.crm.failNext('forbidden');
      expect(await removeDeal(w.deps, owner, { companyId, id: w.dealId, inCrm })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    }
    expect(await bookOf(w)).toEqual(before);
    expect(value(await w.crm.deal('opp-lit'))!.partnerCompanyIds).toEqual(['crm-lit']);
    expect(connection(w).status).toBe('active');
    expect(w.deps.events.events).toEqual([]);
  });

  it('when the Deals file fails after Twenty took the remove, the answer is the file’s failure, and the next read takes the deal off the list (T5 M5)', async () => {
    for (const inCrm of ['delete', 'keep'] as const) {
      const w = await withRows();
      const failure = { ok: false as const, error: 'unavailable' as const, message: COPY.ACTION_FAILED };
      const applyMany = vi.spyOn(w.deps.dealBooks, 'applyMany').mockResolvedValueOnce(failure);
      expect(await removeDeal(w.deps, owner, { companyId, id: w.dealId, inCrm }), inCrm).toEqual(failure);
      expect(applyMany).toHaveBeenCalledTimes(1);
      // Twenty has it already: in the trash, or without the partner. Desk still lists it, and records nothing.
      const inTwenty = value(await w.crm.deal('opp-lit'));
      expect(inCrm === 'delete' ? inTwenty : inTwenty?.partnerCompanyIds, inCrm).toEqual(inCrm === 'delete' ? null : []);
      expect((await bookOf(w)).deals.some((d) => d.id === w.dealId), inCrm).toBe(true);
      expect(w.deps.events.events, inCrm).toEqual([]);
      // The next read settles it: the deal leaves the list.
      value(await crmSync(w.deps, owner, { companyId, full: true }));
      expect((await bookOf(w)).deals.some((d) => d.crmId === 'opp-lit'), inCrm).toBe(false);
    }
  });

  it('a deal Twenty no longer has, or has in its trash, is removed from Desk all the same', async () => {
    const w = await withRows();
    await w.crm.remove('opp-lit', 'destroy');
    value(await removeDeal(w.deps, owner, { companyId, id: w.dealId, inCrm: 'delete' }));
    expect((await bookOf(w)).deals.some((d) => d.id === w.dealId)).toBe(false);
  });

  it('needs the question’s answer for a deal from Twenty; a Desk deal goes as before, without one', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example' }] });
    const dealId = await deskIdOf(w, 'opp-lit');
    expect(await removeDeal(w.deps, owner, { companyId, id: dealId })).toEqual({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS });
    expect(await removeDeal(w.deps, owner, { companyId, id: dealId, inCrm: 'maybe' })).toMatchObject({ ok: false, error: 'invalid' });
    expect((await bookOf(w)).deals.some((d) => d.id === dealId)).toBe(true);
    const requests = w.crm.requests;
    value(await removeDeal(w.deps, owner, { companyId, id: w.earlier[0]! }));
    expect(w.crm.requests).toBe(requests);
    expect((await bookOf(w)).deals.some((d) => d.id === w.earlier[0])).toBe(false);
  });

  it('while not connected removes a deal from Twenty in Desk only, and asks nothing of Twenty', async () => {
    const w = await withRows();
    await w.deps.crmConnections.deleteForUser('u1');
    const requests = w.crm.requests;
    expect(await removeDeal(w.deps, owner, { companyId, id: w.dealId, inCrm: 'delete' })).toEqual({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS });
    value(await removeDeal(w.deps, owner, { companyId, id: w.dealId }));
    expect((await bookOf(w)).deals.some((d) => d.id === w.dealId)).toBe(false);
    expect(w.crm.requests).toBe(requests);
    expect(value(await w.crm.deal('opp-lit'))!.partnerCompanyIds).toEqual(['crm-lit']);
  });

  it('a refused key removes nothing', async () => {
    const w = await withRows();
    await w.deps.crmConnections.markNeedsKey(connection(w).id);
    expect(await removeDeal(w.deps, owner, { companyId, id: w.dealId, inCrm: 'delete' })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect((await bookOf(w)).deals.some((d) => d.id === w.dealId)).toBe(true);
  });
});

const HUB_KEY = 'pat-eu1-test-key-9876';
/** The default pipeline's stages and the second's, each pipeline's first open stage matched to Registered. */
const HUB_STAGES = [
  ['appointmentscheduled', 'registered'], ['qualifiedtobuy', 'first_call'], ['presentationscheduled', 'demo'], ['decisionmakerboughtin', 'negotiation'],
  ['contractsent', 'negotiation'], ['closedwon', 'won'], ['closedlost', 'lost'],
].map(([id, desk]) => ({ crmValue: `default:${id}`, crmLabel: id!, desk: desk! }));
const P2_STAGES = [['p2open', 'registered'], ['p2won', 'won'], ['p2lost', 'lost']].map(([id, desk]) => ({ crmValue: `p2:${id}`, crmLabel: id!, desk: desk! }));
/** Both pipelines ticked, new deals into `forNew`. */
const BOTH = (forNew: 'default' | 'p2') => [
  { crmId: 'default', crmName: 'Sales Pipeline', forNew: forNew === 'default' }, { crmId: 'p2', crmName: 'Renewals', forNew: forNew === 'p2' },
];

/**
 * The world with a fake HubSpot (`seed`) in place of Twenty: connected, Desk's own field made (every partner gets its
 * choice at the match), both pipelines ticked with new deals into the default one (`pipelines`). Events cleared.
 */
async function hubWorld(options: { seed?: Parameters<typeof createFakeCrm>[0]; earlier?: (ids: Ids) => Record<string, unknown>[]; pipelines?: object[] } = {}) {
  const w = await world({ connect: false, ...(options.earlier ? { earlier: options.earlier } : {}) });
  const crm = createFakeCrm({ kind: 'hubspot', companies: [NORTHWIND], ...options.seed });
  w.deps.crmFor = () => crm;
  value(await crmConnect(w.deps, owner, { companyId, kind: 'hubspot', key: HUB_KEY }));
  value(await crmSetUp(w.deps, owner, { companyId, lostStage: false, field: { make: 'Partner' } }));
  value(await crmMatch(w.deps, owner, { companyId, stages: [...HUB_STAGES, ...P2_STAGES], partners: [], pipelines: options.pipelines ?? BOTH('default') }));
  const fileId = (await w.deps.directory.dealBook(companyId))!.fileId;
  w.deps.events.events.length = 0;
  return { ...w, crm, fileId };
}

describe('HubSpot: Create and Link', () => {
  /** A company added in Desk after the match, with a reseller type and a seller: so it has no choice yet. */
  async function gullOf(w: World) {
    const add = async (entity: string, values: Record<string, unknown>) =>
      value(await changePartner(w.deps, owner, { companyId, change: { kind: 'add', entity, values } as never })).entityId!;
    const account = await add('account', { company: 'Gull Supplies', website: 'gull.example' });
    const seller = await add('person', { accountId: account, name: 'Gus Hale', role: 'seller', email: 'gus@gull.example' });
    const reseller = await add('partner', { accountId: account, partnerType: 'reseller' });
    w.deps.events.events.length = 0;
    return { account, seller, reseller };
  }
  const partnerRows = (book: DealBook) => book.crm.filter((r) => r.kind === 'partner').map((r) => [r.crmId, r.crmName, r.desk]);

  it('creates an accepted deal in the pipeline for new deals, at its stage matched to Registered', async () => {
    const w = await hubWorld({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example', stage: 'demo' }] });
    expect((await bookOf(w)).crm.filter((r) => r.kind === 'pipeline').map((r) => [r.crmId, r.desk])).toEqual([['default', 'new'], ['p2', 'partners']]);
    const created = vi.spyOn(w.crm, 'createDeal');
    const first = await lenasNorthwind(w);
    value(await accept(w, first, { mode: 'create' }));
    expect(created.mock.calls[0]![0]).toMatchObject({ stage: 'default:appointmentscheduled', partnerCompanyId: w.litware, amount: { value: 8000, currency: 'EUR' } });

    // New deals into Renewals: its stage matched to Registered, though the default pipeline's comes first on the CRM tab.
    value(await crmMatch(w.deps, owner, { companyId, stages: [...HUB_STAGES, ...P2_STAGES], partners: [], pipelines: BOTH('p2') }));
    const second = await register(w, w.fabReseller, w.sara, { customer: 'Osprey Tools', customerWebsite: 'osprey.example' });
    value(await accept(w, second, { mode: 'create' }));
    expect(created.mock.calls[1]![0]).toMatchObject({ stage: 'p2:p2open', partnerCompanyId: w.fabrikam });

    // Create never puts a deal into another pipeline: Renewals has no stage matched to Demo, so none is made (Review Focus 5).
    const requests = w.crm.requests;
    expect(await crmCreateDeal(w.deps, owner, { companyId, dealId: w.earlier[0]! }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.CRM_NO_STAGE_FOR('HubSpot', 'Demo') });
    expect(w.crm.requests).toBe(requests);
  });

  it('gives a partner its choice before the first deal Desk creates for it', async () => {
    const w = await hubWorld();
    const gull = await gullOf(w);
    expect(partnerRows(await bookOf(w)).map((r) => r[2])).not.toContain(gull.account);
    const put = vi.spyOn(w.crm.choices!, 'put');
    const created = vi.spyOn(w.crm, 'createDeal');
    const id = await register(w, gull.reseller, gull.seller, { customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example', name: 'Kestrel pilot' });
    const out = value(await accept(w, id, { mode: 'create' }));
    expect(put).toHaveBeenCalledWith([{ value: gull.account, label: 'Gull Supplies', hidden: false }], expect.objectContaining({ until: Date.parse(TEST_NOW) + 40_000 }));
    expect(put.mock.invocationCallOrder[0]!).toBeLessThan(created.mock.invocationCallOrder[0]!);
    expect(created.mock.calls[0]![0]).toMatchObject({ partnerCompanyId: gull.account, stage: 'default:appointmentscheduled' });
    expect(value(await w.crm.choices!.list())).toContainEqual({ value: gull.account, label: 'Gull Supplies', hidden: false });
    // The choice's row, with the deal: the deal comes in under Gull at the read back.
    const book = await bookOf(w);
    expect(partnerRows(book)).toContainEqual([gull.account, 'Gull Supplies', gull.account]);
    expect(book.deals.find((d) => d.id === out.dealId)).toMatchObject({ partnerId: gull.reseller, crmId: expect.any(String) });
    expect(book.crm.filter((r) => r.kind === 'problem')).toEqual([]);
    expect(events(w)).toEqual([['registrations.accept', [id, out.dealId]], ['crm.sync', [out.dealId]]]);
  });

  it('links a deal for a partner with no choice yet: its new choice first, then set on the deal', async () => {
    const w = await hubWorld({ seed: { companies: [NORTHWIND], deals: [crmDeal('hub-free', { name: 'Northwind rollout', company: NORTHWIND, stage: 'default:qualifiedtobuy', updatedAt: at(1) })] } });
    const gull = await gullOf(w);
    const id = await register(w, gull.reseller, gull.seller, { customer: 'Northwind', customerWebsite: 'northwind.example' });
    value(await accept(w, id, { mode: 'link', crmDealId: 'hub-free' }));
    expect(value(await w.crm.deal('hub-free'))!.partnerCompanyIds).toEqual([gull.account]);
    expect(partnerRows(await bookOf(w))).toContainEqual([gull.account, 'Gull Supplies', gull.account]);
  });

  it('names a HubSpot deal’s stage as the CRM tab has it, and none for a stage of a pipeline that isn’t ticked: never HubSpot’s own id', async () => {
    const w = await hubWorld({
      seed: { companies: [NORTHWIND], deals: [
        crmDeal('hub-sales', { name: 'Northwind rollout', company: NORTHWIND, stage: 'default:qualifiedtobuy', updatedAt: at(1) }),
        crmDeal('hub-renew', { name: 'Northwind renewal', company: NORTHWIND, stage: 'p2:p2open', ownerName: '', updatedAt: at(2) }),
      ] },
      pipelines: [{ crmId: 'default', crmName: 'Sales Pipeline', forNew: true }],
    });
    const out = value(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: w.litReseller }));
    expect(out.deals.map((d) => [d.id, d.stageLabel, d.ownerName])).toEqual([['hub-renew', '', ''], ['hub-sales', 'Qualified To Buy', 'Ruth Meyer']]);
  });

  it('a choice update HubSpot refuses is a refused key, and nothing is written there or in Desk', async () => {
    const w = await hubWorld();
    const gull = await gullOf(w);
    const id = await register(w, gull.reseller, gull.seller, { customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example' });
    const before = await bookOf(w);
    const writes = [vi.spyOn(w.crm, 'createCompany'), vi.spyOn(w.crm, 'createDeal'), vi.spyOn(w.crm, 'findCompanies')];
    w.crm.failChoicesNext('forbidden');
    expect(await accept(w, id, { mode: 'create' })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('HubSpot') });
    expect(connection(w).status).toBe('needs_key');
    for (const spy of writes) expect(spy).not.toHaveBeenCalled();
    expect(await bookOf(w)).toEqual(before);
  });

  it('a partner whose name HubSpot has as a choice already gets no deal there: says so, nothing else written (Ruling 8)', async () => {
    const w = await hubWorld();
    const gull = await gullOf(w);
    // A choice with Gull's name the field has already (an old hidden one, say).
    await w.crm.partner({ id: 'x-gull', name: 'Gull Supplies' });
    const id = await register(w, gull.reseller, gull.seller, { customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example' });
    const before = await bookOf(w);
    const writes = [vi.spyOn(w.crm, 'createCompany'), vi.spyOn(w.crm, 'createDeal')];
    expect(await accept(w, id, { mode: 'create' })).toEqual({ ok: false, error: 'invalid', message: COPY.HUBSPOT_CHOICE_TAKEN('Gull Supplies') });
    for (const spy of writes) expect(spy).not.toHaveBeenCalled();
    expect(await bookOf(w)).toEqual(before);
    expect(connection(w).status).toBe('active');
  });

  it('a deal in a currency the HubSpot account doesn’t have is refused with the steps to add it (Ruling 11)', async () => {
    const w = await hubWorld({ seed: { companies: [NORTHWIND], currencies: ['USD'] } });
    const id = await lenasNorthwind(w);
    const before = await bookOf(w);
    expect(await accept(w, id, { mode: 'create' })).toEqual({ ok: false, error: 'invalid', message: COPY.HUBSPOT_CURRENCY_MISSING('EUR') });
    expect(await bookOf(w)).toEqual(before);
    expect(connection(w).status).toBe('active');
  });

  it('a refused currency is found before anything is written there: no choice put, no company made (Ruling 33)', async () => {
    const w = await hubWorld({ seed: { companies: [NORTHWIND], currencies: ['USD'] } });
    // A partner with no choice yet, and a customer HubSpot doesn't have: both would be written before the deal.
    const gull = await gullOf(w);
    const id = await register(w, gull.reseller, gull.seller, { customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example', value: 6000 });
    const before = await bookOf(w);
    const choices = value(await w.crm.choices!.list());
    const writes = [vi.spyOn(w.crm.choices!, 'put'), vi.spyOn(w.crm, 'createCompany'), vi.spyOn(w.crm, 'createDeal'), vi.spyOn(w.crm, 'findCompanies')];
    expect(await accept(w, id, { mode: 'create' })).toEqual({ ok: false, error: 'invalid', message: COPY.HUBSPOT_CURRENCY_MISSING('EUR') });
    for (const spy of writes) expect(spy).not.toHaveBeenCalled();
    expect(value(await w.crm.choices!.list())).toEqual(choices);
    expect(await bookOf(w)).toEqual(before);
    expect(connection(w).status).toBe('active');
  });

  it('keeps a deal Desk wrote seconds before the full pass on the list, though HubSpot’s search doesn’t show it yet', async () => {
    const w = await hubWorld();
    const id = await lenasNorthwind(w);
    const out = value(await accept(w, id, { mode: 'create' }));
    const crmId = (await bookOf(w)).deals.find((d) => d.id === out.dealId)!.crmId!;
    // HubSpot's search shows a change 4 to 6 seconds late: neither its changes nor its list of partner deals have it yet.
    const late: typeof w.crm = {
      ...w.crm,
      changedSince: async (...args) => {
        const page = await w.crm.changedSince(...args);
        return page.ok ? { ok: true, value: { ...page.value, deals: page.value.deals.filter((d) => d.id !== crmId) } } : page;
      },
      partnerDealIds: async (...args) => {
        const ids = await w.crm.partnerDealIds(...args);
        return ids.ok ? { ok: true, value: ids.value.filter((x) => x !== crmId) } : ids;
      },
    };
    w.deps.crmFor = () => late;
    const asked = vi.spyOn(late, 'deal');
    const later = (seconds: number) => ({ ...w.deps, clock: () => new Date(Date.parse(TEST_NOW) + seconds * 1000).toISOString() });
    value(await crmSync(later(10), owner, { companyId, full: true }));
    let book = await bookOf(w);
    expect(book.deals.find((d) => d.id === out.dealId)).toMatchObject({ crmId });
    expect(book.crm.filter((r) => r.kind === 'kept')).toEqual([]);
    expect(asked).not.toHaveBeenCalledWith(crmId, expect.anything());

    // A minute on, HubSpot's list shows every change it has: a deal still not on it leaves the list, as any other.
    value(await crmSync(later(61), owner, { companyId, full: true }));
    book = await bookOf(w);
    expect(book.deals.find((d) => d.id === out.dealId)).toBeUndefined();
    expect(book.crm.filter((r) => r.kind === 'kept').map((r) => r.crmId)).toEqual([crmId]);
  });
});

describe('a company server’s members', () => {
  const WORKSPACE = 'ws_aaaaaaaaaa';
  const admin: Actor = { kind: 'owner', userId: WORKSPACE, displayName: 'Anna', member: { personId: 'u_anna', role: 'admin' } };
  const manager: Actor = { kind: 'owner', userId: WORKSPACE, displayName: 'Ben', member: { personId: 'u_ben', role: 'partnerManager' } };

  it('a partner manager accepts into the Twenty the admin connected, and removes a deal from it', async () => {
    const w = await world({ as: admin });
    expect(connection(w).userId).toBe(WORKSPACE);
    const id = await lenasNorthwind(w);
    const out = value(await acceptRegistration(w.deps, manager, {
      companyId, id, expectedUpdatedAt: await stampOfRegistration(w, id), crm: { mode: 'link', crmDealId: 'opp-free' },
    }));
    expect(value(await w.crm.deal('opp-free'))!.partnerCompanyIds).toEqual(['crm-lit']);
    expect(value(await crmCustomerMatches(w.deps, manager, { companyId, website: 'northwind.example', partnerId: w.litReseller })).lookedUp).toBe(true);
    value(await removeDeal(w.deps, manager, { companyId, id: await deskIdOf(w, 'opp-lit'), inCrm: 'delete' }));
    expect(await w.crm.deal('opp-lit')).toEqual({ ok: true, value: null });
    expect((await bookOf(w)).deals.find((d) => d.id === out.dealId)).toMatchObject({ crmId: 'opp-free' });
    expect(w.deps.events.events.map((e) => [e.command, e.actorUserId])).toContainEqual(['deals.remove', 'u_ben']);
  });
});

describe('who may write to Twenty', () => {
  it('no agent runs any of the new commands, at any level', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example' }] });
    const requests = w.crm.requests;
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(await crmCustomerMatches(w.deps, agent(level), { companyId, website: 'northwind.example', partnerId: w.litReseller })).toEqual(FORBIDDEN);
      expect(await crmEarlierDeals(w.deps, agent(level), { companyId })).toEqual(FORBIDDEN);
      expect(await crmLinkDeal(w.deps, agent(level), { companyId, dealId: w.earlier[0]!, crmDealId: 'opp-free' })).toEqual(FORBIDDEN);
      expect(await crmCreateDeal(w.deps, agent(level), { companyId, dealId: w.earlier[0]! })).toEqual(FORBIDDEN);
    }
    expect(w.crm.requests).toBe(requests);
  });

  it('while disconnected, the new commands answer not connected and send nothing to Twenty (T6 M6)', async () => {
    const w = await world({ earlier: (ids) => [{ partnerId: ids.litReseller, customer: 'Northwind', customerWebsite: 'northwind.example' }] });
    value(await crmDisconnect(w.deps, owner, { companyId }));
    const requests = w.crm.requests;
    const before = await bookOf(w);
    w.deps.events.events.length = 0;
    const notConnected = { ok: false, error: 'not_found', message: COPY.GONE };
    expect(await crmCustomerMatches(w.deps, owner, { companyId, website: 'northwind.example', partnerId: w.litReseller })).toEqual(notConnected);
    expect(await crmEarlierDeals(w.deps, owner, { companyId })).toEqual(notConnected);
    expect(await crmLinkDeal(w.deps, owner, { companyId, dealId: w.earlier[0]!, crmDealId: 'opp-free' })).toEqual(notConnected);
    expect(await crmCreateDeal(w.deps, owner, { companyId, dealId: w.earlier[0]! })).toEqual(notConnected);
    expect(w.crm.requests).toBe(requests);
    expect(await bookOf(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
    expect(value(await w.crm.deal('opp-free'))!.partnerCompanyIds).toEqual([]);
  });

  it('refuses another company and input it doesn’t know', async () => {
    const w = await world();
    expect(await crmEarlierDeals(w.deps, owner, { companyId: 'co_bbbbbbbbbb' })).toEqual(FORBIDDEN);
    expect(await crmEarlierDeals(w.deps, owner, { companyId, extra: 1 })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crmLinkDeal(w.deps, owner, { companyId, dealId: 'd_aaaaaa' })).toMatchObject({ ok: false, error: 'invalid' });
  });
});
