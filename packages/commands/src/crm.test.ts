import { type CrmAdapter, type CrmCompany, type CrmDeadline, type CrmDeal, type CrmResult, type DealBook, type DealBookChange } from '@partner-desk/core';
import { createFakeCrm } from '@partner-desk/core/crm-fake';
import { COPY } from '@partner-desk/copy';
import { describe, expect, it, vi } from 'vitest';
import type { Actor } from './actor';
import { crmCandidates, crmConnect, crmDisconnect, crmMatch, crmPickType, crmSearchCompanies, crmSetUp, crmStatus, crmSync, CRM_PAGE } from './crm';
import { addDeal, changeDeal, removeDeal } from './deals';
import { changePartner, readPartners } from './partners';
import { FORBIDDEN } from './result';
import { makeTestDeps, TEST_NOW } from './testing';

const companyId = 'co_aaaaaaaaaa';
const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
  kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
});
const ADDRESS = 'https://crm.example.com';
const KEY = 'twenty-key-1234';

const NORTHWIND: CrmCompany = { id: 'crm-nw', name: 'Northwind', website: 'northwind.example' };
const FABRIKAM: CrmCompany = { id: 'crm-fab', name: 'Fabrikam', website: 'fabrikam.example' };
const KESTREL: CrmCompany = { id: 'crm-kestrel', name: 'Kestrel Bakery', website: 'kestrel.example' };
const OSPREY: CrmCompany = { id: 'crm-osprey', name: 'Osprey Tools', website: 'osprey.example' };
const HERON: CrmCompany = { id: 'crm-heron', name: 'Heron Labs', website: 'heron.example' };

const at = (minute: number) => new Date(Date.UTC(2026, 9, 20, 9, 0) + minute * 60_000).toISOString();
const crmDeal = (id: string, over: Partial<CrmDeal>): CrmDeal => ({
  id, name: id, company: null, partnerCompanyIds: [], stage: 'NEW', stageChangedAt: null, amount: null, closeDate: null, ownerName: 'Ruth Meyer',
  updatedAt: at(0), deletedAt: null, ...over,
});
/** Two deals that name Northwind, one with no partner, one that names Fabrikam. */
const DEALS: CrmDeal[] = [
  crmDeal('opp-1', { name: 'Kestrel rollout', company: KESTREL, partnerCompanyIds: ['crm-nw'], stage: 'MEETING', amount: { value: 12000, currency: 'EUR' }, updatedAt: at(1) }),
  crmDeal('opp-2', { name: 'Osprey pilot', company: OSPREY, partnerCompanyIds: ['crm-nw'], stage: 'NEW', updatedAt: at(2) }),
  crmDeal('opp-3', { name: 'Direct sale', company: KESTREL, stage: 'NEW', updatedAt: at(3) }),
  crmDeal('opp-4', { name: 'Heron expansion', company: HERON, partnerCompanyIds: ['crm-fab'], stage: 'PROPOSAL', updatedAt: at(4) }),
];
const STAGES = [
  { crmValue: 'NEW', crmLabel: 'New', desk: 'registered' }, { crmValue: 'SCREENING', crmLabel: 'Screening', desk: 'first_call' },
  { crmValue: 'MEETING', crmLabel: 'Meeting', desk: 'demo' }, { crmValue: 'PROPOSAL', crmLabel: 'Proposal', desk: 'negotiation' },
  { crmValue: 'CUSTOMER', crmLabel: 'Customer', desk: 'won' },
] as const;

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/**
 * A company with Northwind (a reseller) and Fabrikam (a reseller and a referral partner), and a fake Twenty with their
 * companies and `deals`. Events cleared.
 */
async function world({ deals = DEALS, mayChangeModel }: { deals?: CrmDeal[]; mayChangeModel?: boolean } = {}) {
  const deps = makeTestDeps({ companies: { u1: companyId, u2: 'co_bbbbbbbbbb' } });
  const crm = createFakeCrm({ companies: [NORTHWIND, FABRIKAM], deals, ...(mayChangeModel === undefined ? {} : { mayChangeModel }) });
  const crmFor = vi.fn(() => crm);
  deps.crmFor = crmFor;
  await readPartners(deps, owner, { companyId });
  const account = async (company: string, website: string) =>
    value(await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'account', values: { company, website } } })).entityId!;
  const partner = async (accountId: string, partnerType: string) =>
    value(await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'partner', values: { accountId, partnerType } } })).entityId!;
  const northwind = await account('Northwind', 'https://northwind.example');
  const fabrikam = await account('Fabrikam', 'fabrikam.example');
  const nwReseller = await partner(northwind, 'reseller');
  const fabReseller = await partner(fabrikam, 'reseller');
  const fabReferral = await partner(fabrikam, 'referral');
  deps.events.events.length = 0;
  return { deps, crm, crmFor, northwind, fabrikam, nwReseller, fabReseller, fabReferral };
}
type World = Awaited<ReturnType<typeof world>>;

const connect = (w: World, over: Record<string, unknown> = {}) =>
  crmConnect(w.deps, owner, { companyId, kind: 'twenty', baseUrl: ADDRESS, key: KEY, ...over });
const match = (w: World, partners = [{ crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId: w.northwind }], stages: readonly object[] = STAGES) =>
  crmMatch(w.deps, owner, { companyId, stages, partners });

/** Connected, set up and matched (Northwind only), with the first read done. Events cleared. */
async function connected(options: Parameters<typeof world>[0] = {}, partners?: (w: World) => Parameters<typeof match>[1]) {
  const w = await world(options);
  value(await connect(w));
  value(await crmSetUp(w.deps, owner, { companyId, lostStage: false }));
  value(await match(w, partners?.(w)));
  w.deps.events.events.length = 0;
  return w;
}

async function bookOf(w: World): Promise<DealBook> {
  const entry = await w.deps.directory.dealBook(companyId);
  if (!entry) throw new Error('no Deals file');
  const read = await w.deps.dealBooks.read({ fileId: entry.fileId });
  if (!read.ok) throw new Error('unreadable');
  return read.snapshot.value;
}
const connection = (w: World) => w.deps.crmConnections.rows[0]!;

describe('crmConnect', () => {
  it('checks the key and saves the connection, the key encrypted in the store, and answers what Twenty has', async () => {
    const w = await world();
    const out = await connect(w);
    expect(out).toEqual({ ok: true, value: { setup: { partnerLink: 'missing', stages: expect.any(Array), lostStage: false, mayChangeModel: null }, matched: false } });
    expect(w.crmFor).toHaveBeenCalledWith({ kind: 'twenty', baseUrl: ADDRESS, partnerField: null }, KEY);
    expect(w.deps.crmConnections.rows).toEqual([expect.objectContaining({
      userId: 'u1', companyId, kind: 'twenty', baseUrl: ADDRESS, keyLast4: '1234', status: 'active', matchedAt: null, cursor: null, key: KEY,
    })]);
    expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'crm.connect', fileId: '', entityIds: [connection(w).id] })]);
    expect(JSON.stringify(w.deps.events.events)).not.toContain(KEY);
  });

  it('a key Twenty refuses saves nothing and says so', async () => {
    const w = await world();
    w.crm.failNext('auth');
    expect(await connect(w)).toEqual({
      ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty'), fieldErrors: { key: COPY.CRM_KEY_REFUSED('Twenty') },
    });
    expect(w.deps.crmConnections.rows).toEqual([]);
    expect(w.deps.events.events).toEqual([]);
  });

  it('trims the pasted key, and refuses an empty one or one with a character a header can’t carry, before any request', async () => {
    const w = await world();
    for (const key of ['', '   ', 'abc def', 'abc\u0000def', 'abcé', 'abc\ndef', 'tök']) {
      expect(await connect(w, { key })).toMatchObject({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty'), fieldErrors: { key: expect.any(String) } });
    }
    expect(w.crm.requests).toBe(0);
    expect(w.deps.crmConnections.rows).toEqual([]);
    value(await connect(w, { key: `  ${KEY}\n` }));
    expect(w.crmFor).toHaveBeenCalledWith(expect.anything(), KEY);
    expect(connection(w)).toMatchObject({ key: KEY, keyLast4: '1234' });
  });

  it('refuses an address that isn’t http or https, carries a user name, or isn’t one at all, before any request', async () => {
    const w = await world();
    for (const baseUrl of ['ftp://crm.example.com', 'https://ruth:pw@crm.example.com', 'crm example', '', 'https://crm.example.com/?x=1']) {
      expect(await connect(w, { baseUrl })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_ADDRESS, fieldErrors: { baseUrl: COPY.CRM_ADDRESS } });
    }
    expect(w.crm.requests).toBe(0);
    value(await connect(w, { baseUrl: ' https://CRM.example.com/ ' }));
    expect(connection(w).baseUrl).toBe('https://crm.example.com');
  });

  it('answers what the CRM said, in Desk’s words: an address it may not call, an old version, no answer', async () => {
    const w = await world();
    w.crm.failNext('address');
    expect(await connect(w)).toMatchObject({ ok: false, error: 'invalid', message: COPY.CRM_ADDRESS, fieldErrors: { baseUrl: COPY.CRM_ADDRESS } });
    w.crm.failNext('unavailable');
    expect(await connect(w)).toMatchObject({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    // The adapter names the version it found.
    const old = COPY.CRM_OLD_VERSION('Twenty', '2.49.9');
    w.deps.crmFor = () => ({ ...w.crm, check: async () => ({ ok: false as const, error: 'old_version' as const, message: old }) });
    expect(await connect(w)).toMatchObject({ ok: false, error: 'invalid', message: old });
    expect(w.deps.crmConnections.rows).toEqual([]);
  });

  it('a new key at the same address keeps the connection: its id, match, cursor and times; the job reads on from the old cursor', async () => {
    const w = await connected();
    const before = { ...connection(w) };
    expect(before).toMatchObject({ matchedAt: TEST_NOW, cursor: { updatedAt: at(4), id: 'opp-4' } });
    w.crm.failNext('auth');
    expect(await crmSync(w.deps, owner, { companyId })).toMatchObject({ ok: false, message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(connection(w).status).toBe('needs_key');
    await w.crm.update('opp-2', { stage: 'MEETING' });

    // The same address, typed another way: the same connection, with the new key.
    expect(await connect(w, { key: 'renewed-key-wxyz', baseUrl: ' https://CRM.example.com/ ' })).toEqual({
      ok: true, value: { setup: expect.objectContaining({ partnerLink: 'present' }), matched: true },
    });
    expect(w.deps.crmConnections.rows).toEqual([{ ...before, keyLast4: 'wxyz', status: 'active', key: 'renewed-key-wxyz' }]);
    expect(w.deps.events.events.at(-1)).toMatchObject({ command: 'crm.connect', entityIds: [before.id] });
    expect((await w.deps.crmConnections.due('2026-10-29T10:00:00.000Z', 15 * 60_000)).map((c) => c.id)).toEqual([before.id]);
    const pages = vi.spyOn(w.crm, 'changedSince');
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 1, more: false } });
    expect(pages.mock.calls[0]![0]).toEqual(before.cursor);
    expect((await bookOf(w)).deals.find((d) => d.crmId === 'opp-2')).toMatchObject({ stage: 'demo' });
  });

  it('another address is refused while the Deals file has deals from the CRM: nothing saved, nothing asked of it (ruling F1)', async () => {
    const w = await connected();
    expect((await bookOf(w)).deals.filter((d) => d.crmId !== null)).toHaveLength(2);
    const before = { ...connection(w) };
    const requests = w.crm.requests;
    const refusal = COPY.CRM_OTHER_ADDRESS('Twenty', ADDRESS);
    expect(await connect(w, { baseUrl: 'https://twenty.example.org', key: 'other-key-5678' })).toEqual({
      ok: false, error: 'invalid', message: refusal, fieldErrors: { baseUrl: refusal },
    });
    expect(w.deps.crmConnections.rows).toEqual([before]);
    expect(w.crmFor).not.toHaveBeenCalledWith(expect.objectContaining({ baseUrl: 'https://twenty.example.org' }), expect.anything());
    expect(w.crm.requests).toBe(requests);
    expect(w.deps.events.events).toEqual([]);
    // The same address, typed another way, is the same connection: only its key changes.
    value(await connect(w, { baseUrl: ' https://CRM.example.com/ ', key: 'renewed-key-wxyz' }));
    expect(w.deps.crmConnections.rows).toEqual([{ ...before, keyLast4: 'wxyz', key: 'renewed-key-wxyz' }]);
  });

  it('another address starts over when no deal came from the CRM: a new connection, not matched, read from the start', async () => {
    const w = await connected({ deals: [] });
    expect((await bookOf(w)).deals).toEqual([]);
    const before = connection(w);
    expect(await connect(w, { baseUrl: 'https://twenty.example.org', key: 'other-key-5678' })).toEqual({
      ok: true, value: { setup: expect.any(Object), matched: false },
    });
    expect(w.deps.crmConnections.rows).toEqual([expect.objectContaining({
      baseUrl: 'https://twenty.example.org', keyLast4: '5678', matchedAt: null, cursor: null, lastReadAt: null, walkedAt: null,
    })]);
    expect(connection(w).id).not.toBe(before.id);
    // Another path at the same host is another address too.
    value(await connect(w, { baseUrl: 'https://twenty.example.org/crm', key: 'other-key-5678' }));
    expect(connection(w).baseUrl).toBe('https://twenty.example.org/crm');
  });

  it('on a company server keeps the connection on the workspace, so removing the admin who connected leaves it', async () => {
    const deps = makeTestDeps({ companies: { ws_aaaaaaaaaa: companyId } });
    deps.crmFor = () => createFakeCrm();
    const admin: Actor = { kind: 'owner', userId: 'ws_aaaaaaaaaa', displayName: 'Anna', member: { personId: 'u_anna', role: 'admin' } };
    value(await crmConnect(deps, admin, { companyId, kind: 'twenty', baseUrl: ADDRESS, key: KEY }));
    expect(deps.crmConnections.rows[0]!.userId).toBe('ws_aaaaaaaaaa');
    expect(deps.events.events[0]).toMatchObject({ command: 'crm.connect', actorUserId: 'u_anna' });
    await deps.crmConnections.deleteForUser('u_anna');
    expect(deps.crmConnections.rows).toHaveLength(1);
    // Connecting is the admin's, as Storage is on Settings.
    const manager: Actor = { ...admin, member: { personId: 'u_ben', role: 'partnerManager' } };
    expect(await crmConnect(deps, manager, { companyId, kind: 'twenty', baseUrl: ADDRESS, key: KEY })).toEqual(FORBIDDEN);
  });

  it('refuses another company, an agent, and input it doesn’t know', async () => {
    const w = await world();
    expect(await crmConnect(w.deps, owner, { companyId: 'co_bbbbbbbbbb', kind: 'twenty', baseUrl: ADDRESS, key: KEY })).toEqual(FORBIDDEN);
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(await crmConnect(w.deps, agent(level), { companyId, kind: 'twenty', baseUrl: ADDRESS, key: KEY })).toEqual(FORBIDDEN);
    }
    expect(await connect(w, { kind: 'hubspot' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await connect(w, { extra: 1 })).toMatchObject({ ok: false, error: 'invalid' });
    expect(w.crm.requests).toBe(0);
    expect(w.deps.crmConnections.rows).toEqual([]);
  });
});

describe('without a CRM adapter (crmFor)', () => {
  it('answers unavailable, never a fake CRM: connect, status, a read', async () => {
    const w = await connected();
    const before = await bookOf(w);
    delete w.deps.crmFor;
    const unavailable = { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') };
    expect(await connect(w)).toEqual(unavailable);
    expect(await crmStatus(w.deps, owner, { companyId })).toEqual(unavailable);
    expect(await crmSync(w.deps, owner, { companyId, full: true })).toEqual(unavailable);
    expect(await bookOf(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('gives one fake CRM of each kind in the commands’ test deps, the same every time, for a test to reach', () => {
    const deps = makeTestDeps();
    const twenty = deps.crmFor!({ kind: 'twenty', baseUrl: ADDRESS, partnerField: null }, KEY);
    const hubspot = deps.crmFor!({ kind: 'hubspot', baseUrl: ADDRESS, partnerField: 'partnerstandard_desk_partner' }, KEY);
    expect(twenty.kind).toBe('twenty');
    expect(hubspot.kind).toBe('hubspot');
    expect(twenty).toBe(deps.fakeCrms.twenty);
    expect(hubspot).toBe(deps.fakeCrms.hubspot);
    expect(deps.crmFor!({ kind: 'hubspot', baseUrl: ADDRESS, partnerField: null }, KEY)).toBe(hubspot);
  });

  it('is the fake CRM in the commands’ test deps, set there on purpose', () => {
    expect(makeTestDeps().crmFor?.({ kind: 'twenty', baseUrl: ADDRESS, partnerField: null }, KEY)).toMatchObject({ kind: 'twenty', putDeal: expect.any(Function) });
  });
});

describe('crmSetUp', () => {
  it('adds the partner link, and Lost only when asked', async () => {
    const w = await world();
    value(await connect(w));
    const first = value(await crmSetUp(w.deps, owner, { companyId, lostStage: false }));
    expect(first.setup).toMatchObject({ partnerLink: 'present', lostStage: false });
    expect(first.setup.stages.map((s) => s.value)).toEqual(['NEW', 'SCREENING', 'MEETING', 'PROPOSAL', 'CUSTOMER']);
    const second = value(await crmSetUp(w.deps, owner, { companyId, lostStage: true }));
    expect(second.setup).toMatchObject({ partnerLink: 'present', lostStage: true });
    expect(second.setup.stages.map((s) => s.value)).toEqual(['NEW', 'SCREENING', 'MEETING', 'PROPOSAL', 'CUSTOMER', 'LOST']);
    expect(w.deps.events.events.map((e) => [e.command, e.entityIds])).toEqual([
      ['crm.connect', [connection(w).id]], ['crm.setUp', [connection(w).id]], ['crm.setUp', [connection(w).id]],
    ]);
  });

  it('a key that may not change the data model answers forbidden, so the screen shows the steps by hand', async () => {
    const w = await world({ mayChangeModel: false });
    value(await connect(w));
    expect(await crmSetUp(w.deps, owner, { companyId, lostStage: true })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(w.deps.events.events.map((e) => e.command)).toEqual(['crm.connect']);
  });

  it('is not found before a connection, and an agent may not', async () => {
    const w = await world();
    expect(await crmSetUp(w.deps, owner, { companyId, lostStage: false })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    value(await connect(w));
    expect(await crmSetUp(w.deps, agent('change'), { companyId, lostStage: false })).toEqual(FORBIDDEN);
  });
});

describe('crmMatch', () => {
  it('refuses a match that leaves a stage out, and writes nothing', async () => {
    const w = await world();
    value(await connect(w));
    value(await crmSetUp(w.deps, owner, { companyId, lostStage: true }));
    expect(await match(w)).toEqual({
      ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING, fieldErrors: { stages: COPY.CRM_STAGES_MISSING },
    });
    expect(await match(w, undefined, STAGES.slice(1))).toMatchObject({ ok: false, message: 'Every stage needs a match.' });
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
    expect(connection(w).matchedAt).toBeNull();
  });

  it('refuses a stage twice, and a partner that isn’t in the Partners file', async () => {
    const w = await world();
    value(await connect(w));
    expect(await match(w, undefined, [...STAGES, STAGES[0]])).toMatchObject({ ok: false, error: 'invalid' });
    expect(await match(w, [{ crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId: 'a_gone01' }])).toMatchObject({
      ok: false, error: 'invalid', message: COPY.PARTNER_GONE,
    });
    expect(await match(w, [
      { crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId: w.northwind }, { crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId: w.fabrikam },
    ])).toMatchObject({ ok: false, error: 'invalid' });
    expect(connection(w).matchedAt).toBeNull();
  });

  it('writes the stage and partner rows, then the first read brings in the two deals that name a matched partner', async () => {
    const w = await world();
    value(await connect(w));
    value(await crmSetUp(w.deps, owner, { companyId, lostStage: false }));
    // A stage the CRM doesn't have is not kept.
    const out = value(await match(w, undefined, [...STAGES, { crmValue: 'GONE', crmLabel: 'Gone', desk: 'lost' }]));
    const book = await bookOf(w);
    expect(out.snapshot.value).toEqual(book);
    // What the first read brought: two deals on the list, one that needs a person.
    expect(out.firstRead).toEqual({ deals: 2, problems: 1 });
    expect(book.crm.filter((r) => r.kind === 'stage').map((r) => [r.crmId, r.crmName, r.desk])).toEqual(STAGES.map((s) => [s.crmValue, s.crmLabel, s.desk]));
    expect(book.crm.filter((r) => r.kind === 'partner').map((r) => [r.crmId, r.crmName, r.desk, r.updatedBy])).toEqual([['crm-nw', 'Northwind', w.northwind, 'Ruth']]);
    expect(book.deals.map((d) => [d.crmId, d.partnerId, d.customer, d.customerWebsite, d.name, d.value, d.status, d.stage, d.broughtBy, d.ourOwner, d.updatedBy]))
      .toEqual([
        ['opp-1', w.nwReseller, 'Kestrel Bakery', 'kestrel.example', 'Kestrel rollout', 12000, 'open', 'demo', 'unset', 'Ruth Meyer', 'From Twenty'],
        ['opp-2', w.nwReseller, 'Osprey Tools', 'osprey.example', 'Osprey pilot', null, 'open', 'registered', 'unset', 'Ruth Meyer', 'From Twenty'],
      ]);
    // Fabrikam isn't matched: its deal is a problem for a person, not a guess.
    expect(book.crm.filter((r) => r.kind === 'problem').map((r) => [r.crmId, r.desk])).toEqual([['opp-4', 'partner:crm-fab']]);
    expect(connection(w)).toMatchObject({
      matchedAt: TEST_NOW, lastReadAt: TEST_NOW, lastFullAt: TEST_NOW, cursor: { updatedAt: at(4), id: 'opp-4' }, walkedAt: TEST_NOW,
    });
    const fileId = (await w.deps.directory.dealBook(companyId))!.fileId;
    expect(w.deps.events.events.map((e) => [e.command, e.fileId, e.entityIds])).toEqual([
      ['crm.connect', '', [connection(w).id]], ['crm.setUp', '', [connection(w).id]], ['crm.match', fileId, [connection(w).id]],
      ['crm.sync', fileId, book.deals.map((d) => d.id)],
    ]);
    expect(JSON.stringify(w.deps.events.events)).not.toMatch(/Kestrel|Northwind|Osprey/);
  });

  it('a second match keeps the rows that stay, and reads every deal again from the start under the new match', async () => {
    const w = await connected();
    const before = await bookOf(w);
    const stages = STAGES.map((s) => (s.crmValue === 'NEW' ? { ...s, desk: 'first_call' } : s));
    value(await match(w, undefined, stages));
    const after = await bookOf(w);
    expect(after.crm.filter((r) => r.kind === 'stage').map((r) => r.id)).toEqual(before.crm.filter((r) => r.kind === 'stage').map((r) => r.id));
    expect(after.deals.find((d) => d.crmId === 'opp-2')).toMatchObject({ stage: 'first_call', id: before.deals.find((d) => d.crmId === 'opp-2')!.id });
    expect(after.deals).toHaveLength(2);
  });

  it('an agent may not match', async () => {
    const w = await world();
    value(await connect(w));
    expect(await crmMatch(w.deps, agent('propose'), { companyId, stages: STAGES, partners: [] })).toEqual(FORBIDDEN);
  });
});

describe('crmSync', () => {
  it('reads only what changed since the cursor, and a read with nothing changed writes nothing and records nothing', async () => {
    const w = await connected();
    const apply = vi.spyOn(w.deps.dealBooks, 'apply');
    const applyMany = vi.spyOn(w.deps.dealBooks, 'applyMany');
    const cursor = connection(w).cursor;
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 0, more: false } });
    expect(apply).not.toHaveBeenCalled();
    expect(applyMany).not.toHaveBeenCalled();
    expect(w.deps.events.events).toEqual([]);
    // An empty page keeps the cursor.
    expect(connection(w).cursor).toEqual(cursor);

    await w.crm.update('opp-2', { stage: 'SCREENING', amount: { value: 5000, currency: 'EUR' } });
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 1, more: false } });
    const deal = (await bookOf(w)).deals.find((d) => d.crmId === 'opp-2')!;
    expect(deal).toMatchObject({ stage: 'first_call', value: 5000 });
    expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'crm.sync', entityIds: [deal.id] })]);
    // Twenty said nothing is left after it: the next read starts after the last deal read (the fake moves a changed
    // deal one second past every time it holds).
    expect(connection(w).cursor).toEqual({ updatedAt: new Date(Date.parse(at(4)) + 1000).toISOString(), id: 'opp-2' });
  });

  it('after the key is revoked marks the connection needs_key, writes nothing and removes no deal; then reads no more', async () => {
    const w = await connected();
    const before = connection(w);
    w.crm.failNext('auth');
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(connection(w)).toMatchObject({ status: 'needs_key', cursor: before.cursor, lastReadAt: before.lastReadAt });
    expect((await bookOf(w)).deals.map((d) => d.crmId)).toEqual(['opp-1', 'opp-2']);
    const requests = w.crm.requests;
    expect(await crmSync(w.deps, owner, { companyId })).toMatchObject({ ok: false, message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(w.crm.requests).toBe(requests);
    expect(w.deps.events.events).toEqual([]);
  });

  it('when Twenty doesn’t answer changes nothing, so the next read tries again', async () => {
    const w = await connected();
    const before = { ...connection(w) };
    w.crm.failNext('unavailable');
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    expect(connection(w)).toEqual(before);
    expect((await bookOf(w)).deals).toHaveLength(2);
  });

  it(`reads one page of ${CRM_PAGE} a call: a full page answers more, a read past its budget reads nothing, the next continues from the cursor`, async () => {
    const many = Array.from({ length: 2 * CRM_PAGE + 5 }, (_, i) =>
      crmDeal(`opp-${String(i).padStart(3, '0')}`, { name: `Deal ${i}`, company: KESTREL, partnerCompanyIds: ['crm-nw'], updatedAt: at(i) }));
    const w = await connected({ deals: many });
    expect((await bookOf(w)).deals).toHaveLength(CRM_PAGE);
    expect(connection(w).cursor).toEqual({ updatedAt: at(CRM_PAGE - 1), id: `opp-${String(CRM_PAGE - 1).padStart(3, '0')}` });

    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: CRM_PAGE, more: true } });
    const requests = w.crm.requests;
    const cursor = connection(w).cursor;
    expect(await crmSync(w.deps, owner, { companyId }, { until: 1_000, now: () => 1_001 })).toEqual({ ok: true, value: { changed: 0, more: true } });
    expect(w.crm.requests).toBe(requests);
    expect(connection(w).cursor).toEqual(cursor);

    expect(await crmSync(w.deps, owner, { companyId }, { until: 1_000, now: () => 999 })).toEqual({ ok: true, value: { changed: 5, more: false } });
    const crmIds = (await bookOf(w)).deals.map((d) => d.crmId);
    expect(crmIds).toHaveLength(many.length);
    expect(new Set(crmIds).size).toBe(many.length);
  });

  it('once a day, and when asked, reads every partner deal, so a deal removed from Twenty for good leaves the list', async () => {
    const w = await connected();
    await w.crm.remove('opp-2', 'destroy');
    value(await crmSync(w.deps, owner, { companyId }));
    expect((await bookOf(w)).deals.map((d) => d.crmId)).toEqual(['opp-1', 'opp-2']);

    const nextDay = { ...w.deps, clock: () => '2026-10-29T10:00:00.000Z' };
    expect(await crmSync(nextDay, owner, { companyId })).toEqual({ ok: true, value: { changed: 1, more: false } });
    expect((await bookOf(w)).deals.map((d) => d.crmId)).toEqual(['opp-1']);
    // Twenty said it has no such deal: nothing of it is kept for its return.
    expect((await bookOf(w)).crm.filter((r) => r.kind === 'kept')).toEqual([]);
    expect(connection(w)).toMatchObject({ lastFullAt: '2026-10-29T10:00:00.000Z', lastReadAt: '2026-10-29T10:00:00.000Z' });

    await w.crm.remove('opp-1', 'destroy');
    expect(await crmSync(w.deps, owner, { companyId, full: true })).toEqual({ ok: true, value: { changed: 1, more: false } });
    expect((await bookOf(w)).deals).toEqual([]);
  });

  it('the full pass asks about 20 other deals each day, so two days in a row ask 40 different ones', async () => {
    const w = await connected();
    // 45 deals Desk shows that Twenty no longer lists with a partner, read before the cursor.
    const ids = Array.from({ length: 45 }, (_, i) => `opp-q${String(i).padStart(2, '0')}`);
    for (const id of ids) await w.crm.putDeal(crmDeal(id, { company: KESTREL, updatedAt: at(0) }));
    const fileId = (await w.deps.directory.dealBook(companyId))!.fileId;
    const rows = ids.map((id): DealBookChange => ({ kind: 'crmSet', values: {
      partnerId: w.nwReseller, crmId: id, customer: 'Kestrel Bakery', customerWebsite: 'kestrel.example', name: id, value: null, status: 'open',
      stage: 'registered', stageSince: '2026-10-20', closedOn: null, ourOwner: '',
    } }));
    expect((await w.deps.dealBooks.applyMany({ fileId }, rows, { now: TEST_NOW, actor: 'From Twenty' })).ok).toBe(true);
    const asked = vi.spyOn(w.crm, 'deal');
    value(await crmSync({ ...w.deps, clock: () => '2026-10-29T10:00:00.000Z' }, owner, { companyId }));
    const first = asked.mock.calls.map((call) => call[0]);
    asked.mockClear();
    value(await crmSync({ ...w.deps, clock: () => '2026-10-30T10:00:00.000Z' }, owner, { companyId }));
    const second = asked.mock.calls.map((call) => call[0]);
    expect(first).toHaveLength(20);
    expect(second).toHaveLength(20);
    expect(new Set([...first, ...second]).size).toBe(40);
  });

  it('the full pass asks about the deals of made and problem rows too, so a made row goes once its deal is gone for good', async () => {
    const w = await connected();
    const fileId = (await w.deps.directory.dealBook(companyId))!.fileId;
    const put = await w.deps.dealBooks.applyMany({ fileId }, [
      { kind: 'crmPut', row: { id: 'cr_made01', kind: 'made', crmId: 'opp-made', crmName: 'Gull launch', desk: '' } },
      { kind: 'crmPut', row: { id: 'cr_prob01', kind: 'problem', crmId: 'opp-prob', crmName: 'Tern pilot', desk: 'protected:dr_aaaaaa' } },
    ], { now: TEST_NOW, actor: 'Test' });
    expect(put.ok).toBe(true);
    const asked = vi.spyOn(w.crm, 'deal');
    value(await crmSync(w.deps, owner, { companyId, full: true }));
    expect(asked.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(['opp-made', 'opp-prob']));
    expect((await bookOf(w)).crm.filter((r) => r.kind === 'made' || r.crmId === 'opp-prob')).toEqual([]);
  });

  it('a deal moved to Twenty’s trash leaves the list on the next read', async () => {
    const w = await connected();
    await w.crm.remove('opp-1', 'trash');
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 1, more: false } });
    expect((await bookOf(w)).deals.map((d) => d.crmId)).toEqual(['opp-2']);
  });

  it('two reads at once never show one deal twice: the later write meets the earlier, reads the file again and finds nothing to do', async () => {
    const w = await connected();
    await w.crm.putDeal(crmDeal('opp-5', { name: 'Gull launch', company: KESTREL, partnerCompanyIds: ['crm-nw'], updatedAt: at(30) }));
    const applyMany = w.deps.dealBooks.applyMany.bind(w.deps.dealBooks);
    let nested = false;
    w.deps.dealBooks.applyMany = async (...args) => {
      if (!nested) {
        nested = true;
        // Another read from the same cursor finishes first.
        expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 1, more: false } });
      }
      return applyMany(...args);
    };
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 0, more: false } });
    expect((await bookOf(w)).deals.filter((d) => d.crmId === 'opp-5')).toHaveLength(1);
  });

  it('asks the CRM with a deadline: the caller’s budget, else 25 seconds from when the read began, on the commands’ clock', async () => {
    const w = await connected();
    const pages = vi.spyOn(w.crm, 'changedSince');
    const ids = vi.spyOn(w.crm, 'partnerDealIds');
    const budget = { until: 9_000, now: () => 1_000 };
    value(await crmSync(w.deps, owner, { companyId, full: true }, budget));
    expect(pages).toHaveBeenLastCalledWith(connection(w).cursor, CRM_PAGE, budget);
    expect(ids).toHaveBeenLastCalledWith(budget);

    value(await crmSync(w.deps, owner, { companyId, full: true }));
    const given = pages.mock.lastCall![2]!;
    expect(given.until).toBe(Date.parse(TEST_NOW) + 25_000);
    expect(given.now!()).toBe(Date.parse(TEST_NOW));
    expect(ids.mock.lastCall![0]).toBe(given);
  });

  it('is refused before the stages are matched, and for an agent; never makes a Deals file for nothing', async () => {
    const w = await world();
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    value(await connect(w));
    expect(await crmSync(w.deps, owner, { companyId })).toMatchObject({ ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING });
    for (const level of ['read', 'change', 'propose'] as const) expect(await crmSync(w.deps, agent(level), { companyId })).toEqual(FORBIDDEN);
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
  });
});

describe('the first walk', () => {
  /** Many old deals with no partner, then one deal a seller just gave a partner. */
  const OLD = Array.from({ length: 3 * CRM_PAGE }, (_, i) => crmDeal(`opp-old-${String(i).padStart(3, '0')}`, { company: KESTREL, updatedAt: at(i) }));
  const NEW = crmDeal('opp-new', { name: 'Gull launch', company: KESTREL, partnerCompanyIds: ['crm-nw'], updatedAt: at(500) });

  it('reads only deals that name a partner until it is done, so a deal marked today comes in with the first read', async () => {
    const w = await world({ deals: [...OLD, NEW] });
    const pages = vi.spyOn(w.crm, 'changedSince');
    value(await connect(w));
    value(await crmSetUp(w.deps, owner, { companyId, lostStage: false }));
    value(await match(w));
    expect((await bookOf(w)).deals.map((d) => d.crmId)).toEqual(['opp-new']);
    expect(pages.mock.calls.map((c) => c[3])).toEqual([{ partnersOnly: true }]);
    expect(connection(w)).toMatchObject({ walkedAt: TEST_NOW, cursor: { updatedAt: at(500), id: 'opp-new' } });

    // Done: every change from the cursor now, a partner cleared too.
    await w.crm.update('opp-new', { partnerCompanyIds: [] });
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 1, more: false } });
    expect(pages.mock.calls.at(-1)![3]).toBeUndefined();
    expect((await bookOf(w)).deals).toEqual([]);
  });

  it('is done only when a page answers that nothing is left; a new match walks again from the start', async () => {
    const partners = Array.from({ length: CRM_PAGE + 3 }, (_, i) =>
      crmDeal(`opp-${String(i).padStart(3, '0')}`, { company: KESTREL, partnerCompanyIds: ['crm-nw'], updatedAt: at(i) }));
    const w = await connected({ deals: [...OLD, ...partners] });
    const pages = vi.spyOn(w.crm, 'changedSince');
    expect(connection(w).walkedAt).toBeNull();
    expect(await crmSync(w.deps, owner, { companyId })).toEqual({ ok: true, value: { changed: 3, more: false } });
    expect(pages.mock.calls[0]![3]).toEqual({ partnersOnly: true });
    expect(connection(w).walkedAt).toBe(TEST_NOW);

    value(await match(w));
    expect(pages.mock.calls.at(-1)).toEqual([null, CRM_PAGE, expect.any(Object), { partnersOnly: true }]);
    expect(connection(w)).toMatchObject({ walkedAt: null, cursor: { updatedAt: at(CRM_PAGE - 1), id: `opp-${String(CRM_PAGE - 1).padStart(3, '0')}` } });
  });
});

describe('crmPickType', () => {
  it('writes the pick and reads that deal again: it comes in under the partner type picked', async () => {
    const w = await connected({}, (x) => [
      { crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId: x.northwind }, { crmCompanyId: 'crm-fab', crmName: 'Fabrikam', accountId: x.fabrikam },
    ]);
    expect((await bookOf(w)).crm.filter((r) => r.kind === 'problem').map((r) => [r.crmId, r.desk])).toEqual([['opp-4', `type:${w.fabrikam}`]]);
    const out = value(await crmPickType(w.deps, owner, { companyId, crmDealId: 'opp-4', partnerId: w.fabReferral }));
    const book = await bookOf(w);
    expect(out.snapshot.value).toEqual(book);
    expect(book.crm.filter((r) => r.kind === 'pick').map((r) => [r.crmId, r.crmName, r.desk, r.updatedBy])).toEqual([['opp-4', 'Heron expansion', w.fabReferral, 'Ruth']]);
    expect(book.crm.filter((r) => r.kind === 'problem')).toEqual([]);
    const heron = book.deals.find((d) => d.crmId === 'opp-4')!;
    expect(heron).toMatchObject({ partnerId: w.fabReferral, stage: 'negotiation' });
    expect(w.deps.events.events.map((e) => [e.command, e.entityIds])).toEqual([['crm.pickType', [connection(w).id]], ['crm.sync', [heron.id]]]);
  });

  it('reads the picked deal by its id, wherever it is among the CRM’s deals, and leaves the cursor where it was', async () => {
    const before = Array.from({ length: CRM_PAGE }, (_, i) =>
      crmDeal(`opp-a${String(i).padStart(2, '0')}`, { company: KESTREL, partnerCompanyIds: ['crm-nw'], updatedAt: at(i) }));
    const heron = crmDeal('opp-heron', { name: 'Heron expansion', company: HERON, partnerCompanyIds: ['crm-fab'], stage: 'PROPOSAL', updatedAt: at(200) });
    const w = await connected({ deals: [...before, heron] }, (x) => [
      { crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId: x.northwind }, { crmCompanyId: 'crm-fab', crmName: 'Fabrikam', accountId: x.fabrikam },
    ]);
    value(await crmSync(w.deps, owner, { companyId }));
    expect((await bookOf(w)).crm.filter((r) => r.kind === 'problem').map((r) => r.crmId)).toEqual(['opp-heron']);
    const cursor = connection(w).cursor;
    const pages = vi.spyOn(w.crm, 'changedSince');
    const one = vi.spyOn(w.crm, 'deal');
    value(await crmPickType(w.deps, owner, { companyId, crmDealId: 'opp-heron', partnerId: w.fabReferral }));
    expect(one).toHaveBeenCalledWith('opp-heron', expect.objectContaining({ until: Date.parse(TEST_NOW) + 25_000 }));
    expect(pages).not.toHaveBeenCalled();
    expect(connection(w).cursor).toEqual(cursor);
    expect((await bookOf(w)).deals.find((d) => d.crmId === 'opp-heron')).toMatchObject({ partnerId: w.fabReferral, stage: 'negotiation' });
  });

  it('a picked deal Twenty no longer has, or has in its trash, is left to the next read; the pick stays', async () => {
    const w = await connected({}, (x) => [
      { crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId: x.northwind }, { crmCompanyId: 'crm-fab', crmName: 'Fabrikam', accountId: x.fabrikam },
    ]);
    await w.crm.remove('opp-4', 'trash');
    const out = value(await crmPickType(w.deps, owner, { companyId, crmDealId: 'opp-4', partnerId: w.fabReferral }));
    expect(out.snapshot.value.crm.filter((r) => r.kind === 'pick').map((r) => r.desk)).toEqual([w.fabReferral]);
    expect(out.snapshot.value.deals.find((d) => d.crmId === 'opp-4')).toBeUndefined();
    expect(w.deps.events.events.map((e) => e.command)).toEqual(['crm.pickType']);
  });

  it('refuses a partner type that isn’t in the Partners file, and an agent', async () => {
    const w = await connected();
    expect(await crmPickType(w.deps, owner, { companyId, crmDealId: 'opp-4', partnerId: 'p_gone01' })).toMatchObject({ ok: false, message: COPY.PARTNER_GONE });
    expect(await crmPickType(w.deps, agent('change'), { companyId, crmDealId: 'opp-4', partnerId: w.fabReferral })).toEqual(FORBIDDEN);
    expect((await bookOf(w)).crm.filter((r) => r.kind === 'pick')).toEqual([]);
  });
});

describe('crmStatus', () => {
  it('answers no connection before one, and records nothing', async () => {
    const w = await world();
    expect(await crmStatus(w.deps, owner, { companyId })).toEqual({ ok: true, value: { connection: null, problems: [] } });
    expect(w.deps.events.events).toEqual([]);
  });

  it('answers the connection without its key, where a deal opens in Twenty, and the problems a person must see', async () => {
    const w = await connected();
    const out = value(await crmStatus(w.deps, owner, { companyId }));
    expect(out).toEqual({
      connection: {
        kind: 'twenty', baseUrl: ADDRESS, keyLast4: '1234', status: 'active', matched: true, lastReadAt: TEST_NOW,
        openUrl: 'https://crm.example.com/object/opportunity/{id}',
      },
      problems: [{ crmDealId: 'opp-4', dealName: 'Heron expansion', kind: 'partner', detail: 'crm-fab' }],
    });
    expect(JSON.stringify(out)).not.toContain(KEY);
    // An agent reads it too; a read records nothing.
    expect((await crmStatus(w.deps, agent('read'), { companyId })).ok).toBe(true);
    expect(w.deps.events.events).toEqual([]);
  });
});

describe('crmMatch, partners not named', () => {
  it('changes only the accounts it names: the others keep their saved match, an empty company id clears one', async () => {
    const w = await world();
    value(await connect(w));
    const ids: string[] = [];
    for (let i = 0; i < 45; i++) {
      const accountId = value(await changePartner(w.deps, owner, {
        companyId, change: { kind: 'add', entity: 'account', values: { company: `Partner ${i}`, website: `partner${i}.example` } },
      })).entityId!;
      value(await changePartner(w.deps, owner, { companyId, change: { kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } } }));
      ids.push(accountId);
    }
    value(await match(w, ids.map((accountId, i) => ({ crmCompanyId: `crm-${i}`, crmName: `Company ${i}`, accountId }))));
    value(await match(w, [
      { crmCompanyId: 'crm-new', crmName: 'Changed', accountId: ids[0]! },
      { crmCompanyId: '', crmName: '', accountId: ids[1]! },
      { crmCompanyId: 'crm-2', crmName: 'Company 2', accountId: ids[2]! },
    ]));
    const rows = (await bookOf(w)).crm.filter((r) => r.kind === 'partner');
    expect(rows).toHaveLength(44);
    expect(rows.find((r) => r.desk === ids[0])).toMatchObject({ crmId: 'crm-new', crmName: 'Changed' });
    expect(rows.find((r) => r.desk === ids[1])).toBeUndefined();
    expect(rows.find((r) => r.desk === ids[2])).toMatchObject({ crmId: 'crm-2' });
    for (let i = 3; i < 45; i++) expect(rows.find((r) => r.desk === ids[i])).toMatchObject({ crmId: `crm-${i}` });
  });
});

describe('crmCandidates', () => {
  it('answers Twenty’s stages with Desk’s proposals, and each partner account with the Twenty companies that may be it; records nothing', async () => {
    const w = await world();
    value(await connect(w));
    w.deps.events.events.length = 0;
    const out = value(await crmCandidates(w.deps, owner, { companyId }));
    expect(out.stages.map((s) => s.value)).toEqual(['NEW', 'SCREENING', 'MEETING', 'PROPOSAL', 'CUSTOMER']);
    expect(out.proposed).toEqual({ NEW: 'registered', SCREENING: 'first_call', MEETING: 'demo', PROPOSAL: 'negotiation', CUSTOMER: 'won' });
    expect(out.setup).toMatchObject({ partnerLink: 'missing' });
    expect(out.partners).toEqual([
      { accountId: w.northwind, company: 'Northwind', website: 'https://northwind.example', proposal: NORTHWIND, candidates: [NORTHWIND] },
      { accountId: w.fabrikam, company: 'Fabrikam', website: 'fabrikam.example', proposal: FABRIKAM, candidates: [FABRIKAM] },
    ]);
    expect(out.more).toBe(false);
    expect(out.current).toEqual({ stages: {}, partners: {} });
    expect(w.deps.events.events).toEqual([]);
  });

  it('once matched, proposes what was saved, also a company the search doesn’t find', async () => {
    const w = await connected();
    const stages = STAGES.map((s) => (s.crmValue === 'CUSTOMER' ? { ...s, desk: 'negotiation' } : s));
    value(await match(w, [{ crmCompanyId: 'crm-fab', crmName: 'Fabrikam', accountId: w.northwind }], stages));
    const out = value(await crmCandidates(w.deps, owner, { companyId }));
    expect(out.proposed.CUSTOMER).toBe('negotiation');
    // What is saved, apart from the proposals; empty before a match.
    expect(out.current.stages).toEqual({ NEW: 'registered', SCREENING: 'first_call', MEETING: 'demo', PROPOSAL: 'negotiation', CUSTOMER: 'negotiation' });
    expect(out.current.partners).toEqual({ [w.northwind]: 'crm-fab' });
    expect(out.partners.find((p) => p.accountId === w.northwind)).toMatchObject({
      proposal: { id: 'crm-fab', name: 'Fabrikam', website: '' }, candidates: [NORTHWIND],
    });
    expect(out.partners.find((p) => p.accountId === w.fabrikam)?.proposal).toEqual(FABRIKAM);
    // The accounts with no match yet come first.
    expect(out.partners.map((p) => p.accountId)).toEqual([w.fabrikam, w.northwind]);
  });

  it('looks up at most 40 accounts a call, those with no match first, and goes on after the account it is given', async () => {
    const w = await world();
    value(await connect(w));
    const others: string[] = [];
    for (let i = 0; i < 43; i++) {
      const accountId = value(await changePartner(w.deps, owner, {
        companyId, change: { kind: 'add', entity: 'account', values: { company: `Partner ${i}`, website: `partner${i}.example` } },
      })).entityId!;
      value(await changePartner(w.deps, owner, { companyId, change: { kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } } }));
      others.push(accountId);
    }
    value(await match(w));
    const search = vi.spyOn(w.crm, 'findCompanies');
    const first = value(await crmCandidates(w.deps, owner, { companyId }));
    expect(first.partners.map((p) => p.accountId)).toEqual([w.fabrikam, ...others.slice(0, 39)]);
    expect(first.more).toBe(true);
    expect(search).toHaveBeenCalledTimes(40);
    const rest = value(await crmCandidates(w.deps, owner, { companyId, after: first.partners.at(-1)!.accountId }));
    // Northwind is matched: it comes last.
    expect(rest.partners.map((p) => p.accountId)).toEqual([...others.slice(39), w.northwind]);
    expect(rest.more).toBe(false);
    expect(rest.stages).toEqual(first.stages);
    expect(await crmCandidates(w.deps, owner, { companyId, after: 'x'.repeat(65) })).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('is the owner’s: an agent may not', async () => {
    const w = await world();
    value(await connect(w));
    expect(await crmCandidates(w.deps, agent('read'), { companyId })).toEqual(FORBIDDEN);
  });
});

/**
 * A CRM where every call takes `ms` of the commands' clock, cut at its deadline as the adapter cuts a call: one that
 * doesn't fit in what is left takes what is left and fails as unavailable; past the deadline it asks nothing.
 */
function slowCrm(crm: CrmAdapter, clock: { at: number }, ms: number): CrmAdapter {
  const DOWN = { ok: false as const, error: 'unavailable' as const, message: 'The slow CRM ran out of time.' };
  const slow = <T>(deadline: CrmDeadline | undefined, call: () => Promise<CrmResult<T>>): Promise<CrmResult<T>> => {
    const left = deadline === undefined ? Infinity : deadline.until - (deadline.now ?? Date.now)();
    if (left <= 0) return Promise.resolve(DOWN);
    if (ms > left) {
      clock.at += left;
      return Promise.resolve(DOWN);
    }
    clock.at += ms;
    return call();
  };
  return {
    kind: crm.kind, traits: crm.traits, dealUrl: (id) => crm.dealUrl(id),
    check: (d) => slow(d, () => crm.check()),
    inspect: (d) => slow(d, () => crm.inspect()),
    setUp: (wanted, d) => slow(d, () => crm.setUp(wanted)),
    findCompanies: (query, d) => slow(d, () => crm.findCompanies(query)),
    searchCompanies: (name, d) => slow(d, () => crm.searchCompanies(name)),
    changedSince: (cursor, limit, d, options) => slow(d, () => crm.changedSince(cursor, limit, undefined, options)),
    deal: (id, d) => slow(d, () => crm.deal(id)),
    partnerDealIds: (d) => slow(d, () => crm.partnerDealIds()),
    dealsAt: (companyId, d) => slow(d, () => crm.dealsAt(companyId)),
    createCompany: (input, d) => slow(d, () => crm.createCompany(input)),
    createDeal: (input, d) => slow(d, () => crm.createDeal(input)),
    setPartner: (dealId, partner, d) => slow(d, () => crm.setPartner(dealId, partner)),
    trashDeal: (dealId, d) => slow(d, () => crm.trashDeal(dealId)),
  };
}

describe('crmSearchCompanies', () => {
  it('finds the CRM’s companies by name for the match screen, at most 20, by name; records nothing', async () => {
    const w = await world();
    for (let i = 10; i < 35; i += 1) await w.crm.company({ id: `crm-acme-${i}`, name: `Acme ${i}`, website: '' });
    await w.crm.company({ id: 'crm-nwp', name: 'Northwind Partners Ltd', website: 'nwp.example' });
    value(await connect(w));
    w.deps.events.events.length = 0;
    expect(await crmSearchCompanies(w.deps, owner, { companyId, query: ' north ' })).toEqual({
      ok: true, value: { companies: [NORTHWIND, { id: 'crm-nwp', name: 'Northwind Partners Ltd', website: 'nwp.example' }] },
    });
    expect(value(await crmSearchCompanies(w.deps, owner, { companyId, query: 'acme' })).companies).toHaveLength(20);
    expect(w.deps.events.events).toEqual([]);
  });

  it('asks with one deadline of 40 seconds, and takes a search of 2 to 100 characters only', async () => {
    const w = await world();
    value(await connect(w));
    const search = vi.spyOn(w.crm, 'searchCompanies');
    value(await crmSearchCompanies(w.deps, owner, { companyId, query: 'Fa' }));
    expect(search.mock.calls[0]![0]).toBe('Fa');
    expect(search.mock.calls[0]![1]!.until).toBe(Date.parse(TEST_NOW) + 40_000);
    for (const query of ['', ' f ', 'x'.repeat(101)]) {
      expect(await crmSearchCompanies(w.deps, owner, { companyId, query })).toMatchObject({ ok: false, error: 'invalid' });
    }
    expect(await crmSearchCompanies(w.deps, owner, { companyId, query: 'fab', extra: 1 })).toMatchObject({ ok: false, error: 'invalid' });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('is the owner’s, an admin’s on a company server, never an agent’s; before a connection, not found; a refused key says so', async () => {
    const w = await world();
    expect(await crmSearchCompanies(w.deps, owner, { companyId, query: 'fab' })).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    value(await connect(w));
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(await crmSearchCompanies(w.deps, agent(level), { companyId, query: 'fab' })).toEqual(FORBIDDEN);
    }
    expect(await crmSearchCompanies(w.deps, owner, { companyId: 'co_bbbbbbbbbb', query: 'fab' })).toEqual(FORBIDDEN);
    w.crm.failNext('auth');
    expect(await crmSearchCompanies(w.deps, owner, { companyId, query: 'fab' })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(connection(w).status).toBe('needs_key');
  });
});

describe('a slow CRM holds no command past its 40 seconds', () => {
  /** The world, with the commands' clock at `clock.at` and every CRM call `ms` long on it. */
  async function slowWorld(ms: number, options: Parameters<typeof world>[0] = {}) {
    const w = await world(options);
    const clock = { at: Date.parse(TEST_NOW) };
    w.deps.clock = () => new Date(clock.at).toISOString();
    const crm = slowCrm(w.crm, clock, ms);
    w.deps.crmFor = () => crm;
    return { ...w, clock, slow: crm };
  }

  it('connecting and setting up give every call one deadline, 40 seconds from their start', async () => {
    const w = await slowWorld(1_000);
    const check = vi.spyOn(w.slow, 'check');
    const inspect = vi.spyOn(w.slow, 'inspect');
    const setUp = vi.spyOn(w.slow, 'setUp');
    const started = w.clock.at;
    value(await connect(w));
    expect(check.mock.lastCall![0]).toMatchObject({ until: started + 40_000 });
    expect(inspect.mock.lastCall![0]).toBe(check.mock.lastCall![0]);
    const again = w.clock.at;
    value(await crmSetUp(w.deps, owner, { companyId, lostStage: true }));
    expect(setUp.mock.lastCall![1]).toMatchObject({ until: again + 40_000 });
  });

  it('crmCandidates over 40 accounts stops at its deadline, with more, and skips no account', async () => {
    const w = await slowWorld(9_000);
    value(await connect(w));
    for (let i = 0; i < 38; i++) {
      const accountId = value(await changePartner(w.deps, owner, {
        companyId, change: { kind: 'add', entity: 'account', values: { company: `Partner ${i}`, website: `partner${i}.example` } },
      })).entityId!;
      value(await changePartner(w.deps, owner, { companyId, change: { kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } } }));
    }
    const started = w.clock.at;
    const first = value(await crmCandidates(w.deps, owner, { companyId }));
    // 9 seconds for the stages, then 9 an account: three fit in 40; the fourth runs out of time and isn't answered.
    expect(first.partners).toHaveLength(3);
    expect(first.more).toBe(true);
    expect(w.clock.at - started).toBeLessThanOrEqual(40_000);
    const seen = first.partners.map((p) => p.accountId);
    let after = seen.at(-1)!;
    for (let page = 0; page < 20; page++) {
      const next = value(await crmCandidates(w.deps, owner, { companyId, after }));
      seen.push(...next.partners.map((p) => p.accountId));
      if (!next.more) break;
      after = seen.at(-1)!;
    }
    const all = value(await readPartners(w.deps, owner, { companyId })).value.accounts.map((a) => a.id);
    expect(seen).toHaveLength(40);
    expect([...seen].sort()).toEqual([...all].sort());
  });

  it('crmMatch ends within its 40 seconds, the read after it included', async () => {
    const w = await slowWorld(20_000);
    value(await connect(w));
    const started = w.clock.at;
    value(await match(w));
    // 20 seconds for the stages, 20 for the first page: the full pass waits for the next read.
    expect(w.clock.at - started).toBeLessThanOrEqual(40_000);
    expect((await bookOf(w)).deals.map((d) => d.crmId)).toEqual(['opp-1', 'opp-2']);
    expect(connection(w)).toMatchObject({ lastFullAt: null, matchedAt: expect.any(String) });
  });
});

describe('crmDisconnect and connecting again', () => {
  const disconnect = (w: World, actor: Actor = owner) => crmDisconnect(w.deps, actor, { companyId });

  it('turns the connection off: the key emptied, the match and the cursor kept, never due, and records its id only', async () => {
    const w = await connected();
    const before = { ...connection(w) };
    expect(await disconnect(w)).toEqual({ ok: true, value: null });
    expect(w.deps.crmConnections.rows).toEqual([{ ...before, status: 'off', keyLast4: '', key: '' }]);
    expect(before.matchedAt).not.toBeNull();
    expect(await w.deps.crmConnections.due('2026-12-30T10:00:00.000Z', 15 * 60_000)).toEqual([]);
    expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'crm.disconnect', fileId: '', entityIds: [before.id] })]);
    expect(JSON.stringify(w.deps.events.events)).not.toContain(KEY);
    const status = value(await crmStatus(w.deps, owner, { companyId }));
    expect(status.connection).toMatchObject({ status: 'off', keyLast4: '', matched: true, baseUrl: ADDRESS });
    // Again: nothing more to do, and no second event.
    expect(await disconnect(w)).toEqual({ ok: true, value: null });
    expect(w.deps.events.events).toHaveLength(1);
  });

  it('is not found without a connection, and no agent runs it, at any level', async () => {
    const w = await world();
    expect(await disconnect(w)).toMatchObject({ ok: false, error: 'not_found' });
    const c = await connected();
    for (const level of ['read', 'change', 'propose'] as const) expect(await disconnect(c, agent(level))).toEqual(FORBIDDEN);
    expect(connection(c).status).toBe('active');
    expect(await crmDisconnect(c.deps, owner, { companyId: 'co_bbbbbbbbbb' })).toEqual(FORBIDDEN);
    expect(await crmDisconnect(c.deps, owner, { companyId, extra: 1 })).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('reads and writes nothing while off: every command that asks the CRM answers not found, and no request is made', async () => {
    const w = await connected();
    value(await disconnect(w));
    const requests = w.crm.requests;
    const notFound = { ok: false, error: 'not_found', message: COPY.GONE };
    expect(await crmSync(w.deps, owner, { companyId })).toEqual(notFound);
    expect(await crmSetUp(w.deps, owner, { companyId, lostStage: false })).toEqual(notFound);
    expect(await crmCandidates(w.deps, owner, { companyId })).toEqual(notFound);
    expect(w.crm.requests).toBe(requests);
  });

  it('while off the list works as without a CRM: Add deal, a CRM deal’s value changed, and the deal removed, in Desk only', async () => {
    const w = await connected();
    const partnerId = (await bookOf(w)).deals.find((d) => d.crmId === 'opp-1')!.partnerId;
    expect(await addDeal(w.deps, owner, { companyId, values: { partnerId, customer: 'Kestrel' } })).toMatchObject({ ok: false, message: COPY.CRM_ADD_THERE('Twenty') });
    value(await disconnect(w));
    const requests = w.crm.requests;
    expect((await addDeal(w.deps, owner, { companyId, values: { partnerId, customer: 'Kestrel Bakery' } })).ok).toBe(true);
    const deal = (await bookOf(w)).deals.find((d) => d.crmId === 'opp-1')!;
    expect(await changeDeal(w.deps, owner, { companyId, id: deal.id, patch: { value: 9000 } })).toMatchObject({ ok: true });
    expect((await bookOf(w)).deals.find((d) => d.id === deal.id)).toMatchObject({ value: 9000, crmId: 'opp-1' });
    expect((await removeDeal(w.deps, owner, { companyId, id: deal.id })).ok).toBe(true);
    expect((await bookOf(w)).deals.some((d) => d.id === deal.id)).toBe(false);
    expect(w.crm.requests).toBe(requests);
    expect((await w.crm.deal('opp-1', { until: Date.now() + 10_000 }))).toMatchObject({ ok: true, value: expect.objectContaining({ id: 'opp-1' }) });
  });

  it('connect again at the same address keeps the match and the next read walks every partner deal, so the CRM’s value replaces the one typed in Desk', async () => {
    const w = await connected();
    const before = { ...connection(w) };
    const deal = (await bookOf(w)).deals.find((d) => d.crmId === 'opp-1')!;
    expect(deal.value).toBe(12000);
    value(await disconnect(w));
    value(await changeDeal(w.deps, owner, { companyId, id: deal.id, patch: { value: 9000 } }));

    expect(await connect(w, { baseUrl: ' https://CRM.example.com/ ', key: 'renewed-key-wxyz' })).toEqual({
      ok: true, value: { setup: expect.objectContaining({ partnerLink: 'present' }), matched: true },
    });
    expect(w.deps.crmConnections.rows).toEqual([{
      ...before, status: 'active', keyLast4: 'wxyz', key: 'renewed-key-wxyz', cursor: null, walkedAt: null, lastFullAt: null,
    }]);
    expect((await w.deps.crmConnections.due('2026-12-30T10:00:00.000Z', 15 * 60_000)).map((c) => c.id)).toEqual([before.id]);
    const pages = vi.spyOn(w.crm, 'changedSince');
    value(await crmSync(w.deps, owner, { companyId }));
    expect(pages.mock.calls[0]![0]).toBeNull();
    expect(pages.mock.calls[0]![3]).toEqual({ partnersOnly: true });
    expect((await bookOf(w)).deals.find((d) => d.id === deal.id)).toMatchObject({ value: 12000, crmId: 'opp-1' });
  });

  it('connect again at another address is refused, off or with a refused key, while deals from the CRM are on the list (F1)', async () => {
    const refusal = COPY.CRM_OTHER_ADDRESS('Twenty', ADDRESS);
    const other = { baseUrl: 'https://twenty.example.org', key: 'other-key-5678' };
    const off = await connected();
    value(await disconnect(off));
    const requests = off.crm.requests;
    const offRow = { ...connection(off) };
    expect(await connect(off, other)).toEqual({ ok: false, error: 'invalid', message: refusal, fieldErrors: { baseUrl: refusal } });
    expect(off.deps.crmConnections.rows).toEqual([offRow]);
    expect(off.crm.requests).toBe(requests);

    const refused = await connected();
    refused.crm.failNext('auth');
    expect(await crmSync(refused.deps, owner, { companyId })).toMatchObject({ ok: false });
    expect(connection(refused).status).toBe('needs_key');
    const needsKey = { ...connection(refused) };
    expect(await connect(refused, other)).toEqual({ ok: false, error: 'invalid', message: refusal, fieldErrors: { baseUrl: refusal } });
    expect(refused.deps.crmConnections.rows).toEqual([needsKey]);
    // At the same address, the connection comes back.
    value(await connect(off));
    expect(connection(off)).toMatchObject({ id: offRow.id, status: 'active' });
  });

  it('connect again at another address starts over when no deal came from the CRM: a new connection, not matched', async () => {
    const w = await connected({ deals: [] });
    const before = connection(w);
    value(await disconnect(w));
    expect(await connect(w, { baseUrl: 'https://twenty.example.org', key: 'other-key-5678' })).toMatchObject({ ok: true, value: { matched: false } });
    expect(w.deps.crmConnections.rows).toEqual([expect.objectContaining({ baseUrl: 'https://twenty.example.org', status: 'active', matchedAt: null, cursor: null })]);
    expect(connection(w).id).not.toBe(before.id);
  });

  it('a key Twenty refuses leaves the connection off', async () => {
    const w = await connected();
    value(await disconnect(w));
    w.crm.failNext('auth');
    expect(await connect(w)).toMatchObject({ ok: false, error: 'invalid' });
    expect(connection(w)).toMatchObject({ status: 'off', key: '' });
  });
});
