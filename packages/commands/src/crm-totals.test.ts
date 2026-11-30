import { keptTotalsOf, type CrmDeal, type CrmTotalsQuery, type DealBook } from '@partner-desk/core';
import { createFakeCrm } from '@partner-desk/core/crm-fake';
import { createMemoryDealBookStore } from '@partner-desk/storage';
import { COPY } from '@partner-desk/copy';
import { describe, expect, it, vi } from 'vitest';
import type { Actor } from './actor';
import { crmConnect, crmMatch, crmSetUp } from './crm';
import { crmTotals } from './crm-totals';
import { changePartner, readPartners } from './partners';
import { FORBIDDEN } from './result';
import { makeTestDeps, TEST_NOW } from './testing';

const companyId = 'co_aaaaaaaaaa';
const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
  kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
});
const STAGES = [
  { crmValue: 'NEW', crmLabel: 'New', desk: 'registered' }, { crmValue: 'SCREENING', crmLabel: 'Screening', desk: 'first_call' },
  { crmValue: 'MEETING', crmLabel: 'Meeting', desk: 'demo' }, { crmValue: 'PROPOSAL', crmLabel: 'Proposal', desk: 'negotiation' },
  { crmValue: 'CUSTOMER', crmLabel: 'Customer', desk: 'won' },
];
const deal = (id: string, over: Partial<CrmDeal>): CrmDeal => ({
  id, name: `SECRET ${id}`, company: { id: 'crm-kestrel', name: 'Kestrel Bakery', website: 'kestrel.example' }, partnerCompanyIds: [],
  stage: 'NEW', stageChangedAt: null, amount: null, closeDate: null, ownerName: 'Ruth Meyer', updatedAt: '2026-10-20T09:00:00.000Z', deletedAt: null, ...over,
});
/**
 * The CRM's deals on TEST_NOW (28 October 2026, the quarter from 1 October): two won this quarter (one in dollars), one
 * won last quarter, two won with no close date or a later one, two open.
 */
const DEALS: CrmDeal[] = [
  deal('opp-won-oct', { stage: 'CUSTOMER', closeDate: '2026-10-10', amount: { value: 1000, currency: 'EUR' } }),
  deal('opp-won-usd', { stage: 'CUSTOMER', closeDate: '2026-10-12', amount: { value: 900, currency: 'USD' } }),
  deal('opp-won-aug', { stage: 'CUSTOMER', closeDate: '2026-08-05', amount: { value: 400, currency: 'EUR' } }),
  deal('opp-won-late', { stage: 'CUSTOMER', closeDate: '2026-12-01', amount: { value: 50, currency: 'EUR' } }),
  deal('opp-won-none', { stage: 'CUSTOMER' }),
  deal('opp-open-1', { stage: 'NEW', amount: { value: 250, currency: 'EUR' } }),
  deal('opp-open-2', { stage: 'PROPOSAL', amount: { value: 750, currency: 'EUR' } }),
];
const QUARTER = 'won:2026-10-01:2026-10-28';
const LAST_QUARTER = 'won:2026-07-01:2026-09-30';
const YEAR = 'won:2025-10-29:2026-10-28';
const after = (ms: number) => new Date(Date.parse(TEST_NOW) + ms).toISOString();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/** A company with Northwind, Twenty (or HubSpot) connected and matched, events cleared, and a spy on the CRM's totals. */
async function world({ kind = 'twenty', lockWaitMs }: { kind?: 'twenty' | 'hubspot'; lockWaitMs?: number } = {}) {
  const deps = makeTestDeps({ companies: { u1: companyId } });
  if (lockWaitMs !== undefined) deps.dealBooks = createMemoryDealBookStore({ lockWaitMs });
  const crm = createFakeCrm({ kind, companies: [{ id: 'crm-nw', name: 'Northwind', website: 'northwind.example' }], deals: kind === 'twenty' ? DEALS : [] });
  deps.crmFor = () => crm;
  await readPartners(deps, owner, { companyId });
  const accountId = value(await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'account', values: { company: 'Northwind', website: 'northwind.example' } } })).entityId!;
  value(await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } } }));
  if (kind === 'twenty') {
    value(await crmConnect(deps, owner, { companyId, kind, baseUrl: 'https://crm.example.com', key: 'twenty-key-1234' }));
    value(await crmSetUp(deps, owner, { companyId, lostStage: false }));
    value(await crmMatch(deps, owner, { companyId, stages: STAGES, partners: [{ crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId }] }));
  } else {
    value(await crmConnect(deps, owner, { companyId, kind, key: 'pat-eu1-test-key-9876' }));
    value(await crmSetUp(deps, owner, { companyId, lostStage: false, field: { make: 'Partner' } }));
    const stages = [['appointmentscheduled', 'registered'], ['qualifiedtobuy', 'first_call'], ['presentationscheduled', 'demo'],
      ['decisionmakerboughtin', 'negotiation'], ['contractsent', 'negotiation'], ['closedwon', 'won'], ['closedlost', 'lost']]
      .map(([id, desk]) => ({ crmValue: `default:${id}`, crmLabel: id, desk }));
    value(await crmMatch(deps, owner, { companyId, stages, partners: [], pipelines: [{ crmId: 'default', crmName: 'Sales Pipeline', forNew: true }] }));
  }
  deps.events.events.length = 0;
  const fileId = (await deps.directory.dealBook(companyId))!.fileId;
  const answer = crm.totals.bind(crm);
  const totals = vi.spyOn(crm, 'totals');
  return { deps, crm, answer, totals, fileId, connection: () => deps.crmConnections.rows[0]! };
}
type World = Awaited<ReturnType<typeof world>>;

async function bookOf(w: World): Promise<DealBook> {
  const read = await w.deps.dealBooks.read({ fileId: w.fileId });
  if (!read.ok) throw new Error('unreadable');
  return read.snapshot.value;
}
const totalsRows = async (w: World) => (await bookOf(w)).crm.filter((row) => row.kind === 'totals');
const read = (w: World, input: Record<string, unknown> = {}, actor: Actor = owner) => crmTotals(w.deps, actor, { companyId, ...input });

describe('crmTotals', () => {
  it('keeps the totals as rows and records ids only', async () => {
    const w = await world();
    expect(await read(w)).toEqual({ ok: true, value: { read: true } });

    // The CRM is asked for the matched stages, today's three periods in the company's time zone and its currency.
    expect(w.totals).toHaveBeenCalledTimes(1);
    const [query, deadline] = w.totals.mock.calls[0]!;
    expect(query).toEqual({
      wonStages: ['CUSTOMER'], openStages: ['NEW', 'SCREENING', 'MEETING', 'PROPOSAL'], today: '2026-10-28', currency: 'EUR',
      ranges: [
        { key: QUARTER, from: '2026-10-01', to: '2026-10-28' }, { key: LAST_QUARTER, from: '2026-07-01', to: '2026-09-30' },
        { key: YEAR, from: '2025-10-29', to: '2026-10-28' },
      ],
    } satisfies CrmTotalsQuery);
    // Without a budget, 25 seconds on the commands' clock.
    expect(deadline!.until).toBe(Date.parse(TEST_NOW) + 25_000);
    expect(deadline!.now!()).toBe(Date.parse(TEST_NOW));

    // The counts and sums only, as the CRM's, when they were read: nothing of a CRM deal.
    const rows = await totalsRows(w);
    expect(rows.map((r) => [r.crmId, r.crmName, JSON.parse(r.desk), r.updatedAt, r.updatedBy])).toEqual([
      ['open', '', { deals: 2, value: 1000, otherCurrency: 0 }, TEST_NOW, 'From Twenty'],
      ['undated', '', { deals: 2 }, TEST_NOW, 'From Twenty'],
      [QUARTER, '', { deals: 2, value: 1000, otherCurrency: 1 }, TEST_NOW, 'From Twenty'],
      [LAST_QUARTER, '', { deals: 1, value: 400, otherCurrency: 0 }, TEST_NOW, 'From Twenty'],
      [YEAR, '', { deals: 3, value: 1400, otherCurrency: 1 }, TEST_NOW, 'From Twenty'],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/SECRET|opp-|Kestrel|Ruth/);
    // One event: the Deals file and the connection's id.
    expect(w.deps.events.events.map((e) => [e.command, e.fileId, e.entityIds])).toEqual([['crm.totals', w.fileId, [w.connection().id]]]);
    expect(JSON.stringify(w.deps.events.events)).not.toMatch(/SECRET|opp-|Kestrel|twenty-key/);

    // The next day (Ruling N): every row is put again, the same ones in place even when their numbers didn't change, and
    // the rows of ranges that aren't today's, or a second row of one total, go.
    const ids = new Map(rows.map((r) => [r.crmId, r.id]));
    const put = await w.deps.dealBooks.applyMany({ fileId: w.fileId }, [
      { kind: 'crmPut', row: { id: 'cr_twice1', kind: 'totals', crmId: 'open', crmName: '', desk: '{"deals":9,"value":9,"otherCurrency":0}' } },
    ], { now: TEST_NOW, actor: 'Test' });
    expect(put.ok).toBe(true);
    const NEXT_DAY = '2026-10-29T10:00:00.000Z';
    w.deps.clock = () => NEXT_DAY;
    expect(await read(w)).toEqual({ ok: true, value: { read: true } });
    const next = await totalsRows(w);
    expect(next.map((r) => [r.crmId, r.updatedAt])).toEqual([
      ['open', NEXT_DAY], ['undated', NEXT_DAY], [LAST_QUARTER, NEXT_DAY], ['won:2026-10-01:2026-10-29', NEXT_DAY], ['won:2025-10-30:2026-10-29', NEXT_DAY],
    ]);
    expect(next.find((r) => r.crmId === 'open')!.id).toBe(ids.get('open'));
    expect(next.find((r) => r.crmId === LAST_QUARTER)!.id).toBe(ids.get(LAST_QUARTER));
    expect(keptTotalsOf(await bookOf(w)).readAt).toBe(NEXT_DAY);
  });

  it('skips when fresh, reads when forced', async () => {
    const w = await world();
    value(await read(w));
    const writes = vi.spyOn(w.deps.dealBooks, 'applyMany');
    // Twenty's totals are fresh only at the time they were read (its limit is 0): asked again then, nothing is asked.
    expect(await read(w)).toEqual({ ok: true, value: { read: false } });
    expect(w.totals).toHaveBeenCalledTimes(1);
    expect(writes).not.toHaveBeenCalled();
    expect(w.deps.events.events.filter((e) => e.command === 'crm.totals')).toHaveLength(1);
    // Forced (Read now, the daily full pass): read all the same.
    expect(await read(w, { force: true })).toEqual({ ok: true, value: { read: true } });
    expect(w.totals).toHaveBeenCalledTimes(2);
    // A moment later, Twenty's are stale.
    w.deps.clock = () => after(1);
    expect(await read(w)).toEqual({ ok: true, value: { read: true } });
    expect(w.totals).toHaveBeenCalledTimes(3);

    // Kept totals that leave out one of today's periods aren't fresh, whenever they were read.
    const book = await bookOf(w);
    const year = book.crm.find((r) => r.kind === 'totals' && r.crmId === YEAR)!;
    expect((await w.deps.dealBooks.applyMany({ fileId: w.fileId }, [{ kind: 'crmDrop', id: year.id }], { now: after(1), actor: 'Test' })).ok).toBe(true);
    expect(await read(w)).toEqual({ ok: true, value: { read: true } });
    expect(w.totals).toHaveBeenCalledTimes(4);
  });

  it('keeps HubSpot’s totals 15 minutes', async () => {
    const w = await world({ kind: 'hubspot' });
    expect(await read(w)).toEqual({ ok: true, value: { read: true } });
    expect((await totalsRows(w)).map((r) => r.updatedBy)).toEqual(Array(5).fill('From HubSpot'));
    w.deps.clock = () => after(15 * 60_000);
    expect(await read(w)).toEqual({ ok: true, value: { read: false } });
    w.deps.clock = () => after(15 * 60_000 + 1);
    expect(await read(w)).toEqual({ ok: true, value: { read: true } });
    expect(w.totals).toHaveBeenCalledTimes(2);
  });

  it('two reads at once reach the CRM once', async () => {
    const w = await world();
    // A clock that moves a second each time it is read: by Twenty's limit of 0 alone, every read would be stale.
    let ticks = 0;
    w.deps.clock = () => after(1000 * ticks++);
    // A CRM that takes a while to answer, so the two reads overlap.
    w.totals.mockImplementation(async (query, deadline) => {
      await sleep(20);
      return w.answer(query, deadline);
    });
    const exclusive = vi.spyOn(w.deps.dealBooks, 'exclusive');

    // Two owner tabs open the Overview: the second waits, then finds totals read after it began, and skips.
    const both = await Promise.all([read(w), read(w)]);
    expect(both.map((out) => value(out).read).sort()).toEqual([false, true]);
    expect(w.totals).toHaveBeenCalledTimes(1);
    expect(exclusive).toHaveBeenCalledWith({ fileId: w.fileId }, 'crm-totals', expect.any(Function));
    // The job's full pass and Read now at once: forced, still once.
    const forced = await Promise.all([read(w, { force: true }), read(w, { force: true })]);
    expect(forced.map((out) => value(out).read).sort()).toEqual([false, true]);
    expect(w.totals).toHaveBeenCalledTimes(2);
    expect(w.deps.events.events.filter((e) => e.command === 'crm.totals')).toHaveLength(2);
    expect(await totalsRows(w)).toHaveLength(5);
  });

  it('the job’s full pass and an Overview open at once reach the CRM once, though the job dates its read when its run began', async () => {
    const w = await world();
    value(await read(w));
    w.totals.mockClear();
    w.totals.mockImplementation(async (query, deadline) => {
      await sleep(20);
      return w.answer(query, deadline);
    });
    // The job's commands' clock stays at the run's start; the owner opens the Overview 30 seconds into the run.
    const job = { ...w.deps, clock: () => after(60_000) };
    const overview = { ...w.deps, clock: () => after(90_000) };
    const both = await Promise.all([crmTotals(job, owner, { companyId, force: true }), (async () => {
      await sleep(5);
      return crmTotals(overview, owner, { companyId });
    })()]);
    expect(both.map((out) => value(out).read)).toEqual([true, false]);
    expect(w.totals).toHaveBeenCalledTimes(1);
    expect(keptTotalsOf(await bookOf(w)).readAt).toBe(after(60_000));
  });

  it('a read that waits past the lock’s wait for another read answers that it read nothing, not a failure (Ruling S)', async () => {
    const w = await world({ lockWaitMs: 20 });
    value(await read(w));
    const before = await totalsRows(w);
    w.totals.mockClear();
    w.deps.events.events.length = 0;
    // Another read holds the lock longer than the wait: this one gives up quietly; the screen shows the kept totals.
    let answer: unknown;
    await w.deps.dealBooks.exclusive!({ fileId: w.fileId }, 'crm-totals', async () => {
      w.deps.clock = () => after(60_000);
      answer = await read(w, { force: true });
    });
    expect(answer).toEqual({ ok: true, value: { read: false } });
    expect(w.totals).not.toHaveBeenCalled();
    expect(await totalsRows(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('a failed read keeps the kept rows', async () => {
    const w = await world();
    value(await read(w));
    const before = await totalsRows(w);
    w.deps.clock = () => after(60_000);
    // A CRM that stops answering halfway (too many requests, a timeout): nothing is written, the kept rows stay.
    w.crm.failNext('unavailable');
    expect(await read(w, { force: true })).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    expect(await totalsRows(w)).toEqual(before);
    // A read whose budget is spent asks nothing, and writes nothing.
    expect(await crmTotals(w.deps, owner, { companyId, force: true }, { until: 1_000, now: () => 1_000 }))
      .toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    expect(w.totals).toHaveBeenCalledTimes(2);
    expect(await totalsRows(w)).toEqual(before);
    expect(w.deps.events.events.filter((e) => e.command === 'crm.totals')).toHaveLength(1);
    expect(w.connection().status).toBe('active');
  });

  it('a refused key marks needs_key', async () => {
    const w = await world();
    value(await read(w));
    const before = await totalsRows(w);
    w.crm.failNext('auth');
    expect(await read(w, { force: true })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(w.connection().status).toBe('needs_key');
    expect(await totalsRows(w)).toEqual(before);
    expect(w.deps.events.events.filter((e) => e.command === 'crm.totals')).toHaveLength(1);
    // Then nothing is asked until a new key.
    const requests = w.crm.requests;
    expect(await read(w, { force: true })).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(w.crm.requests).toBe(requests);
  });

  it('a read that waited while the CRM was disconnected asks nothing and writes nothing', async () => {
    const w = await world();
    let waiting!: Promise<unknown>;
    // Disconnect holds the lock while it drops the totals; a read that began before it waits, then finds no connection.
    await w.deps.dealBooks.exclusive!({ fileId: w.fileId }, 'crm-totals', async () => {
      waiting = read(w, { force: true });
      await sleep(5);
      await w.deps.crmConnections.disconnect(w.connection().id);
    });
    expect(await waiting).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(w.totals).not.toHaveBeenCalled();
    expect(await totalsRows(w)).toEqual([]);
  });

  it('a read that waited while the key was refused says so, asks nothing and writes nothing (Ruling V)', async () => {
    const w = await world();
    let waiting!: Promise<unknown>;
    // Another read holds the lock and meets a refused key: the one that waited answers the refused key, as a read
    // started after it would.
    await w.deps.dealBooks.exclusive!({ fileId: w.fileId }, 'crm-totals', async () => {
      waiting = read(w, { force: true });
      await sleep(5);
      await w.deps.crmConnections.markNeedsKey(w.connection().id);
    });
    expect(await waiting).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(w.totals).not.toHaveBeenCalled();
    expect(await totalsRows(w)).toEqual([]);
  });

  it('is a person’s, never an agent’s; refused before a match and without a connection; takes only its fields', async () => {
    const w = await world();
    for (const level of ['read', 'change', 'propose'] as const) expect(await read(w, {}, agent(level))).toEqual(FORBIDDEN);
    expect(await read(w, { full: true })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await read(w, { force: 'yes' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await crmTotals(w.deps, owner, { companyId: 'co_bbbbbbbbbb' })).toEqual(FORBIDDEN);
    // Not matched (yet, or again): the stages say nothing to count.
    w.connection().matchedAt = null;
    expect(await read(w)).toMatchObject({ ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING });
    await w.deps.crmConnections.disconnect(w.connection().id);
    expect(await read(w)).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(w.totals).not.toHaveBeenCalled();
    expect(w.deps.events.events).toEqual([]);
  });
});
