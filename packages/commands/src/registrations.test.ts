import { describe, expect, it, vi } from 'vitest';
import { dealCounts, DEFAULT_REGISTRATION_RULES, type DealBook } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Actor, AgentLevel, PartnerPersonActor } from './actor';
import { ensureDealBook, readDeals, removeDeal } from './deals';
import { changePartner, readPartners } from './partners';
import { readCompanyFacts, saveCompanyFacts } from './programs';
import { acceptRegistration, countWaitingRegistrations, declineRegistration, extendRegistration, readRegistrations } from './registrations';
import { makeTestDeps } from './testing';

const NOW = '2026-11-27T09:30:00.000Z';
const NEXT_DAY = '2026-11-28T09:30:00.000Z';
const COMPANY = 'co_test000001';
const owner: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const viewer: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Vera', member: { personId: 'u_vera', role: 'viewer' } };
const manager: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Mo', member: { personId: 'u_mo', role: 'partnerManager' } };
const agent = (level: AgentLevel): Actor => ({
  kind: 'agent', userId: 'u_anna', displayName: 'Anna', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_1' },
});
const LEVELS: AgentLevel[] = ['read', 'change', 'propose'];
const lena: PartnerPersonActor = {
  kind: 'partnerPerson', userId: 'u_anna', linkId: 'pl_lena000000000001', companyId: COMPANY, accountId: 'a_lit001',
  personId: 'e_lena01', access: ['registerDeals'], name: 'Lena Ortiz',
};
/** Another company's owner, with a company of their own. */
const other: Actor = { kind: 'owner', userId: 'u_other', displayName: 'Otto' };

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/**
 * Anna's company (Litware Group: reseller p_res001 signed, Lena and Ben; Fabrikam: p_fab001 signed, Sara). The Deals file
 * holds Lena's waiting Northwind (registered 27 Nov, Berlin), Ben's waiting Contoso and Sara's Tailspin, declined.
 */
async function setup() {
  const deps = makeTestDeps({ companies: { u_anna: COMPANY, u_other: 'co_other00001', u_dup: COMPANY } });
  deps.clock = () => NOW;
  value(await readPartners(deps, owner, { companyId: COMPANY }));
  const add = async (entity: string, values: Record<string, unknown>) =>
    value(await changePartner(deps, owner, { companyId: COMPANY, change: { kind: 'add', entity, values } as never }));
  await add('account', { id: 'a_lit001', company: 'Litware Group' });
  await add('account', { id: 'a_fab001', company: 'Fabrikam' });
  await add('person', { id: 'e_lena01', accountId: 'a_lit001', name: 'Lena Ortiz', role: 'seller', email: 'lena.ortiz@example.com' });
  await add('person', { id: 'e_benk01', accountId: 'a_lit001', name: 'Ben Kim', role: 'contact', email: 'ben.kim@example.com' });
  await add('person', { id: 'e_sara01', accountId: 'a_fab001', name: 'Sara Diaz', role: 'seller', email: 'sara.diaz@example.com' });
  await add('partner', { id: 'p_res001', accountId: 'a_lit001', partnerType: 'reseller' });
  await add('partner', { id: 'p_fab001', accountId: 'a_fab001', partnerType: 'reseller' });
  for (const partnerId of ['p_res001', 'p_fab001']) {
    value(await changePartner(deps, owner, { companyId: COMPANY, change: { kind: 'markSigned', partnerId, signedDate: '2026-10-01' } }));
  }
  const made = await ensureDealBook(deps, owner, COMPANY);
  if (!made.ok) throw new Error('setup');
  const fileId = made.fileId;
  const register = async (partnerId: string, registeredById: string, customer: string, website: string, at: string) => {
    const out = await deps.dealBooks.apply({ fileId }, {
      kind: 'register', registeredOn: at.slice(0, 10), answerHours: 48,
      values: { partnerId, registeredById, customer, customerWebsite: website, workDone: 'Calls.' },
    }, { now: at, actor: 'Test' });
    if (!out.ok) throw new Error(`setup ${JSON.stringify(out)}`);
    return out.entityId!;
  };
  const northwind = await register('p_res001', 'e_lena01', 'Northwind', 'northwind.example', NOW);
  const contoso = await register('p_res001', 'e_benk01', 'Contoso', 'contoso.example', '2026-11-26T08:00:00.000Z');
  const tailspin = await register('p_fab001', 'e_sara01', 'Tailspin', 'tailspin.example', '2026-11-25T08:00:00.000Z');
  const book = async (): Promise<DealBook> => {
    const read = await deps.dealBooks.read({ fileId });
    if (!read.ok) throw new Error('book');
    return read.snapshot.value;
  };
  const stamp = async (id: string) => (await book()).registrations.find((r) => r.id === id)!.updatedAt;
  const declined = await deps.dealBooks.apply({ fileId }, {
    kind: 'decline', id: tailspin, expectedUpdatedAt: await stamp(tailspin), today: '2026-11-26', reason: 'known', note: '',
  }, { now: NOW, actor: 'Test' });
  if (!declined.ok) throw new Error('setup decline');
  deps.events.events.length = 0;
  return { deps, fileId, northwind, contoso, tailspin, book, stamp };
}
type World = Awaited<ReturnType<typeof setup>>;

const accept = (w: World, id: string, expectedUpdatedAt: string | null, actor: Actor = owner) =>
  acceptRegistration(w.deps, actor, { companyId: COMPANY, id, expectedUpdatedAt });
const events = (w: World) => w.deps.events.events.map((e) => ({ command: e.command, entityIds: e.entityIds }));

async function setRules(w: World, rules: Record<string, unknown>) {
  const facts = value(await readCompanyFacts(w.deps, owner, { companyId: COMPANY }));
  value(await saveCompanyFacts(w.deps, owner, {
    companyId: COMPANY, facts: { ...facts.value, rules: { ...facts.value.rules, ...rules } }, base: facts.value,
    expectedUpdatedAt: facts.value.updatedAt || null,
  }));
  w.deps.events.events.length = 0;
}

describe('readRegistrations', () => {
  it('answers none for a company without a Deals file, makes no file and records nothing', async () => {
    const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
    value(await readPartners(deps, owner, { companyId: COMPANY }));
    deps.events.events.length = 0;
    const create = vi.spyOn(deps.dealBooks, 'create');
    expect(await readRegistrations(deps, owner, { companyId: COMPANY })).toEqual({ ok: true, value: { registrations: [], issues: [] } });
    expect(create).not.toHaveBeenCalled();
    expect(await deps.directory.dealBook(COMPANY)).toBeNull();
    expect(deps.events.events).toEqual([]);
  });

  it('lists them earliest registered first, and filters by state and by partner type', async () => {
    const w = await setup();
    const all = value(await readRegistrations(w.deps, owner, { companyId: COMPANY }));
    expect(all.registrations.map((r) => r.id)).toEqual([w.tailspin, w.contoso, w.northwind]);
    expect(all.issues).toEqual([]);
    const waiting = value(await readRegistrations(w.deps, owner, { companyId: COMPANY, state: 'waiting' }));
    expect(waiting.registrations.map((r) => r.id)).toEqual([w.contoso, w.northwind]);
    const one = value(await readRegistrations(w.deps, owner, { companyId: COMPANY, state: 'waiting', partnerId: 'p_res001' }));
    expect(one.registrations.map((r) => r.id)).toEqual([w.contoso, w.northwind]);
    const fab = value(await readRegistrations(w.deps, owner, { companyId: COMPANY, partnerId: 'p_fab001' }));
    expect(fab.registrations.map((r) => r.id)).toEqual([w.tailspin]);
    expect(events(w)).toEqual([]);
  });

  it('calls a bad state or an unknown key invalid', async () => {
    const w = await setup();
    expect(await readRegistrations(w.deps, owner, { companyId: COMPANY, state: 'maybe' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await readRegistrations(w.deps, owner, { companyId: COMPANY, extra: 1 })).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('with withConflicts lists every other deal and registration of the same customer, declined ones too, never its own deal', async () => {
    const w = await setup();
    // Sara's Fabrikam also registered Northwind (earlier, declined), and a deal for Northwind exists from another partner.
    const earlier = await w.deps.dealBooks.apply({ fileId: w.fileId }, {
      kind: 'register', registeredOn: '2026-11-20', answerHours: 48,
      values: { partnerId: 'p_fab001', registeredById: 'e_sara01', customer: 'Northwind GmbH', customerWebsite: 'www.northwind.example/en', workDone: 'Calls.' },
    }, { now: '2026-11-20T08:00:00.000Z', actor: 'Test' });
    if (!earlier.ok) throw new Error('setup');
    value(await declineRegistration(w.deps, owner, {
      companyId: COMPANY, id: earlier.entityId!, expectedUpdatedAt: await w.stamp(earlier.entityId!), reason: 'known',
    }));
    const deal = await w.deps.dealBooks.apply({ fileId: w.fileId }, {
      kind: 'add', values: { partnerId: 'p_fab001', customer: 'Northwind', customerWebsite: 'https://northwind.example', status: 'lost' },
    }, { now: NOW, actor: 'Test' });
    if (!deal.ok) throw new Error('setup deal');
    const before = value(await readRegistrations(w.deps, owner, { companyId: COMPANY, withConflicts: true }));
    const view = before.conflicts![w.northwind]!;
    expect(view.registrations.map((r) => r.id)).toEqual([earlier.entityId]);
    expect(view.deals.map((d) => d.id)).toEqual([deal.entityId]);
    expect(before.conflicts![w.contoso]).toEqual({ deals: [], registrations: [] });
    // Once accepted, its own deal is not a conflict of itself.
    const accepted = value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    const after = value(await readRegistrations(w.deps, owner, { companyId: COMPANY, withConflicts: true }));
    expect(after.conflicts![w.northwind]!.deals.map((d) => d.id)).toEqual([deal.entityId]);
    expect(after.conflicts![w.northwind]!.deals.map((d) => d.id)).not.toContain(accepted.dealId);
    expect(after.conflicts![w.northwind]!.registrations.map((r) => r.id)).toEqual([earlier.entityId]);
    expect(Object.keys(value(await readRegistrations(w.deps, owner, { companyId: COMPANY }))).sort()).toEqual(['issues', 'registrations']);
  });
});

describe('acceptRegistration', () => {
  it('makes one open deal brought by the partner, owned by the person who registered, protected from the day it came in', async () => {
    const w = await setup();
    w.deps.clock = () => NEXT_DAY;
    const r = value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    const deal = r.snapshot.value.deals.find((d) => d.id === r.dealId)!;
    expect(deal).toMatchObject({
      partnerId: 'p_res001', customer: 'Northwind', status: 'open', broughtBy: 'partner', partnerOwnerId: 'e_lena01', updatedBy: 'Anna',
    });
    const row = (await w.book()).registrations.find((x) => x.id === w.northwind)!;
    expect(row).toMatchObject({ state: 'accepted', dealId: r.dealId, answeredOn: '2026-11-28', protectedUntil: '2027-02-25' });
    expect(r.snapshot.value.companyId).toBe(COMPANY);
    expect(events(w)).toEqual([{ command: 'registrations.accept', entityIds: [w.northwind, r.dealId] }]);
    expect(JSON.stringify(w.deps.events.events)).not.toContain('Northwind');
  });

  it('refuses, writing nothing and recording nothing, a registration whose partner type is no longer in Partners', async () => {
    const w = await setup();
    const gone = await w.deps.dealBooks.apply({ fileId: w.fileId }, {
      kind: 'register', registeredOn: '2026-11-27', answerHours: 48,
      values: { partnerId: 'p_gone001', registeredById: 'e_lena01', customer: 'Tailspin', customerWebsite: 'tailspin.example', workDone: 'Calls.' },
    }, { now: NOW, actor: 'Test' });
    if (!gone.ok) throw new Error('setup');
    const before = await w.book();
    const apply = vi.spyOn(w.deps.dealBooks, 'apply');
    expect(await accept(w, gone.entityId!, await w.stamp(gone.entityId!))).toEqual({
      ok: false, error: 'invalid', message: COPY.PARTNER_GONE, fieldErrors: { partnerId: COPY.PARTNER_GONE },
    });
    expect(apply).not.toHaveBeenCalled();
    expect(await w.book()).toEqual(before);
    expect(events(w)).toEqual([]);
  });

  it('leaves the deal without a partner owner when the person is no longer in People', async () => {
    const w = await setup();
    value(await changePartner(w.deps, owner, { companyId: COMPANY, change: { kind: 'delete', entity: 'person', id: 'e_lena01' } as never }));
    w.deps.events.events.length = 0;
    const r = value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    expect(r.snapshot.value.deals.find((d) => d.id === r.dealId)!.partnerOwnerId).toBeNull();
  });

  it('follows the protect days of Company facts, and 90 without a Company facts file, which it does not make', async () => {
    const w = await setup();
    const bare = await setup();
    value(await accept(bare, bare.northwind, await bare.stamp(bare.northwind)));
    expect((await bare.book()).registrations.find((x) => x.id === bare.northwind)!.protectedUntil).toBe('2027-02-25');
    expect(await bare.deps.directory.companyFacts(COMPANY)).toBeNull();
    await setRules(w, { protect: 60 });
    value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    expect((await w.book()).registrations.find((x) => x.id === w.northwind)!.protectedUntil).toBe('2027-01-26');
  });

  it('a second accept with the same expectedUpdatedAt is a conflict: one deal, no second event; a decline after it says so', async () => {
    const w = await setup();
    const stale = await w.stamp(w.northwind);
    const first = value(await accept(w, w.northwind, stale));
    w.deps.clock = () => NEXT_DAY;
    const second = await accept(w, w.northwind, stale);
    expect(second).toMatchObject({ ok: false, error: 'conflict' });
    const late = await declineRegistration(w.deps, owner, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: stale, reason: 'known' });
    expect(late).toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    const fresh = await accept(w, w.northwind, await w.stamp(w.northwind));
    expect(fresh).toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    const book = await w.book();
    expect(book.deals).toHaveLength(1);
    expect(book.deals[0]!.id).toBe(first.dealId);
    expect(book.registrations.filter((x) => x.id === w.northwind)).toHaveLength(1);
    expect(events(w)).toEqual([{ command: 'registrations.accept', entityIds: [w.northwind, first.dealId] }]);
  });

  it('an answer on an old screen of a registration that still waits is the shared conflict and writes nothing', async () => {
    const w = await setup();
    expect(await accept(w, w.northwind, '2026-01-01T00:00:00.000Z')).toMatchObject({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(await accept(w, w.northwind, null)).toMatchObject({ ok: false, error: 'conflict' });
    expect((await w.book()).deals).toEqual([]);
    expect(events(w)).toEqual([]);
  });

  it('says not found for an id that is not there, and file_not_found without a Deals file', async () => {
    const w = await setup();
    expect(await accept(w, 'dr_nope00', null)).toMatchObject({ ok: false, error: 'not_found' });
    const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
    value(await readPartners(deps, owner, { companyId: COMPANY }));
    expect(await acceptRegistration(deps, owner, { companyId: COMPANY, id: 'dr_nope00', expectedUpdatedAt: null })).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(await deps.directory.dealBook(COMPANY)).toBeNull();
  });
});

describe('declineRegistration', () => {
  it('declines with a published reason and no note, with one ids-only event', async () => {
    const w = await setup();
    const r = value(await declineRegistration(w.deps, owner, {
      companyId: COMPANY, id: w.northwind, expectedUpdatedAt: await w.stamp(w.northwind), reason: 'further',
    }));
    expect(r.snapshot.value.registrations.find((x) => x.id === w.northwind)).toMatchObject({
      state: 'declined', reason: 'further', note: '', answeredOn: '2026-11-27', dealId: null, protectedUntil: null,
    });
    expect(r.snapshot.value.deals).toEqual([]);
    expect(events(w)).toEqual([{ command: 'registrations.decline', entityIds: [w.northwind] }]);
  });

  it('keeps a note, and refuses a reason that is not one of the three, writing nothing', async () => {
    const w = await setup();
    const stamp = await w.stamp(w.contoso);
    const bad = await declineRegistration(w.deps, owner, { companyId: COMPANY, id: w.contoso, expectedUpdatedAt: stamp, reason: 'maybe' });
    expect(bad).toMatchObject({ ok: false, error: 'invalid' });
    expect(events(w)).toEqual([]);
    value(await declineRegistration(w.deps, owner, { companyId: COMPANY, id: w.contoso, expectedUpdatedAt: stamp, reason: 'details', note: ' Add the site. ' }));
    expect((await w.book()).registrations.find((x) => x.id === w.contoso)).toMatchObject({ reason: 'details', note: 'Add the site.' });
  });
});

describe('extendRegistration', () => {
  it('adds the Company facts days once, with one event of the registration and its deal', async () => {
    const w = await setup();
    const accepted = value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    w.deps.events.events.length = 0;
    w.deps.clock = () => NEXT_DAY;
    const r = value(await extendRegistration(w.deps, owner, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: await w.stamp(w.northwind) }));
    expect(r.snapshot.value.registrations.find((x) => x.id === w.northwind)).toMatchObject({ protectedUntil: '2027-03-27', extendedOn: '2026-11-28' });
    expect(events(w)).toEqual([{ command: 'registrations.extend', entityIds: [w.northwind, accepted.dealId] }]);
    const again = await extendRegistration(w.deps, owner, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: await w.stamp(w.northwind) });
    expect(again).toMatchObject({ ok: false, error: 'invalid', message: COPY.REGISTRATION_EXTENDED_ONCE });
    expect(events(w)).toHaveLength(1);
  });

  it('follows the extend days of Company facts, and refuses a registration that was not accepted', async () => {
    const w = await setup();
    await setRules(w, { extend: 10 });
    expect(await extendRegistration(w.deps, owner, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: await w.stamp(w.northwind) }))
      .toMatchObject({ ok: false, error: 'invalid', message: COPY.REGISTRATION_NOT_ACCEPTED });
    value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    value(await extendRegistration(w.deps, owner, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: await w.stamp(w.northwind) }));
    expect((await w.book()).registrations.find((x) => x.id === w.northwind)!.protectedUntil).toBe('2027-03-07');
  });
});

describe('who may', () => {
  it('lets a viewer and an agent at every level read, and refuses them the three answers, writing nothing', async () => {
    const w = await setup();
    for (const actor of [viewer, ...LEVELS.map(agent)]) {
      const read = value(await readRegistrations(w.deps, actor, { companyId: COMPANY }));
      expect(read.registrations).toHaveLength(3);
      const stamp = await w.stamp(w.northwind);
      expect(await accept(w, w.northwind, stamp, actor)).toMatchObject({ ok: false, error: 'forbidden' });
      expect(await declineRegistration(w.deps, actor, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: stamp, reason: 'known' })).toMatchObject({ ok: false, error: 'forbidden' });
      expect(await extendRegistration(w.deps, actor, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: stamp })).toMatchObject({ ok: false, error: 'forbidden' });
    }
    expect((await w.book()).deals).toEqual([]);
    expect((await w.book()).registrations.filter((r) => r.state === 'waiting')).toHaveLength(2);
    expect(events(w)).toEqual([]);
  });

  it('lets a partner manager answer', async () => {
    const w = await setup();
    expect(value(await accept(w, w.northwind, await w.stamp(w.northwind), manager)).dealId).toMatch(/^d_/);
  });

  it('refuses a person at a partner every command here', async () => {
    const w = await setup();
    expect(await readRegistrations(w.deps, lena, { companyId: COMPANY })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await accept(w, w.northwind, await w.stamp(w.northwind), lena)).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('refuses another company’s owner with forbidden, and the Deals file of a user who is not its owner as file_not_found', async () => {
    const w = await setup();
    const stamp = await w.stamp(w.northwind);
    expect(await readRegistrations(w.deps, other, { companyId: COMPANY })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await accept(w, w.northwind, stamp, other)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await declineRegistration(w.deps, other, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: stamp, reason: 'known' })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await extendRegistration(w.deps, other, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: stamp })).toMatchObject({ ok: false, error: 'forbidden' });
    // A second user who shares the company id but not the file.
    const dup: Actor = { kind: 'owner', userId: 'u_dup', displayName: 'Dora' };
    expect(await readRegistrations(w.deps, dup, { companyId: COMPANY })).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(await accept(w, w.northwind, stamp, dup)).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(await declineRegistration(w.deps, dup, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: stamp, reason: 'known' })).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(await extendRegistration(w.deps, dup, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: stamp })).toMatchObject({ ok: false, error: 'file_not_found' });
    expect((await w.book()).deals).toEqual([]);
  });
});

describe('countWaitingRegistrations', () => {
  it('counts the waiting ones, not the declined, for the owner, a viewer member and a partner manager', async () => {
    const w = await setup();
    for (const actor of [owner, viewer, manager]) {
      expect(await countWaitingRegistrations(w.deps, actor)).toEqual({ ok: true, value: { total: 2 } });
    }
    value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    expect(await countWaitingRegistrations(w.deps, owner)).toEqual({ ok: true, value: { total: 1 } });
    expect(events(w)).toHaveLength(1);
  });

  it('leaves out a waiting registration whose partner type is gone from Partners, as This week does', async () => {
    const w = await setup();
    const gone = await w.deps.dealBooks.apply({ fileId: w.fileId }, {
      kind: 'register', registeredOn: '2026-11-27', answerHours: 48,
      values: { partnerId: 'p_gone001', registeredById: 'e_lena01', customer: 'Tailspin', customerWebsite: 'tailspin.example', workDone: 'Calls.' },
    }, { now: NOW, actor: 'Test' });
    if (!gone.ok) throw new Error('setup');
    expect(await countWaitingRegistrations(w.deps, owner)).toEqual({ ok: true, value: { total: 2 } });
    // The Deals page still lists every waiting row.
    expect(value(await readRegistrations(w.deps, owner, { companyId: COMPANY, state: 'waiting' })).registrations).toHaveLength(3);
  });

  it('answers 0 when the Partners file can’t be read', async () => {
    const w = await setup();
    vi.spyOn(w.deps.partnerBooks, 'read').mockResolvedValue({ ok: false, error: 'unavailable', message: 'down' });
    expect(await countWaitingRegistrations(w.deps, owner)).toEqual({ ok: true, value: { total: 0 } });
  });

  it('answers 0 without a Deals file, makes none, and records nothing', async () => {
    const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
    value(await readPartners(deps, owner, { companyId: COMPANY }));
    deps.events.events.length = 0;
    expect(await countWaitingRegistrations(deps, owner)).toEqual({ ok: true, value: { total: 0 } });
    expect(await deps.directory.dealBook(COMPANY)).toBeNull();
    expect(deps.events.events).toEqual([]);
  });

  it('answers 0, without reading the Deals file, for an agent at any level and a person at a partner', async () => {
    const w = await setup();
    const spy = vi.spyOn(w.deps.dealBooks, 'read');
    const entry = vi.spyOn(w.deps.directory, 'dealBook');
    for (const actor of [...LEVELS.map(agent), lena]) {
      expect(await countWaitingRegistrations(w.deps, actor)).toEqual({ ok: true, value: { total: 0 } });
    }
    expect(spy).not.toHaveBeenCalled();
    expect(entry).not.toHaveBeenCalled();
  });

  it('answers 0 for another company’s owner and for a Deals file that is not the actor’s, and when the file can’t be read', async () => {
    const w = await setup();
    expect(await countWaitingRegistrations(w.deps, other)).toEqual({ ok: true, value: { total: 0 } });
    const dup: Actor = { kind: 'owner', userId: 'u_dup', displayName: 'Dora' };
    expect(await countWaitingRegistrations(w.deps, dup)).toEqual({ ok: true, value: { total: 0 } });
    vi.spyOn(w.deps.dealBooks, 'read').mockRejectedValue(new Error('boom'));
    expect(await countWaitingRegistrations(w.deps, owner)).toEqual({ ok: true, value: { total: 0 } });
  });
});

describe('readDeals beside registrations', () => {
  it('with withRules answers the Company facts rules, and the defaults without a facts file, which it does not make', async () => {
    const w = await setup();
    const bare = value(await readDeals(w.deps, owner, { companyId: COMPANY, withRules: true }));
    expect(bare.rules).toEqual(DEFAULT_REGISTRATION_RULES);
    expect(await w.deps.directory.companyFacts(COMPANY)).toBeNull();
    await setRules(w, { protect: 60, extend: 15, answer: 24, conflict: 'case' });
    const set = value(await readDeals(w.deps, owner, { companyId: COMPANY, withRules: true, withCurrency: true }));
    expect(set.rules).toEqual({ protect: 60, extend: 15, answer: 24, conflict: 'case' });
    expect(set.currency).toBe('EUR');
    const plain = value(await readDeals(w.deps, owner, { companyId: COMPANY }));
    expect('rules' in plain).toBe(false);
    expect(w.deps.events.events).toEqual([]);
  });

  it('does not change the deals or the counts because registrations wait, are declined, or are accepted into a deal', async () => {
    const w = await setup();
    const plain = value(await readDeals(w.deps, owner, { companyId: COMPANY }));
    expect(plain.value.registrations).toHaveLength(3);
    expect(plain.value.deals).toEqual([]);
    expect(dealCounts(plain.value.deals, 'p_res001', '2026-01-01', '2026-12-31')).toEqual(dealCounts([], 'p_res001', '2026-01-01', '2026-12-31'));
    // Accepted: exactly one deal, the one the registration became.
    const accepted = value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    const after = value(await readDeals(w.deps, owner, { companyId: COMPANY }));
    expect(after.value.deals.map((d) => d.id)).toEqual([accepted.dealId]);
    expect(dealCounts(after.value.deals, 'p_res001', '2026-01-01', '2026-12-31').open).toBe(1);
  });
});

describe('removing a deal that came from a registration', () => {
  it('leaves the registration accepted, and reading registrations still works and shows it without a deal', async () => {
    const w = await setup();
    const accepted = value(await accept(w, w.northwind, await w.stamp(w.northwind)));
    w.deps.events.events.length = 0;
    value(await removeDeal(w.deps, owner, { companyId: COMPANY, id: accepted.dealId }));
    const read = value(await readRegistrations(w.deps, owner, { companyId: COMPANY, withConflicts: true }));
    const row = read.registrations.find((r) => r.id === w.northwind)!;
    expect(row).toMatchObject({ state: 'accepted', dealId: accepted.dealId, protectedUntil: '2027-02-25' });
    expect((await w.book()).deals).toEqual([]);
    expect(read.issues).toEqual([]);
    expect(read.conflicts![w.northwind]).toEqual({ deals: [], registrations: [] });
    expect(await countWaitingRegistrations(w.deps, owner)).toEqual({ ok: true, value: { total: 1 } });
    // It is answered already: nothing more can be done with it.
    expect(await accept(w, w.northwind, await w.stamp(w.northwind))).toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    expect(await extendRegistration(w.deps, owner, { companyId: COMPANY, id: w.northwind, expectedUpdatedAt: await w.stamp(w.northwind) }))
      .toMatchObject({ ok: false, error: 'invalid', message: COPY.REGISTRATION_EXTEND_CLOSED });
  });
});
