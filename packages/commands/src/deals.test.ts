import { describe, expect, it, vi } from 'vitest';
import { MAX_DEAL_ROWS, newCompanyFacts } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { StoreFailure } from '@partner-desk/storage';
import { ownerOf, type Actor } from './actor';
import type { PartnerLink } from './directory';
import { addDeal, changeDeal, crmWrites, importDeals, readDeals, recreateDealBook, removeDeal, setDealFlow } from './deals';
import { changePartner, readPartners } from './partners';
import { FORBIDDEN, NOT_FOUND_FILE } from './result';
import { makeTestDeps, TEST_NOW } from './testing';

const companyId = 'co_aaaaaaaaaa';
const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
  kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
});
/** A company server's viewer: the workspace's files, read only. */
const viewer: Actor = { kind: 'owner', userId: 'u1', displayName: 'Vera', member: { personId: 'u_vera', role: 'viewer' } };
const link: Actor = { kind: 'link', userId: 'u1', linkId: 'ml_1', mapId: 'map_1', personId: 'pe_1', side: 'partner', name: 'Lena' };

/** A company with a reseller partner (Acme, with Lena), and another company (Beta, with Tom). Events cleared. */
async function setup() {
  const deps = makeTestDeps({ companies: { u1: companyId, u2: 'co_bbbbbbbbbb', u3: companyId } });
  await readPartners(deps, owner, { companyId });
  const account = async (company: string) => {
    const r = await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'account', values: { company } } });
    if (!r.ok || !r.value.entityId) throw new Error('setup');
    return r.value.entityId;
  };
  const person = async (accountId: string, name: string) => {
    const r = await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'person', values: { accountId, name } } });
    if (!r.ok || !r.value.entityId) throw new Error('setup');
    return r.value.entityId;
  };
  const acme = await account('Acme');
  const beta = await account('Beta');
  const lena = await person(acme, 'Lena Ortiz');
  const tom = await person(beta, 'Tom Berg');
  const added = await changePartner(deps, owner, {
    companyId, change: { kind: 'add', entity: 'partner', values: { accountId: acme, partnerType: 'reseller' } },
  });
  if (!added.ok || !added.value.entityId) throw new Error('setup');
  deps.events.events.length = 0;
  return { deps, partnerId: added.value.entityId, lena, tom };
}

type World = Awaited<ReturnType<typeof setup>>;

const values = (partnerId: string, extra: Record<string, unknown> = {}) => ({ partnerId, customer: 'Kestrel Bakery', name: 'Rollout', ...extra });

/** The world with one deal in its Deals file. Events cleared. */
async function withDeal() {
  const world = await setup();
  const added = await addDeal(world.deps, owner, { companyId, values: values(world.partnerId, { value: 12000 }) });
  if (!added.ok) throw new Error('setup');
  world.deps.events.events.length = 0;
  return { ...world, dealId: added.value.entityId, fileId: (await world.deps.directory.dealBook(companyId))!.fileId };
}

async function dealsIn(world: World) {
  const entry = await world.deps.directory.dealBook(companyId);
  if (!entry) return null;
  const read = await world.deps.dealBooks.read({ fileId: entry.fileId });
  if (!read.ok) throw new Error('unreadable');
  return read.snapshot.value.deals;
}

describe('readDeals', () => {
  it('answers an empty book for a company without a Deals file, makes no file and records nothing', async () => {
    const { deps } = await setup();
    let created = 0;
    const create = deps.dealBooks.create.bind(deps.dealBooks);
    deps.dealBooks.create = async (...args) => { created++; return create(...args); };
    expect(await readDeals(deps, owner, { companyId })).toEqual({ ok: true, value: { value: { companyId, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] } });
    expect(await deps.directory.dealBook(companyId)).toBeNull();
    expect(created).toBe(0);
    expect(deps.events.events).toEqual([]);
  });

  it('reads the deals and records nothing', async () => {
    const { deps, dealId } = await withDeal();
    const r = await readDeals(deps, owner, { companyId });
    expect(r.ok && r.value.value.deals.map((d) => d.id)).toEqual([dealId]);
    expect(r.ok && r.value.value.companyId).toBe(companyId);
    expect(deps.events.events).toEqual([]);
  });

  it('with withCurrency and no Company facts file answers currency null, makes no file in any store and records nothing', async () => {
    const { deps, dealId } = await withDeal();
    let created = 0;
    for (const store of Object.values(deps) as unknown[]) {
      const s = store as { create?: (...args: unknown[]) => Promise<unknown> } | null;
      if (s && typeof s.create === 'function') {
        const create = s.create.bind(s);
        s.create = async (...args: unknown[]) => { created++; return create(...args); };
      }
    }
    const r = await readDeals(deps, owner, { companyId, withCurrency: true });
    expect(r.ok && r.value.currency).toBeNull();
    expect(r.ok && r.value.value.deals.map((d) => d.id)).toEqual([dealId]);
    expect(await deps.directory.companyFacts(companyId)).toBeNull();
    expect(created).toBe(0);
    expect(deps.events.events).toEqual([]);
  });

  it('with withCurrency and no Deals file answers currency null without reading Company facts', async () => {
    const { deps } = await setup();
    const made = await deps.companyFacts.create(ownerOf(owner), companyId, { ...newCompanyFacts(companyId), currency: 'USD' });
    await deps.directory.addCompanyFacts({ companyId, ownerUserId: owner.userId, fileId: made.fileId });
    const factsRead = vi.spyOn(deps.companyFacts, 'read');
    const factsEntry = vi.spyOn(deps.directory, 'companyFacts');
    const r = await readDeals(deps, owner, { companyId, withCurrency: true });
    expect(r).toEqual({ ok: true, value: { value: { companyId, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [], currency: null } });
    expect(factsRead).not.toHaveBeenCalled();
    expect(factsEntry).not.toHaveBeenCalled();
  });

  it('with withCurrency answers the Company facts file’s currency, and without it no currency at all', async () => {
    const { deps } = await withDeal();
    const made = await deps.companyFacts.create(ownerOf(owner), companyId, { ...newCompanyFacts(companyId), currency: 'USD' });
    await deps.directory.addCompanyFacts({ companyId, ownerUserId: owner.userId, fileId: made.fileId });
    const r = await readDeals(deps, owner, { companyId, withCurrency: true });
    expect(r.ok && r.value.currency).toBe('USD');
    const plain = await readDeals(deps, owner, { companyId });
    expect(plain.ok && 'currency' in plain.value).toBe(false);
    expect(deps.events.events).toEqual([]);
  });

  it('with withCurrency answers null when the Company facts read throws, and the deals still come', async () => {
    const { deps, dealId } = await withDeal();
    const made = await deps.companyFacts.create(ownerOf(owner), companyId, newCompanyFacts(companyId));
    await deps.directory.addCompanyFacts({ companyId, ownerUserId: owner.userId, fileId: made.fileId });
    vi.spyOn(deps.companyFacts, 'read').mockRejectedValue(new Error('boom'));
    const r = await readDeals(deps, owner, { companyId, withCurrency: true });
    expect(r.ok && r.value.currency).toBeNull();
    expect(r.ok && r.value.value.deals.map((d) => d.id)).toEqual([dealId]);
  });

  it('calls bad input invalid', async () => {
    const { deps } = await setup();
    expect(await readDeals(deps, owner, { companyId, extra: 1 })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await readDeals(deps, owner, { companyId: 'x' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await readDeals(deps, owner, { companyId, withCurrency: false })).toMatchObject({ ok: false, error: 'invalid' });
  });
});

describe('addDeal', () => {
  it('the first add by the owner makes the file and its directory row, then adds, with an id-only event', async () => {
    const world = await setup();
    const { deps, partnerId, lena } = world;
    const r = await addDeal(deps, owner, { companyId, values: values(partnerId, { partnerOwnerId: lena }) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const entry = await deps.directory.dealBook(companyId);
    expect(entry).toMatchObject({ ownerUserId: 'u1' });
    expect(r.value.snapshot.value.deals).toEqual([expect.objectContaining({
      id: r.value.entityId, partnerId, customer: 'Kestrel Bakery', partnerOwnerId: lena, updatedBy: 'Ruth', updatedAt: TEST_NOW,
    })]);
    expect(await dealsIn(world)).toHaveLength(1);
    expect(deps.events.events).toEqual([expect.objectContaining({
      command: 'deals.add', actorKind: 'owner', actorUserId: 'u1', fileId: entry!.fileId, entityIds: [r.value.entityId],
    })]);
    expect(JSON.stringify(deps.events.events)).not.toContain('Kestrel');
  });

  it('a later add goes to the same file', async () => {
    const world = await withDeal();
    const r = await addDeal(world.deps, owner, { companyId, values: values(world.partnerId, { customer: 'Osprey Tools' }) });
    expect(r.ok && r.value.snapshot.value.deals).toHaveLength(2);
    expect((await world.deps.directory.dealBook(companyId))!.fileId).toBe(world.fileId);
  });

  it('two first adds at once end with one file: the loser’s is thrown away', async () => {
    const world = await setup();
    const { deps, partnerId } = world;
    const created: string[] = [];
    const discarded: string[] = [];
    const real = deps.dealBooks;
    let n = 0;
    deps.dealBooks = {
      ...real,
      read: real.read.bind(real),
      apply: real.apply.bind(real),
      applyMany: real.applyMany.bind(real),
      urlFor: real.urlFor.bind(real),
      create: async (...args) => {
        const out = await real.create(...args);
        created.push(out.fileId);
        // Both creates finish before either directory write.
        n++;
        while (n < 2) await new Promise((r) => setTimeout(r, 1));
        return out;
      },
      discard: async (ref) => { discarded.push(ref.fileId); return real.discard(ref); },
    };
    const [a, b] = await Promise.all([
      addDeal(deps, owner, { companyId, values: values(partnerId, { customer: 'Kestrel Bakery' }) }),
      addDeal(deps, owner, { companyId, values: values(partnerId, { customer: 'Osprey Tools' }) }),
    ]);
    expect(a.ok && b.ok).toBe(true);
    const winner = (await deps.directory.dealBook(companyId))!.fileId;
    expect(created).toHaveLength(2);
    expect(created).toContain(winner);
    expect(discarded).toHaveLength(1);
    expect(discarded[0]).not.toBe(winner);
    expect((await real.read({ fileId: discarded[0]! })).ok).toBe(false);
    expect((await dealsIn(world))!.map((d) => d.customer).sort()).toEqual(['Kestrel Bakery', 'Osprey Tools']);
  });

  it('refuses a partner that is not a Partners row of this company, and makes no file', async () => {
    const world = await setup();
    const r = await addDeal(world.deps, owner, { companyId, values: values('p_nothere') });
    expect(r).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.PARTNER_GONE } });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
    expect(world.deps.events.events).toEqual([]);
  });

  it('refuses a partner’s owner who is not a person of that partner’s account', async () => {
    const world = await withDeal();
    for (const partnerOwnerId of [world.tom, 'pe_nobody']) {
      const r = await addDeal(world.deps, owner, { companyId, values: values(world.partnerId, { partnerOwnerId }) });
      expect(r).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerOwnerId: COPY.GONE } });
    }
    expect(await dealsIn(world)).toHaveLength(1);
    expect(world.deps.events.events).toEqual([]);
  });

  it('refuses a deal core refuses, and makes no file', async () => {
    const world = await setup();
    const r = await addDeal(world.deps, owner, { companyId, values: values(world.partnerId, { customer: '' }) });
    expect(r).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { customer: expect.any(String) } });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
  });

  it('is refused with the store’s own error when the Partners file can’t be read, and writes nothing', async () => {
    const world = await setup();
    await world.deps.partnerBooks.discard({ fileId: world.deps.directory.books.get(companyId)!.fileId });
    const r = await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) });
    expect(r).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
    expect(world.deps.events.events).toEqual([]);
  });

  it('is not found for a company with no Partners file', async () => {
    const deps = makeTestDeps({ companies: { u1: companyId } });
    expect(await addDeal(deps, owner, { companyId, values: values('p_1') })).toEqual(NOT_FOUND_FILE);
    expect(await deps.directory.dealBook(companyId)).toBeNull();
  });
});

describe('changeDeal', () => {
  it('changes a deal and records an event deals.change with the deal’s id and no content', async () => {
    const world = await withDeal();
    const r = await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { nextStep: 'Send the price list', status: 'won' } });
    expect(r.ok && r.value.snapshot.value.deals[0]).toMatchObject({ nextStep: 'Send the price list', status: 'won', closedOn: TEST_NOW.slice(0, 10) });
    expect(world.deps.events.events).toEqual([expect.objectContaining({
      command: 'deals.change', actorKind: 'owner', fileId: world.fileId, entityIds: [world.dealId],
    })]);
    const json = JSON.stringify(world.deps.events.events);
    expect(json).not.toContain('price list');
    expect(json).not.toContain('Kestrel');
  });

  it('sets the partner’s owner to a person of that partner’s account, and refuses anyone else', async () => {
    const world = await withDeal();
    const good = await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { partnerOwnerId: world.lena } });
    expect(good.ok && good.value.snapshot.value.deals[0]!.partnerOwnerId).toBe(world.lena);
    world.deps.events.events.length = 0;
    const bad = await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { partnerOwnerId: world.tom } });
    expect(bad).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerOwnerId: COPY.GONE } });
    expect((await dealsIn(world))![0]!.partnerOwnerId).toBe(world.lena);
    expect(world.deps.events.events).toEqual([]);
  });

  it('reads the Partners file only for a patch that sets the partner’s owner', async () => {
    const world = await withDeal();
    let reads = 0;
    const read = world.deps.partnerBooks.read.bind(world.deps.partnerBooks);
    world.deps.partnerBooks.read = async (ref) => { reads++; return read(ref); };
    expect((await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { nextStep: 'Call' } })).ok).toBe(true);
    expect((await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { partnerOwnerId: null } })).ok).toBe(true);
    expect(reads).toBe(0);
    expect((await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { partnerOwnerId: world.lena } })).ok).toBe(true);
    expect(reads).toBe(1);
  });

  it('keeps the deal with its partner, passes a conflict and a gone deal through, and records nothing', async () => {
    const world = await withDeal();
    expect(await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { partnerId: 'p_other' } }))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.DEAL_PARTNER_FIXED } });
    expect(await changeDeal(world.deps, owner, {
      companyId, id: world.dealId, patch: { nextStep: 'x' }, expectedUpdatedAt: '2020-01-01T00:00:00.000Z',
    })).toMatchObject({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(await changeDeal(world.deps, owner, { companyId, id: 'd_gone00', patch: { nextStep: 'x' } })).toMatchObject({ ok: false, error: 'not_found' });
    expect(world.deps.events.events).toEqual([]);
  });

  it('is not found for a company with no Deals file', async () => {
    const world = await setup();
    expect(await changeDeal(world.deps, owner, { companyId, id: 'd_1', patch: { nextStep: 'x' } })).toEqual(NOT_FOUND_FILE);
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
  });
});

describe('setDealFlow', () => {
  const NONE = { registered: null, first_call: null, demo: null, negotiation: null };
  const input = (partnerId: string, leads: Record<string, unknown> = {}, expectedUpdatedAt: string | null = null) =>
    ({ companyId, partnerId, leads: { ...NONE, ...leads }, expectedUpdatedAt });
  async function flowsIn(world: World) {
    const entry = await world.deps.directory.dealBook(companyId);
    if (!entry) return null;
    const read = await world.deps.dealBooks.read({ fileId: entry.fileId });
    if (!read.ok) throw new Error('unreadable');
    return read.snapshot.value.dealFlows;
  }

  it('setDealFlow records deals.setFlow with the partner’s id only', async () => {
    const world = await withDeal();
    const r = await setDealFlow(world.deps, owner, input(world.partnerId, { registered: 'partner', demo: 'together', negotiation: 'us' }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [flow] = r.value.snapshot.value.dealFlows;
    expect(flow).toEqual({
      id: expect.stringMatching(/^df_/), partnerId: world.partnerId, registered: 'partner', first_call: null, demo: 'together', negotiation: 'us',
      updatedAt: TEST_NOW, updatedBy: 'Ruth',
    });
    expect(r.value.snapshot.value.companyId).toBe(companyId);
    expect(await flowsIn(world)).toEqual([flow]);
    expect(world.deps.events.events).toEqual([expect.objectContaining({
      command: 'deals.setFlow', actorKind: 'owner', fileId: world.fileId, entityIds: [world.partnerId],
    })]);
    const json = JSON.stringify(world.deps.events.events);
    for (const word of ['together', 'partner"', 'Kestrel', flow!.id]) expect(json).not.toContain(word);
    // From its own time, the same row again.
    const again = await setDealFlow(world.deps, owner, input(world.partnerId, { demo: 'us' }, flow!.updatedAt));
    expect(again.ok && again.value.snapshot.value.dealFlows).toEqual([{ ...flow, registered: null, demo: 'us', negotiation: null }]);
  });

  it('a stale expectedUpdatedAt is a conflict, nothing written', async () => {
    const world = await withDeal();
    const first = await setDealFlow(world.deps, owner, input(world.partnerId, { demo: 'us' }));
    if (!first.ok) throw new Error('setup');
    world.deps.events.events.length = 0;
    const before = await flowsIn(world);
    // The same read again (no agreement then), and a time that isn't the row's.
    expect(await setDealFlow(world.deps, owner, input(world.partnerId, { demo: 'partner' }))).toMatchObject({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(await setDealFlow(world.deps, owner, input(world.partnerId, { demo: 'partner' }, '2020-01-01T00:00:00.000Z')))
      .toMatchObject({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(await flowsIn(world)).toEqual(before);
    expect(world.deps.events.events).toEqual([]);
  });

  it('a partner not in Partners is refused at partnerId', async () => {
    const world = await withDeal();
    expect(await setDealFlow(world.deps, owner, input('p_nothere', { demo: 'us' })))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.PARTNER_GONE } });
    expect(await flowsIn(world)).toEqual([]);
    expect(world.deps.events.events).toEqual([]);
    // Before the first deal too, and then no file is made.
    const empty = await setup();
    expect(await setDealFlow(empty.deps, owner, input('p_nothere', { demo: 'us' })))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.PARTNER_GONE } });
    expect(await empty.deps.directory.dealBook(companyId)).toBeNull();
  });

  it('before the first deal the owner’s set makes the file, an agent’s answers not_found with a message of its own', async () => {
    const agentWorld = await setup();
    // Changed on purpose (final review B1): still file_not_found, so the API's 404 stays, but the message says what to do.
    expect(await setDealFlow(agentWorld.deps, agent('change'), input(agentWorld.partnerId, { demo: 'us' })))
      .toEqual({ ok: false, error: 'file_not_found', message: COPY.AGENT_DEAL_FLOW_FIRST_DEAL });
    expect(await agentWorld.deps.directory.dealBook(companyId)).toBeNull();
    expect(agentWorld.deps.events.events).toEqual([]);

    const world = await setup();
    // A set core refuses makes no file.
    expect(await setDealFlow(world.deps, owner, input(world.partnerId, { demo: 'us' }, '2020-01-01T00:00:00.000Z'))).toMatchObject({ ok: false, error: 'conflict' });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
    const r = await setDealFlow(world.deps, owner, input(world.partnerId, { demo: 'us' }));
    expect(r.ok && r.value.snapshot.value).toMatchObject({ companyId, deals: [], registrations: [], dealFlows: [{ partnerId: world.partnerId, demo: 'us' }] });
    const entry = await world.deps.directory.dealBook(companyId);
    expect(entry).toMatchObject({ ownerUserId: 'u1' });
    expect(world.deps.events.events).toEqual([expect.objectContaining({ command: 'deals.setFlow', fileId: entry!.fileId, entityIds: [world.partnerId] })]);
    // Then the agent may.
    const agentSet = await setDealFlow(world.deps, agent('change'), input(world.partnerId, { demo: 'together' }, TEST_NOW));
    expect(agentSet.ok && agentSet.value.snapshot.value.dealFlows[0]).toMatchObject({ demo: 'together', updatedBy: 'Desk Agent for Ruth' });
  });

  it('agent at change yes, at read no; a viewer no', async () => {
    const world = await withDeal();
    for (const level of ['change', 'propose'] as const) {
      world.deps.events.events.length = 0;
      const current = (await flowsIn(world))![0];
      const r = await setDealFlow(world.deps, agent(level), input(world.partnerId, { demo: level === 'change' ? 'us' : 'partner' }, current?.updatedAt ?? null));
      expect(r.ok, level).toBe(true);
      expect(world.deps.events.events).toEqual([expect.objectContaining({ command: 'deals.setFlow', actorKind: 'agent', entityIds: [world.partnerId] })]);
    }
    world.deps.events.events.length = 0;
    const before = await flowsIn(world);
    const stale = before![0]!.updatedAt;
    expect(await setDealFlow(world.deps, agent('read'), input(world.partnerId, { demo: 'together' }, stale))).toEqual(FORBIDDEN);
    expect(await setDealFlow(world.deps, viewer, input(world.partnerId, { demo: 'together' }, stale))).toEqual(FORBIDDEN);
    expect(await setDealFlow(world.deps, link, input(world.partnerId, { demo: 'together' }, stale))).toEqual(FORBIDDEN);
    expect(await setDealFlow(world.deps, { kind: 'owner', userId: 'u2', displayName: 'Anna' }, input(world.partnerId, { demo: 'together' }, stale))).toEqual(FORBIDDEN);
    expect(await setDealFlow(world.deps, { kind: 'owner', userId: 'u3', displayName: 'Ida' }, input(world.partnerId, { demo: 'together' }, stale))).toEqual(NOT_FOUND_FILE);
    expect(await flowsIn(world)).toEqual(before);
    expect(world.deps.events.events).toEqual([]);
  });

  it('strict input', async () => {
    const world = await withDeal();
    const good = input(world.partnerId, { demo: 'us' });
    const refused: unknown[] = [
      { ...good, extra: 1 },
      { ...good, leads: { ...good.leads, won: 'us' } },
      { ...good, leads: { registered: null, first_call: null, demo: 'us' } },
      { ...good, leads: { ...good.leads, demo: 'boss' } },
      { ...good, leads: { ...good.leads, demo: 'We lead' } },
      { ...good, expectedUpdatedAt: undefined },
      { ...good, expectedUpdatedAt: 'x'.repeat(65) },
      { ...good, partnerId: '' },
      { ...good, partnerId: 'p'.repeat(65) },
      { companyId, partnerId: world.partnerId, leads: good.leads },
    ];
    for (const bad of refused) expect(await setDealFlow(world.deps, owner, bad), JSON.stringify(bad)).toMatchObject({ ok: false, error: 'invalid' });
    expect(await flowsIn(world)).toEqual([]);
    expect(world.deps.events.events).toEqual([]);
  });

  it('changeDeal takes a lead; a move clears it', async () => {
    const world = await withDeal();
    const r = await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { lead: 'partner' } });
    expect(r.ok && r.value.snapshot.value.deals[0]).toMatchObject({ stage: 'registered', lead: 'partner' });
    expect(world.deps.events.events).toEqual([expect.objectContaining({ command: 'deals.change', entityIds: [world.dealId] })]);
    expect(JSON.stringify(world.deps.events.events)).not.toContain('partner"');
    const agentChange = await changeDeal(world.deps, agent('change'), { companyId, id: world.dealId, patch: { lead: 'us' } });
    expect(agentChange.ok && agentChange.value.snapshot.value.deals[0]).toMatchObject({ lead: 'us' });
    const moved = await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { stage: 'demo' } });
    expect(moved.ok && moved.value.snapshot.value.deals[0]).toMatchObject({ stage: 'demo', lead: null });
    const won = await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { status: 'won', lead: 'us' } });
    expect(won).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { lead: COPY.DEAL_LEAD_CLOSED } });
    expect((await dealsIn(world))![0]).toMatchObject({ status: 'open', lead: null });
  });
});

describe('removeDeal', () => {
  it('removes a deal with an id-only event', async () => {
    const world = await withDeal();
    const r = await removeDeal(world.deps, owner, { companyId, id: world.dealId });
    expect(r.ok && r.value.snapshot.value.deals).toEqual([]);
    expect(world.deps.events.events).toEqual([expect.objectContaining({ command: 'deals.remove', fileId: world.fileId, entityIds: [world.dealId] })]);
  });

  it('passes a gone deal through and records nothing', async () => {
    const world = await withDeal();
    expect(await removeDeal(world.deps, owner, { companyId, id: 'd_gone00' })).toMatchObject({ ok: false, error: 'not_found' });
    expect(world.deps.events.events).toEqual([]);
  });
});

describe('recreateDealBook', () => {
  /** A personal link of this company's (Register deals ticked unless `over` says otherwise). */
  const partnerLink = async (world: { deps: ReturnType<typeof makeTestDeps> }, over: Partial<PartnerLink> & { id: string }) => {
    const { turnedOffAt, ...rest } = over;
    await world.deps.partnerLinks.create({
      ownerUserId: 'u1', companyId, accountId: 'a_1', personId: `e_${over.id}`, emailHash: 'h', access: ['registerDeals'],
      createdAt: TEST_NOW, issuedAt: TEST_NOW, tokenHash: `t_${over.id}`, ...rest,
    });
    if (turnedOffAt) await world.deps.partnerLinks.turnOffLink(over.id, turnedOffAt);
  };

  /** The world with a deal, and its Deals file gone (trashed in Drive). */
  async function gone() {
    const world = await withDeal();
    await world.deps.dealBooks.discard({ fileId: world.fileId });
    return world;
  }

  it('removes the pointer to a gone file, records one id-only event, and the next deal makes a new file', async () => {
    const world = await gone();
    expect(await readDeals(world.deps, owner, { companyId })).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(await recreateDealBook(world.deps, owner, { companyId })).toEqual({ ok: true, value: { value: { companyId, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] } });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
    expect(world.deps.events.events).toEqual([expect.objectContaining({ command: 'deals.recreate', fileId: world.fileId, entityIds: [] })]);
    expect(await readDeals(world.deps, owner, { companyId })).toEqual({ ok: true, value: { value: { companyId, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] } });
    const added = await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) });
    expect(added.ok).toBe(true);
    const entry = await world.deps.directory.dealBook(companyId);
    expect(entry?.fileId).toBeTruthy();
    expect(entry?.fileId).not.toBe(world.fileId);
    expect(await dealsIn(world)).toHaveLength(1);
  });

  it('makes no file when the pointer goes, while nobody at a partner may register deals', async () => {
    const world = await gone();
    let created = 0;
    const create = world.deps.dealBooks.create.bind(world.deps.dealBooks);
    world.deps.dealBooks.create = async (...args) => { created++; return create(...args); };
    // A link with no Register deals tick, one turned off, and another company's do not count.
    await partnerLink(world, { id: 'pl_none000000000001', access: [] });
    await partnerLink(world, { id: 'pl_off0000000000001', turnedOffAt: TEST_NOW });
    await partnerLink(world, { id: 'pl_beta000000000001', companyId: 'co_bbbbbbbbbb' });
    await recreateDealBook(world.deps, owner, { companyId });
    expect(created).toBe(0);
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
  });

  it('makes the new file at once when a live personal link ticks Register deals, so the person can register again', async () => {
    const world = await gone();
    await partnerLink(world, { id: 'pl_lena000000000001' });
    expect(await recreateDealBook(world.deps, owner, { companyId })).toEqual({ ok: true, value: { value: { companyId, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] } });
    const entry = await world.deps.directory.dealBook(companyId);
    expect(entry?.fileId).toBeTruthy();
    expect(entry?.fileId).not.toBe(world.fileId);
    expect(await world.deps.dealBooks.read({ fileId: entry!.fileId })).toMatchObject({ ok: true });
    expect(world.deps.events.events).toEqual([expect.objectContaining({ command: 'deals.recreate', fileId: world.fileId, entityIds: [] })]);
  });

  it('passes on a failure to make the new file, and a second try makes it', async () => {
    const world = await gone();
    await partnerLink(world, { id: 'pl_lena000000000001' });
    const create = world.deps.dealBooks.create.bind(world.deps.dealBooks);
    world.deps.dealBooks.create = async () => { throw new StoreFailure('quota', 'Drive is full'); };
    expect(await recreateDealBook(world.deps, owner, { companyId })).toMatchObject({ ok: false, error: 'quota' });
    world.deps.dealBooks.create = create;
    expect((await recreateDealBook(world.deps, owner, { companyId })).ok).toBe(true);
    expect(await world.deps.directory.dealBook(companyId)).not.toBeNull();
  });

  it('leaves a file that still reads as it is, and records nothing', async () => {
    const world = await withDeal();
    const r = await recreateDealBook(world.deps, owner, { companyId });
    expect(r.ok && r.value.value.deals.map((d) => d.id)).toEqual([world.dealId]);
    expect((await world.deps.directory.dealBook(companyId))?.fileId).toBe(world.fileId);
    expect(world.deps.events.events).toEqual([]);
  });

  it('passes on any other store failure and keeps the pointer', async () => {
    const world = await withDeal();
    world.deps.dealBooks.read = async () => ({ ok: false, error: 'unavailable', message: 'Google isn’t answering' });
    expect(await recreateDealBook(world.deps, owner, { companyId })).toMatchObject({ ok: false, error: 'unavailable' });
    expect((await world.deps.directory.dealBook(companyId))?.fileId).toBe(world.fileId);
    expect(world.deps.events.events).toEqual([]);
  });

  it('answers an empty list for a company without a Deals file, and records nothing', async () => {
    const { deps } = await setup();
    expect(await recreateDealBook(deps, owner, { companyId })).toEqual({ ok: true, value: { value: { companyId, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] } });
    expect(deps.events.events).toEqual([]);
  });

  it('is a person’s: an agent is forbidden, and the pointer stays', async () => {
    const world = await gone();
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(await recreateDealBook(world.deps, agent(level), { companyId })).toEqual(FORBIDDEN);
    }
    expect((await world.deps.directory.dealBook(companyId))?.fileId).toBe(world.fileId);
    expect(world.deps.events.events).toEqual([]);
  });

  it('a viewer is forbidden', async () => {
    const world = await gone();
    expect(await recreateDealBook(world.deps, viewer, { companyId })).toEqual(FORBIDDEN);
    expect(world.deps.events.events).toEqual([]);
  });

  it('another company’s id is forbidden', async () => {
    const world = await gone();
    expect(await recreateDealBook(world.deps, owner, { companyId: 'co_bbbbbbbbbb' })).toEqual(FORBIDDEN);
    expect((await world.deps.directory.dealBook(companyId))?.fileId).toBe(world.fileId);
    expect(world.deps.events.events).toEqual([]);
  });

  it('a Deals file of another person is not found, and stays', async () => {
    const world = await gone();
    const other: Actor = { kind: 'owner', userId: 'u3', displayName: 'Sam' };
    expect(await recreateDealBook(world.deps, other, { companyId })).toEqual(NOT_FOUND_FILE);
    expect((await world.deps.directory.dealBook(companyId))?.fileId).toBe(world.fileId);
    expect(world.deps.events.events).toEqual([]);
  });

  it('refuses an input with more than the company id', async () => {
    const world = await gone();
    expect(await recreateDealBook(world.deps, owner, { companyId, fileId: 'x' })).toMatchObject({ ok: false, error: 'invalid' });
    expect((await world.deps.directory.dealBook(companyId))?.fileId).toBe(world.fileId);
    expect(world.deps.events.events).toEqual([]);
  });

  it('records no event when another call removed the pointer first, and still answers the empty list', async () => {
    const world = await gone();
    const remove = world.deps.directory.removeDealBook.bind(world.deps.directory);
    world.deps.directory.removeDealBook = async (entry) => { await remove(entry); return false; };
    expect(await recreateDealBook(world.deps, owner, { companyId })).toEqual({ ok: true, value: { value: { companyId, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] } });
    expect(world.deps.events.events).toEqual([]);
  });
});

describe('importDeals', () => {
  const adds = (partnerId: string, customers: string[]) => customers.map((customer) => ({ kind: 'add', values: values(partnerId, { customer }) }));

  it('adds every row in one write, makes the file the first time, and answers how many it added', async () => {
    const world = await setup();
    const r = await importDeals(world.deps, owner, { companyId, partnerId: world.partnerId, changes: adds(world.partnerId, ['Kestrel Bakery', 'Osprey Tools']) });
    expect(r.ok && r.value.added).toBe(2);
    const deals = await dealsIn(world);
    expect(deals!.map((d) => d.customer)).toEqual(['Kestrel Bakery', 'Osprey Tools']);
    expect(world.deps.events.events).toEqual([expect.objectContaining({
      command: 'deals.import', fileId: (await world.deps.directory.dealBook(companyId))!.fileId, entityIds: deals!.map((d) => d.id),
    })]);
    expect(JSON.stringify(world.deps.events.events)).not.toContain('Kestrel');
  });

  it('with 3 changes, one invalid, writes nothing: no file the first time, no row after', async () => {
    const world = await setup();
    const changes = adds(world.partnerId, ['Kestrel Bakery', '', 'Osprey Tools']);
    const first = await importDeals(world.deps, owner, { companyId, partnerId: world.partnerId, changes });
    expect(first).toMatchObject({ ok: false, error: 'invalid', valid: 1 });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
    await addDeal(world.deps, owner, { companyId, values: values(world.partnerId, { customer: 'Heron Labs' }) });
    world.deps.events.events.length = 0;
    expect(await importDeals(world.deps, owner, { companyId, partnerId: world.partnerId, changes })).toMatchObject({ ok: false, error: 'invalid' });
    expect((await dealsIn(world))!.map((d) => d.customer)).toEqual(['Heron Labs']);
    expect(world.deps.events.events).toEqual([]);
  });

  it('takes only adds for the given partner, at most 500, and refuses anything else as invalid', async () => {
    const world = await withDeal();
    const { deps, partnerId } = world;
    const refusedInputs: unknown[] = [
      { companyId, partnerId, changes: [{ kind: 'update', id: world.dealId, patch: { nextStep: 'x' } }] },
      { companyId, partnerId, changes: [{ kind: 'delete', id: world.dealId }] },
      { companyId, partnerId, changes: adds('p_other', ['Kestrel Bakery']) },
      { companyId, partnerId, changes: [{ kind: 'add', values: { customer: 'No partner' } }] },
      { companyId, partnerId, changes: Array.from({ length: MAX_DEAL_ROWS + 1 }, () => adds(partnerId, ['Kestrel Bakery'])[0]) },
      { companyId, partnerId, changes: [] },
      { companyId, partnerId, changes: 'all' },
    ];
    for (const input of refusedInputs) expect(await importDeals(deps, owner, input)).toMatchObject({ ok: false, error: 'invalid' });
    expect(await dealsIn(world)).toHaveLength(1);
    expect(deps.events.events).toEqual([]);
    const most = await importDeals(deps, owner, {
      companyId, partnerId, changes: Array.from({ length: MAX_DEAL_ROWS - 1 }, (_, i) => adds(partnerId, [`Customer ${i}`])[0]),
    });
    expect(most.ok && most.value.added).toBe(MAX_DEAL_ROWS - 1);
  });

  it('refuses a partner that is not a Partners row, and a partner’s owner of another account', async () => {
    const world = await setup();
    expect(await importDeals(world.deps, owner, { companyId, partnerId: 'p_nothere', changes: adds('p_nothere', ['Kestrel Bakery']) }))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.PARTNER_GONE } });
    const changes = [...adds(world.partnerId, ['Kestrel Bakery']), { kind: 'add', values: values(world.partnerId, { partnerOwnerId: world.tom }) }];
    expect(await importDeals(world.deps, owner, { companyId, partnerId: world.partnerId, changes }))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerOwnerId: COPY.GONE }, valid: 1 });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
  });
});

describe('adding and importing while a CRM is connected', () => {
  /** Connected and matched: from then on new deals start in the CRM. */
  const connect = async (world: World) => {
    const connection = await world.deps.crmConnections.save({ userId: 'u1', companyId, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
    await world.deps.crmConnections.markMatched(connection.id, '2026-10-28T10:00:00.000Z');
    return connection;
  };

  it('connected but not matched yet, adding and importing work as without a CRM', async () => {
    const world = await withDeal();
    await world.deps.crmConnections.save({ userId: 'u1', companyId, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
    expect((await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) })).ok).toBe(true);
    expect((await importDeals(world.deps, owner, { companyId, partnerId: world.partnerId, changes: [{ kind: 'add', values: values(world.partnerId) }] })).ok).toBe(true);
    expect(await dealsIn(world)).toHaveLength(3);
  });

  it('addDeal is refused with where new deals start, and makes no file', async () => {
    const world = await setup();
    await connect(world);
    expect(await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) })).toEqual({
      ok: false, error: 'invalid', message: 'New deals start in Twenty: add the deal there and pick the partner.',
    });
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
    expect(world.deps.events.events).toEqual([]);
  });

  it('importDeals is refused the same way, and an add to a file that is there writes nothing', async () => {
    const world = await withDeal();
    await connect(world);
    expect(await importDeals(world.deps, owner, { companyId, partnerId: world.partnerId, changes: [{ kind: 'add', values: values(world.partnerId) }] }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.CRM_ADD_THERE('Twenty') });
    expect(await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) })).toMatchObject({ ok: false, message: COPY.CRM_ADD_THERE('Twenty') });
    expect((await dealsIn(world))!.map((d) => d.id)).toEqual([world.dealId]);
    expect(world.deps.events.events).toEqual([]);
  });

  it('a key Twenty refused still counts as connected; changing a deal still works', async () => {
    const world = await withDeal();
    const connection = await connect(world);
    await world.deps.crmConnections.markNeedsKey(connection.id);
    expect(await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) })).toMatchObject({ ok: false, message: COPY.CRM_ADD_THERE('Twenty') });
    expect((await changeDeal(world.deps, owner, { companyId, id: world.dealId, patch: { nextStep: 'Call' } })).ok).toBe(true);
  });
});

describe('a disconnected CRM (status off)', () => {
  it('counts as not connected: crmWrites answers none, and adding and importing work again', async () => {
    const world = await withDeal();
    const connection = await world.deps.crmConnections.save({ userId: 'u1', companyId, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
    await world.deps.crmConnections.markMatched(connection.id, TEST_NOW);
    expect(await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) })).toMatchObject({ ok: false, message: COPY.CRM_ADD_THERE('Twenty') });
    await world.deps.crmConnections.disconnect(connection.id);
    expect(await crmWrites(world.deps, companyId)).toBeNull();
    expect((await addDeal(world.deps, owner, { companyId, values: values(world.partnerId) })).ok).toBe(true);
    expect((await importDeals(world.deps, owner, { companyId, partnerId: world.partnerId, changes: [{ kind: 'add', values: values(world.partnerId) }] })).ok).toBe(true);
  });
});

describe('crmWrites', () => {
  it('answers the connection once it is matched, a key Twenty refused too; none before the match or without one', async () => {
    const deps = makeTestDeps();
    expect(await crmWrites(deps, companyId)).toBeNull();
    const connection = await deps.crmConnections.save({ userId: 'u1', companyId, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
    expect(await crmWrites(deps, companyId)).toBeNull();
    await deps.crmConnections.markMatched(connection.id, TEST_NOW);
    expect(await crmWrites(deps, companyId)).toMatchObject({ id: connection.id, status: 'active' });
    await deps.crmConnections.markNeedsKey(connection.id);
    expect(await crmWrites(deps, companyId)).toMatchObject({ id: connection.id, status: 'needs_key' });
    expect(await crmWrites(deps, 'co_bbbbbbbbbb')).toBeNull();
  });
});

describe('who may run the deals commands', () => {
  /** One input each that the owner may run on the world with a deal. */
  function inputs(world: Awaited<ReturnType<typeof withDeal>>) {
    return {
      read: { companyId },
      add: { companyId, values: values(world.partnerId) },
      change: { companyId, id: world.dealId, patch: { nextStep: 'Call' } },
      remove: { companyId, id: world.dealId },
      import: { companyId, partnerId: world.partnerId, changes: [{ kind: 'add', values: values(world.partnerId) }] },
    };
  }

  it('a viewer reads; adding, changing, removing and importing are forbidden', async () => {
    const world = await withDeal();
    const input = inputs(world);
    expect((await readDeals(world.deps, viewer, input.read)).ok).toBe(true);
    expect(await addDeal(world.deps, viewer, input.add)).toEqual(FORBIDDEN);
    expect(await changeDeal(world.deps, viewer, input.change)).toEqual(FORBIDDEN);
    expect(await removeDeal(world.deps, viewer, input.remove)).toEqual(FORBIDDEN);
    expect(await importDeals(world.deps, viewer, input.import)).toEqual(FORBIDDEN);
    expect(await dealsIn(world)).toHaveLength(1);
    expect(world.deps.events.events).toEqual([]);
  });

  it('a viewer’s first add makes no file', async () => {
    const world = await setup();
    expect(await addDeal(world.deps, viewer, { companyId, values: values(world.partnerId) })).toEqual(FORBIDDEN);
    expect(await importDeals(world.deps, viewer, { companyId, partnerId: world.partnerId, changes: [{ kind: 'add', values: values(world.partnerId) }] }))
      .toEqual(FORBIDDEN);
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
  });

  it('an agent at level change changes a deal; it never adds, removes or imports', async () => {
    const world = await withDeal();
    const input = inputs(world);
    for (const level of ['change', 'propose'] as const) {
      expect((await readDeals(world.deps, agent(level), input.read)).ok).toBe(true);
      expect(await addDeal(world.deps, agent(level), input.add)).toEqual(FORBIDDEN);
      expect(await removeDeal(world.deps, agent(level), input.remove)).toEqual(FORBIDDEN);
      expect(await importDeals(world.deps, agent(level), input.import)).toEqual(FORBIDDEN);
    }
    const r = await changeDeal(world.deps, agent('change'), input.change);
    expect(r.ok && r.value.snapshot.value.deals[0]).toMatchObject({ nextStep: 'Call', updatedBy: 'Desk Agent for Ruth' });
    expect(world.deps.events.events).toEqual([expect.objectContaining({ command: 'deals.change', actorKind: 'agent', entityIds: [world.dealId] })]);
    expect(await dealsIn(world)).toHaveLength(1);
  });

  it('an agent never makes the Deals file', async () => {
    const world = await setup();
    expect(await addDeal(world.deps, agent('change'), { companyId, values: values(world.partnerId) })).toEqual(FORBIDDEN);
    expect((await readDeals(world.deps, agent('read'), { companyId })).ok).toBe(true);
    expect(await world.deps.directory.dealBook(companyId)).toBeNull();
  });

  it('an agent at level read only reads', async () => {
    const world = await withDeal();
    const input = inputs(world);
    const reader = agent('read');
    expect((await readDeals(world.deps, reader, input.read)).ok).toBe(true);
    expect(await addDeal(world.deps, reader, input.add)).toEqual(FORBIDDEN);
    expect(await changeDeal(world.deps, reader, input.change)).toEqual(FORBIDDEN);
    expect(await removeDeal(world.deps, reader, input.remove)).toEqual(FORBIDDEN);
    expect(await importDeals(world.deps, reader, input.import)).toEqual(FORBIDDEN);
    expect(world.deps.events.events).toEqual([]);
  });

  it('a person with a MAP link runs none of them, with or without a Deals file', async () => {
    const world = await withDeal();
    const input = inputs(world);
    expect(await readDeals(world.deps, link, input.read)).toEqual(FORBIDDEN);
    expect(await addDeal(world.deps, link, input.add)).toEqual(FORBIDDEN);
    expect(await changeDeal(world.deps, link, input.change)).toEqual(FORBIDDEN);
    expect(await removeDeal(world.deps, link, input.remove)).toEqual(FORBIDDEN);
    expect(await importDeals(world.deps, link, input.import)).toEqual(FORBIDDEN);
    const empty = await setup();
    expect(await readDeals(empty.deps, link, { companyId })).toEqual(FORBIDDEN);
    expect(world.deps.events.events).toEqual([]);
  });

  it('another company’s owner is refused before anything is read', async () => {
    const world = await withDeal();
    const other: Actor = { kind: 'owner', userId: 'u2', displayName: 'Anna' };
    const input = inputs(world);
    expect(await readDeals(world.deps, other, input.read)).toEqual(FORBIDDEN);
    expect(await addDeal(world.deps, other, input.add)).toEqual(FORBIDDEN);
    expect(await changeDeal(world.deps, other, input.change)).toEqual(FORBIDDEN);
    expect(await removeDeal(world.deps, other, input.remove)).toEqual(FORBIDDEN);
    expect(await importDeals(world.deps, other, input.import)).toEqual(FORBIDDEN);
  });

  it('someone who doesn’t own the company’s files gets not found for all five, and nothing is written', async () => {
    const world = await withDeal();
    // u3's company id is this one, but the files are u1's: as if there were none.
    const stranger: Actor = { kind: 'owner', userId: 'u3', displayName: 'Ida' };
    const input = inputs(world);
    expect(await readDeals(world.deps, stranger, input.read)).toEqual(NOT_FOUND_FILE);
    expect(await addDeal(world.deps, stranger, input.add)).toEqual(NOT_FOUND_FILE);
    expect(await changeDeal(world.deps, stranger, input.change)).toEqual(NOT_FOUND_FILE);
    expect(await removeDeal(world.deps, stranger, input.remove)).toEqual(NOT_FOUND_FILE);
    expect(await importDeals(world.deps, stranger, input.import)).toEqual(NOT_FOUND_FILE);
    // Before the first deal too: the Partners file is u1's.
    const empty = await setup();
    expect(await readDeals(empty.deps, stranger, { companyId })).toEqual(NOT_FOUND_FILE);
    expect(await addDeal(empty.deps, stranger, { companyId, values: values(empty.partnerId) })).toEqual(NOT_FOUND_FILE);
    expect(await empty.deps.directory.dealBook(companyId)).toBeNull();
    expect(await dealsIn(world)).toHaveLength(1);
    expect(world.deps.events.events).toEqual([]);
  });
});
