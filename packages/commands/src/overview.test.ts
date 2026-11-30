import { describe, expect, it, vi } from 'vitest';
import { OVERVIEW_PERIODS, type CrmDeal, type HypothesisAnswer, type MapChange, type ScoreKey } from '@partner-desk/core';
import { createFakeCrm } from '@partner-desk/core/crm-fake';
import { can } from './access';
import type { Actor } from './actor';
import { createCase, shareCase } from './cases';
import { crmConnect, crmMatch, crmSetUp } from './crm';
import { crmTotals } from './crm-totals';
import { addDeal } from './deals';
import { changeMap, startMap } from './maps';
import { archiveMarket, changeMarket, createMarket } from './markets';
import { readOverview } from './overview';
import { readQuietPartners } from './quiet';
import { changePartner, readPartners } from './partners';
import { createProgram, readCompanyFacts, saveCompanyFacts } from './programs';
import { closeReview, openReview } from './reviews';
import { makeTestDeps, TEST_NOW } from './testing';

const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const companyId = 'co_aaaaaaaaaa';
/** Signed on this day, the first horizon's review is coming up on TEST_NOW (2026-10-28), so a review can be held. */
const SIGNED = '2026-08-15';
/** In the quarter of TEST_NOW (2026-10-01 to 2026-10-28). */
const HELD = '2026-10-20';
const FAILED = { ok: false as const, error: 'unavailable' as const, message: 'SECRET Google isn’t answering' };

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

async function setup() {
  const deps = makeTestDeps({ companies: { u1: companyId, u2: 'co_bbbbbbbbbb' } });
  await readPartners(deps, owner, { companyId });
  await readCompanyFacts(deps, owner, { companyId });
  return deps;
}
type TestDeps = Awaited<ReturnType<typeof setup>>;

const partnerChange = async (deps: TestDeps, change: Record<string, unknown>) => value(await changePartner(deps, owner, { companyId, change }));
const mapChange = async (deps: TestDeps, mapId: string, change: MapChange) => value(await changeMap(deps, owner, { mapId, change }));

async function addPartner(deps: TestDeps, company: string, partnerType = 'reseller') {
  const accountId = (await partnerChange(deps, { kind: 'add', entity: 'account', values: { company } })).entityId!;
  const partnerId = (await partnerChange(deps, { kind: 'add', entity: 'partner', values: { accountId, partnerType, whyItFits: 'SECRET why' } })).entityId!;
  return { accountId, partnerId };
}

/** A partner with a MAP, signed on SIGNED unless `signed` is false. */
async function withMap(deps: TestDeps, company: string, opts: { partnerType?: string; signed?: boolean } = {}) {
  const p = await addPartner(deps, company, opts.partnerType);
  const { mapId } = value(await startMap(deps, owner, { companyId, partnerId: p.partnerId }));
  if (opts.signed !== false) await partnerChange(deps, { kind: 'markSigned', partnerId: p.partnerId, signedDate: SIGNED });
  return { ...p, mapId };
}

const mapFile = async (deps: TestDeps, mapId: string) => (await deps.directory.map(mapId))!.fileId;

/** Opens the MAP's current review, fills it and holds it on `heldOn`, through the review commands. */
async function holdReview(
  deps: TestDeps, mapId: string, heldOn: string,
  opts: { caseId?: string; numbers?: Array<{ key: ScoreKey; target: number; actual: number }>; answer?: HypothesisAnswer } = {},
) {
  const reviewId = value(await openReview(deps, owner, { mapId })).review!.id;
  if (opts.caseId) await mapChange(deps, mapId, { kind: 'update', entity: 'review', id: reviewId, patch: { caseId: opts.caseId } });
  for (const n of opts.numbers ?? []) await mapChange(deps, mapId, { kind: 'add', entity: 'reviewNumber', values: { reviewId, ...n } });
  if (opts.answer) {
    const read = await deps.maps.read({ fileId: await mapFile(deps, mapId) });
    if (!read.ok) throw new Error('setup');
    const item = read.snapshot.value.reviewItems.find((i) => i.reviewId === reviewId && i.kind === 'hypothesis')!;
    await mapChange(deps, mapId, { kind: 'update', entity: 'reviewItem', id: item.id, patch: { answer: opts.answer } });
  }
  value(await closeReview(deps, owner, { mapId, reviewId, heldOn }));
  return reviewId;
}

async function withMarket(deps: TestDeps, name = 'Austria') {
  return value(await createMarket(deps, owner, {
    companyId, info: { marketName: name, partnerType: 'reseller', ourProduct: 'Tool', ourTargetCustomers: 'Banks' },
  })).marketId;
}

async function withProgram(deps: TestDeps, partnerIds: string[]) {
  const { programId } = value(await createProgram(deps, owner, { companyId, partnerType: 'reseller', from: 'fresh' }));
  for (const id of partnerIds) await partnerChange(deps, { kind: 'update', entity: 'partner', id, patch: { programId } });
  return programId;
}

const caseFile = async (deps: TestDeps, caseId: string) => (await deps.directory.businessCase(caseId))!.fileId;
const marketFile = async (deps: TestDeps, marketId: string) => (await deps.directory.market(marketId))!.fileId;
const programFile = async (deps: TestDeps, programId: string) => (await deps.directory.program(programId))!.fileId;

/** Every string anywhere in a value. */
function stringsIn(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(stringsIn);
  if (typeof v === 'object' && v !== null) return Object.values(v).flatMap(stringsIn);
  return [];
}

describe('readOverview', () => {
  it('answers an empty Overview and makes no file', async () => {
    const deps = makeTestDeps({ companies: { u1: companyId } });
    const creates = [
      vi.spyOn(deps.partnerBooks, 'create'), vi.spyOn(deps.dealBooks, 'create'), vi.spyOn(deps.companyFacts, 'create'),
      vi.spyOn(deps.markets, 'create'), vi.spyOn(deps.programs, 'create'), vi.spyOn(deps.maps, 'create'), vi.spyOn(deps.cases, 'create'),
    ];

    const read = value(await readOverview(deps, owner, { companyId }));

    const { overview } = read;
    for (const ids of Object.values(overview.stages.steps)) expect(ids).toEqual([]);
    for (const ids of Object.values(overview.stages.signedStages)) expect(ids).toEqual([]);
    expect(overview.stages).toMatchObject({ signed: [], closed: [], exited: [] });
    expect(overview).toMatchObject({
      markets: [], programs: [], deals: null, checks: [],
      results: { reviews: [], lines: [], reached: { reached: [], of: [] }, byProgram: [] },
      unread: { maps: 0, markets: 0, programs: 0, cases: 0, deals: false },
    });
    expect(read).toMatchObject({ partners: {}, deals: {}, dealsCurrency: null });
    for (const create of creates) expect(create).not.toHaveBeenCalled();
    expect(await deps.directory.partnerBook(companyId)).toBeNull();
    expect(await deps.directory.dealBook(companyId)).toBeNull();
    expect(await deps.directory.companyFacts(companyId)).toBeNull();
    expect(deps.events.events).toEqual([]);
  });

  it('reads each file once and records no event', async () => {
    const deps = await setup();
    const marketId = await withMarket(deps);
    // Archived: not read, not on the Overview.
    const archived = await withMarket(deps, 'Brazil');
    value(await archiveMarket(deps, owner, { marketId: archived, archived: true }));
    const a = await withMap(deps, 'Contoso');
    const b = await withMap(deps, 'Northwind');
    const programId = await withProgram(deps, [a.partnerId, b.partnerId]);
    const { caseId } = value(await createCase(deps, owner, { companyId, partnerId: a.partnerId }));
    const reviewId = await holdReview(deps, a.mapId, HELD, {
      caseId, numbers: [{ key: 'dealsWon', target: 3, actual: 4 }, { key: 'weBill', target: 1000, actual: 800 }],
    });
    value(await addDeal(deps, owner, { companyId, values: { partnerId: a.partnerId, customer: 'Fourth Coffee', value: 500 } }));
    const caseRead = await deps.cases.read({ fileId: await caseFile(deps, caseId) });
    if (!caseRead.ok) throw new Error('setup');
    deps.events.events.length = 0;
    const reads = {
      partners: vi.spyOn(deps.partnerBooks, 'read'), deals: vi.spyOn(deps.dealBooks, 'read'), markets: vi.spyOn(deps.markets, 'read'),
      programs: vi.spyOn(deps.programs, 'read'), maps: vi.spyOn(deps.maps, 'read'), cases: vi.spyOn(deps.cases, 'read'),
      facts: vi.spyOn(deps.companyFacts, 'read'),
    };
    const writes = [
      vi.spyOn(deps.partnerBooks, 'apply'), vi.spyOn(deps.partnerBooks, 'applyMany'), vi.spyOn(deps.maps, 'apply'),
      vi.spyOn(deps.maps, 'applyMany'), vi.spyOn(deps.dealBooks, 'apply'), vi.spyOn(deps.directory, 'setMapLastChange'),
    ];

    const read = value(await readOverview(deps, owner, { companyId }));

    expect(reads.partners).toHaveBeenCalledTimes(1);
    expect(reads.deals).toHaveBeenCalledTimes(1);
    expect(reads.markets.mock.calls).toEqual([[{ fileId: await marketFile(deps, marketId) }]]);
    expect(reads.programs).toHaveBeenCalledTimes(1);
    expect(reads.maps.mock.calls.map(([ref]) => ref.fileId).sort()).toEqual([await mapFile(deps, a.mapId), await mapFile(deps, b.mapId)].sort());
    expect(reads.cases.mock.calls).toEqual([[{ fileId: await caseFile(deps, caseId) }]]);
    expect(reads.facts).toHaveBeenCalledTimes(1);
    for (const w of writes) expect(w).not.toHaveBeenCalled();
    expect(deps.events.events).toEqual([]);

    const { overview } = read;
    expect(overview.markets).toEqual([expect.objectContaining({ marketId })]);
    expect(overview.programs).toEqual([expect.objectContaining({
      programId, levels: { reg: 'Registered', pref: 'Preferred', prefOn: expect.any(Boolean) }, reg: [a.partnerId, b.partnerId],
    })]);
    expect(overview.results.reviews).toEqual([{ mapId: a.mapId, reviewId, partnerId: a.partnerId, heldOn: HELD }]);
    expect(overview.results.lines).toEqual([
      expect.objectContaining({ key: 'dealsWon', currency: null, target: 3, actual: 4 }),
      expect.objectContaining({ key: 'weBill', currency: caseRead.snapshot.value.offer.currency, target: 1000, actual: 800 }),
    ]);
    expect(overview.deals).toMatchObject({ openValue: 500 });
    expect(overview.unread).toEqual({ maps: 0, markets: 0, programs: 0, cases: 0, deals: false });
    expect(read.dealsCurrency).toBe('EUR');
  });

  it('leaves an unreadable MAP, market, program and case out and counts them', async () => {
    const deps = await setup();
    const marketId = await withMarket(deps);
    const good = await withMap(deps, 'Contoso');
    const broken = await withMap(deps, 'Northwind');
    const programId = await withProgram(deps, [good.partnerId, broken.partnerId]);
    const { caseId } = value(await createCase(deps, owner, { companyId, partnerId: good.partnerId }));
    await holdReview(deps, good.mapId, HELD, { caseId, numbers: [{ key: 'dealsWon', target: 2, actual: 1 }, { key: 'weBill', target: 1000, actual: 800 }] });
    value(await addDeal(deps, owner, { companyId, values: { partnerId: good.partnerId, customer: 'Fourth Coffee' } }));
    const files = {
      map: await mapFile(deps, broken.mapId), market: await marketFile(deps, marketId), program: await programFile(deps, programId),
      case: await caseFile(deps, caseId), deals: (await deps.directory.dealBook(companyId))!.fileId,
    };
    const failOn = (store: { read: (ref: { fileId: string }) => Promise<unknown> }, fileId: string) => {
      const read = store.read.bind(store);
      vi.spyOn(store, 'read').mockImplementation(async (ref) => (ref.fileId === fileId ? FAILED : read(ref)));
    };
    failOn(deps.maps, files.map);
    failOn(deps.markets, files.market);
    failOn(deps.programs, files.program);
    failOn(deps.cases, files.case);
    failOn(deps.dealBooks, files.deals);
    const log = vi.fn();
    deps.log = log;

    const read = value(await readOverview(deps, owner, { companyId }));

    const { overview } = read;
    expect(overview.unread).toEqual({ maps: 1, markets: 1, programs: 1, cases: 1, deals: true });
    expect(overview.markets).toEqual([expect.objectContaining({ marketId })]);
    expect(overview.programs).toEqual([expect.objectContaining({ programId, name: '', levels: null })]);
    // The review stays with its deals won; the money of a case that couldn't be read is left out.
    expect(overview.results.reviews.map((r) => r.mapId)).toEqual([good.mapId]);
    expect(overview.results.lines.map((l) => l.key)).toEqual(['dealsWon']);
    expect(overview.deals).toBeNull();
    expect(read.dealsCurrency).toBeNull();
    const failures = log.mock.calls.filter(([event]) => event === 'overview_read_failed');
    expect(failures).toHaveLength(5);
    expect(failures).toEqual(expect.arrayContaining(Object.values(files).map((fileId) => ['overview_read_failed', { fileId, error: 'unavailable' }])));
    expect(JSON.stringify(log.mock.calls)).not.toContain('SECRET');
  });

  it('counts only the reviews read for check 4: three below target, one MAP not read, no check', async () => {
    const deps = await setup();
    const maps = [await withMap(deps, 'Contoso'), await withMap(deps, 'Northwind'), await withMap(deps, 'Litware')];
    await withProgram(deps, maps.map((m) => m.partnerId));
    for (const m of maps) await holdReview(deps, m.mapId, HELD, { numbers: [{ key: 'dealsWon', target: 5, actual: 1 }] });
    // All three read: the check fires.
    const all = value(await readOverview(deps, owner, { companyId })).overview;
    expect(all.checks.map((c) => c.kind)).toEqual(['belowTarget']);
    const broken = await mapFile(deps, maps[2]!.mapId);
    const read = deps.maps.read.bind(deps.maps);
    vi.spyOn(deps.maps, 'read').mockImplementation(async (ref) => (ref.fileId === broken ? FAILED : read(ref)));

    const { overview } = value(await readOverview(deps, owner, { companyId }));

    expect(overview.checks.filter((c) => c.kind === 'belowTarget')).toEqual([]);
    expect(overview.unread.maps).toBe(1);
    expect(overview.results.reviews).toHaveLength(2);
  });

  it('answers the store\'s refusal when the Partners file cannot be read, and reads nothing more', async () => {
    const deps = await setup();
    await withMap(deps, 'Contoso');
    vi.spyOn(deps.partnerBooks, 'read').mockResolvedValue(FAILED);
    const others = [vi.spyOn(deps.dealBooks, 'read'), vi.spyOn(deps.markets, 'read'), vi.spyOn(deps.programs, 'read'), vi.spyOn(deps.maps, 'read')];
    deps.events.events.length = 0;

    expect(await readOverview(deps, owner, { companyId })).toMatchObject({ ok: false, error: 'unavailable' });
    for (const read of others) expect(read).not.toHaveBeenCalled();
    expect(deps.events.events).toEqual([]);
  });

  it('takes a close\'s date in the owner\'s time zone', async () => {
    const deps = await setup();
    const { partnerId } = await addPartner(deps, 'Contoso');
    deps.clock = () => '2026-09-30T23:30:00.000Z';
    await partnerChange(deps, { kind: 'close', partnerId, as: 'no', reason: 'SECRET a rival' });
    deps.clock = () => '2026-11-28T10:00:00.000Z';

    await deps.companies.setTimeZone('u1', 'Pacific/Auckland');
    // 2026-10-01 at 12:30 in Auckland: a close of this quarter.
    const auckland = value(await readOverview(deps, owner, { companyId })).overview;
    expect(auckland.range).toEqual({ period: 'quarter', from: '2026-10-01', to: '2026-11-28' });
    expect(auckland.stages.closed).toEqual([partnerId]);

    // Still 30 September in Los Angeles: last quarter's.
    await deps.companies.setTimeZone('u1', 'America/Los_Angeles');
    expect(value(await readOverview(deps, owner, { companyId })).overview.stages.closed).toEqual([]);
    expect(value(await readOverview(deps, owner, { companyId, period: 'last-quarter' })).overview.stages.closed).toEqual([partnerId]);
  });

  it('leaves out a MAP whose partner type is gone, and the MAPs of partners never signed', async () => {
    const deps = await setup();
    const kept = await withMap(deps, 'Contoso');
    const gone = await withMap(deps, 'Northwind');
    const unsigned = await withMap(deps, 'Litware', { signed: false });
    await holdReview(deps, kept.mapId, HELD);
    await holdReview(deps, gone.mapId, HELD);
    // Gone from Partners while the directory still lists its MAP (a hand edit of the file).
    const book = (await deps.directory.partnerBook(companyId))!;
    const removed = await deps.partnerBooks.apply({ fileId: book.fileId }, { kind: 'delete', entity: 'partner', id: gone.partnerId }, { now: TEST_NOW, actor: 'Ruth' });
    expect(removed.ok).toBe(true);
    expect(await deps.directory.map(gone.mapId)).not.toBeNull();
    expect(await deps.directory.map(unsigned.mapId)).not.toBeNull();
    const mapRead = vi.spyOn(deps.maps, 'read');

    const { overview } = value(await readOverview(deps, owner, { companyId }));

    expect(mapRead.mock.calls.map(([ref]) => ref.fileId)).toEqual([await mapFile(deps, kept.mapId)]);
    expect(overview.results.reviews.map((r) => r.mapId)).toEqual([kept.mapId]);
    expect(overview.unread.maps).toBe(0);
  });

  it('reads a case once for several reviews', async () => {
    const deps = await setup();
    const marketId = await withMarket(deps);
    const hypothesisId = value(await changeMarket(deps, owner, { marketId, change: { kind: 'add', entity: 'hypothesis', values: { name: 'SECRET banks' } } })).entityId!;
    const m = await withMap(deps, 'Contoso');
    await partnerChange(deps, { kind: 'add', entity: 'marketLink', values: { partnerId: m.partnerId, marketId, hypothesisId } });
    await withProgram(deps, [m.partnerId]);
    const { caseId } = value(await createCase(deps, owner, { companyId, partnerId: m.partnerId }));
    const first = await holdReview(deps, m.mapId, '2026-10-05', { caseId, answer: 'doesnt_hold', numbers: [{ key: 'weBill', target: 100, actual: 50 }] });
    const second = await holdReview(deps, m.mapId, HELD, { caseId, answer: 'doesnt_hold', numbers: [{ key: 'weBill', target: 200, actual: 150 }] });
    const caseRead = vi.spyOn(deps.cases, 'read');

    const { overview } = value(await readOverview(deps, owner, { companyId }));

    expect(caseRead).toHaveBeenCalledTimes(1);
    expect(overview.results.reviews.map((r) => r.reviewId).sort()).toEqual([first, second].sort());
    expect(overview.results.lines).toEqual([expect.objectContaining({ key: 'weBill', currency: 'EUR', target: 300, actual: 200 })]);
    // Each review's hypothesis answer is read by the hypothesis's id: two say it doesn't hold.
    expect(overview.checks).toEqual([expect.objectContaining({ kind: 'hypothesisDoesntHold', marketId, hypothesisId })]);
  });

  it('takes a review\'s money in the currency of the case its page uses: its pick, else the newest shared, else the newest', async () => {
    const deps = await setup();
    const m = await withMap(deps, 'Contoso');
    await withProgram(deps, [m.partnerId]);
    const currency = async (to: 'USD' | 'EUR') => {
      const facts = value(await readCompanyFacts(deps, owner, { companyId })).value;
      value(await saveCompanyFacts(deps, owner, { companyId, facts: { ...facts, currency: to }, base: facts, expectedUpdatedAt: facts.updatedAt || null }));
    };
    await currency('USD');
    const shared = value(await createCase(deps, owner, { companyId, partnerId: m.partnerId })).caseId;
    value(await shareCase(deps, owner, { caseId: shared }));
    await currency('EUR');
    // Newer, but not shared: the review page checks against the shared one.
    const newest = value(await createCase(deps, owner, { companyId, partnerId: m.partnerId })).caseId;
    // No pick on the review page (`caseId` null).
    await holdReview(deps, m.mapId, HELD, { numbers: [{ key: 'weBill', target: 1000, actual: 800 }] });
    const caseRead = vi.spyOn(deps.cases, 'read');

    const { overview } = value(await readOverview(deps, owner, { companyId }));

    expect(overview.results.lines).toEqual([expect.objectContaining({ key: 'weBill', currency: 'USD', target: 1000, actual: 800 })]);
    expect(caseRead.mock.calls).toEqual([[{ fileId: await caseFile(deps, shared) }]]);
    expect(caseRead.mock.calls).not.toContainEqual([{ fileId: await caseFile(deps, newest) }]);
  });

  it('uses the period asked, and the quarter when none', async () => {
    const deps = await setup();
    await addPartner(deps, 'Contoso');
    const asked = value(await readOverview(deps, owner, { companyId, period: 'last-quarter' }));
    expect(asked.overview.range).toEqual({ period: 'last-quarter', from: '2026-07-01', to: '2026-09-30' });
    const year = value(await readOverview(deps, owner, { companyId, period: 'last-12-months' }));
    expect(year.overview.range).toEqual({ period: 'last-12-months', from: '2025-10-29', to: '2026-10-28' });
    const none = value(await readOverview(deps, owner, { companyId }));
    expect(none.overview.range).toEqual({ period: 'quarter', from: '2026-10-01', to: '2026-10-28' });
    expect(await readOverview(deps, owner, { companyId, period: 'week' })).toMatchObject({ ok: false, error: 'invalid' });
    // No Deals file: none, and reading makes none.
    expect(none.overview.deals).toBeNull();
    expect(await deps.directory.dealBook(companyId)).toBeNull();
  });

  it('names every partner and deal the Overview holds', async () => {
    const deps = await setup();
    const marketId = await withMarket(deps);
    const signed = await withMap(deps, 'Contoso');
    const other = await withMap(deps, 'Northwind', { partnerType: 'referral' });
    const open = await addPartner(deps, 'Litware');
    await partnerChange(deps, { kind: 'setStep', partnerId: open.partnerId, to: 'discovery_call' });
    const closed = await addPartner(deps, 'Fabrikam');
    await partnerChange(deps, { kind: 'close', partnerId: closed.partnerId, as: 'no', reason: 'SECRET not now' });
    // Closed before the period: in none of the Overview's lists, named only as its deal's partner.
    const closedEarlier = await addPartner(deps, 'Proseware');
    deps.clock = () => '2026-06-01T10:00:00.000Z';
    await partnerChange(deps, { kind: 'close', partnerId: closedEarlier.partnerId, as: 'no', reason: 'SECRET not now' });
    deps.clock = () => TEST_NOW;
    // Five reached Qualification in the market and none signed: check 1 names them.
    const reached: string[] = [];
    for (const company of ['Tailspin', 'Fourth Coffee', 'Brightwave', 'Delta', 'Wingtip']) {
      const p = await addPartner(deps, company);
      await partnerChange(deps, { kind: 'setStep', partnerId: p.partnerId, to: 'discovery_call' });
      await partnerChange(deps, { kind: 'setStep', partnerId: p.partnerId, to: 'qualification' });
      await partnerChange(deps, { kind: 'add', entity: 'marketLink', values: { partnerId: p.partnerId, marketId } });
      reached.push(p.partnerId);
    }
    await withProgram(deps, [signed.partnerId]);
    await holdReview(deps, signed.mapId, HELD, { numbers: [{ key: 'dealsWon', target: 2, actual: 3 }] });
    const deal = async (partnerId: string, values: Record<string, unknown>) =>
      value(await addDeal(deps, owner, { companyId, values: { partnerId, ...values } })).entityId;
    const dealIds = [
      await deal(signed.partnerId, { customer: 'Kestrel Bakery', name: 'SECRET rollout', value: 900 }),
      await deal(other.partnerId, { customer: 'Adventure Works', status: 'won', closedOn: '2026-10-10', value: 300 }),
      await deal(signed.partnerId, { customer: 'Old Mill', status: 'lost', closedOn: '2026-10-12' }),
      await deal(closedEarlier.partnerId, { customer: 'Adventure Works', name: 'Second site' }),
    ];
    // Won before the period: not in the Overview, so not named.
    const earlier = await deal(other.partnerId, { customer: 'Kestrel Bakery', status: 'won', closedOn: '2026-05-01', value: 50 });
    const book = value(await readPartners(deps, owner, { companyId })).value;

    const read = value(await readOverview(deps, owner, { companyId }));

    const held = new Set(stringsIn(read.overview));
    const inLists = book.partners.map((p) => p.id).filter((id) => held.has(id));
    expect(inLists).toEqual(expect.arrayContaining([signed.partnerId, other.partnerId, open.partnerId, closed.partnerId, ...reached]));
    expect(inLists).not.toContain(closedEarlier.partnerId);
    const partnerIds = [...inLists, closedEarlier.partnerId];
    expect(Object.keys(read.partners).sort()).toEqual([...partnerIds].sort());
    for (const id of partnerIds) {
      const partner = book.partners.find((p) => p.id === id)!;
      const company = book.accounts.find((a) => a.id === partner.accountId)!.company;
      expect(read.partners[id]).toEqual({ accountId: partner.accountId, company, partnerType: partner.partnerType });
    }
    expect(Object.keys(read.deals).sort()).toEqual([...dealIds].sort());
    expect([...held].filter((s) => s === earlier)).toEqual([]);
    expect(read.deals[dealIds[0]!]).toEqual({ customer: 'Kestrel Bakery', name: 'SECRET rollout', partnerId: signed.partnerId, value: 900 });
    expect(read.deals[dealIds[2]!]).toEqual({ customer: 'Old Mill', name: '', partnerId: signed.partnerId, value: null });
    for (const d of Object.values(read.deals)) expect(read.partners[d.partnerId]).toBeDefined();
  });

  describe('the partners with no activity for 90 days', () => {
    /** Signed 120 days before TEST_NOW straight through the store: no event, so the signing date alone counts. */
    async function signedLongAgo(deps: TestDeps, partnerId: string) {
      const book = (await deps.directory.partnerBook(companyId))!;
      const done = await deps.partnerBooks.apply({ fileId: book.fileId }, { kind: 'markSigned', partnerId, signedDate: '2026-06-30' }, { now: '2026-06-30T08:00:00.000Z', actor: 'Hand' });
      if (!done.ok) throw new Error('setup');
    }

    it('holds the id and the name of a partner type signed 120 days ago with no MAP', async () => {
      const deps = await setup();
      const quiet = await addPartner(deps, 'Contoso');
      await signedLongAgo(deps, quiet.partnerId);
      const recent = await addPartner(deps, 'Northwind');
      await partnerChange(deps, { kind: 'markSigned', partnerId: recent.partnerId, signedDate: '2026-10-20' });

      const read = value(await readOverview(deps, owner, { companyId }));

      expect(read.overview.checks).toEqual([{ kind: 'noActivity', partners: [quiet.partnerId] }]);
      expect(read.partners[quiet.partnerId]).toMatchObject({ company: 'Contoso' });
    });

    it('holds as of today, whatever the period', async () => {
      const deps = await setup();
      const quiet = await addPartner(deps, 'Contoso');
      await signedLongAgo(deps, quiet.partnerId);
      for (const period of OVERVIEW_PERIODS) {
        expect(value(await readOverview(deps, owner, { companyId, period })).overview.checks).toEqual([{ kind: 'noActivity', partners: [quiet.partnerId] }]);
      }
    });

    it('leaves out a partner whose MAP cannot be read, or is gone from the directory', async () => {
      const deps = await setup();
      const unread = await withMap(deps, 'Contoso', { signed: false });
      const gone = await withMap(deps, 'Northwind', { signed: false });
      await signedLongAgo(deps, unread.partnerId);
      await signedLongAgo(deps, gone.partnerId);
      const file = await mapFile(deps, unread.mapId);
      const read = deps.maps.read.bind(deps.maps);
      vi.spyOn(deps.maps, 'read').mockImplementation(async (ref) => (ref.fileId === file ? FAILED : read(ref)));
      const directoryMap = deps.directory.map.bind(deps.directory);
      vi.spyOn(deps.directory, 'map').mockImplementation(async (id) => (id === gone.mapId ? null : directoryMap(id)));

      expect(value(await readOverview(deps, owner, { companyId })).overview.checks).toEqual([]);
    });

    it('leaves out a partner signed 120 days ago whose MAP reads and was started today', async () => {
      const deps = await setup();
      const moving = await withMap(deps, 'Contoso', { signed: false });
      await signedLongAgo(deps, moving.partnerId);

      expect(value(await readOverview(deps, owner, { companyId })).overview.checks).toEqual([]);
    });

    it('counts the same partners as the list its link opens, on a mix of no MAP, a MAP that reads, a failed MAP and a MAP gone', async () => {
      const deps = await setup();
      const none = await addPartner(deps, 'Alpha');
      const reads = await withMap(deps, 'Beta', { signed: false });
      const failed = await withMap(deps, 'Gamma', { signed: false });
      const gone = await withMap(deps, 'Delta', { signed: false });
      for (const p of [none, reads, failed, gone]) await signedLongAgo(deps, p.partnerId);
      const file = await mapFile(deps, failed.mapId);
      const read = deps.maps.read.bind(deps.maps);
      vi.spyOn(deps.maps, 'read').mockImplementation(async (ref) => (ref.fileId === file ? FAILED : read(ref)));
      const directoryMap = deps.directory.map.bind(deps.directory);
      vi.spyOn(deps.directory, 'map').mockImplementation(async (id) => (id === gone.mapId ? null : directoryMap(id)));

      const overview = value(await readOverview(deps, owner, { companyId })).overview;
      const list = value(await readQuietPartners(deps, owner, { companyId })).map((l) => l.partnerId);

      expect(list).toEqual([none.partnerId]);
      expect(overview.checks).toEqual([{ kind: 'noActivity', partners: list }]);
    });

    it('leaves everyone out when the Deals file cannot be read', async () => {
      const deps = await setup();
      const quiet = await addPartner(deps, 'Contoso');
      await signedLongAgo(deps, quiet.partnerId);
      value(await addDeal(deps, owner, { companyId, values: { partnerId: quiet.partnerId, customer: 'Fourth Coffee' } }));
      const fileId = (await deps.directory.dealBook(companyId))!.fileId;
      const read = deps.dealBooks.read.bind(deps.dealBooks);
      vi.spyOn(deps.dealBooks, 'read').mockImplementation(async (ref) => (ref.fileId === fileId ? FAILED : read(ref)));

      expect(value(await readOverview(deps, owner, { companyId })).overview.checks).toEqual([]);
    });
  });

  it('lets a viewer and an agent at every level read it, and nobody at a partner', async () => {
    const ws = { ownerUserId: 'ws_aaaaaaaaaa' };
    const member = (role: 'viewer' | 'partnerManager' | 'admin'): Actor => ({ kind: 'owner', userId: ws.ownerUserId, displayName: 'Anna', member: { personId: 'u_anna', role } });
    for (const role of ['viewer', 'partnerManager', 'admin'] as const) expect(can(member(role), 'overview.read', ws)).toBe(true);
    const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
      kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
    });
    for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), 'overview.read', { ownerUserId: 'u1' })).toBe(true);
    const viewersAgent: Actor = { ...agent('propose'), userId: ws.ownerUserId, member: { personId: 'u_anna', role: 'viewer' } } as Actor;
    expect(can(viewersAgent, 'overview.read', ws)).toBe(true);
    const atPartner: Actor = {
      kind: 'partnerPerson', userId: 'u1', linkId: 'pl_aaaaaaaaaaaaaaaa', companyId, accountId: 'a_lit001', personId: 'e_lena01',
      access: ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'], name: 'Lena Ortiz',
    };
    expect(can(atPartner, 'overview.read', { ownerUserId: 'u1', accountId: 'a_lit001' })).toBe(false);
    const link: Actor = { kind: 'link', userId: 'u1', linkId: 'ml_1', mapId: 'map_1', personId: 'p_1', side: 'partner', name: 'Lena' };
    expect(can(link, 'overview.read', { ownerUserId: 'u1', mapId: 'map_1' })).toBe(false);

    const deps = await setup();
    await addPartner(deps, 'Contoso');
    expect((await readOverview(deps, agent('read'), { companyId })).ok).toBe(true);
    expect(await readOverview(deps, atPartner, { companyId })).toMatchObject({ ok: false, error: 'forbidden' });
  });

  describe('with a CRM connected', () => {
    const crmDeal = (id: string, over: Partial<CrmDeal>): CrmDeal => ({
      id, name: `SECRET ${id}`, company: { id: `crm-${id}`, name: `Customer ${id}`, website: '' }, partnerCompanyIds: [], stage: 'NEW', stageChangedAt: null,
      amount: null, closeDate: null, ownerName: '', updatedAt: '2026-10-20T09:00:00.000Z', deletedAt: null, ...over,
    });
    const STAGES = [['NEW', 'registered'], ['SCREENING', 'first_call'], ['MEETING', 'demo'], ['PROPOSAL', 'negotiation'], ['CUSTOMER', 'won']]
      .map(([crmValue, desk]) => ({ crmValue, crmLabel: crmValue, desk }));

    /**
     * Twenty connected and matched (Northwind is crm-nw there): two partner deals, won this quarter and open, and a deal
     * without a partner won this quarter (or the deals given). The match's first read brings the partner deals to the
     * Deals file. Without `facts`, no Company facts file is made.
     */
    async function withCrm({ facts = true, deals }: { facts?: boolean; deals?: CrmDeal[] } = {}) {
      const deps = facts ? await setup() : makeTestDeps({ companies: { u1: companyId, u2: 'co_bbbbbbbbbb' } });
      if (!facts) await readPartners(deps, owner, { companyId });
      const crm = createFakeCrm({
        companies: [{ id: 'crm-nw', name: 'Northwind', website: '' }],
        deals: deals ?? [
          crmDeal('opp-won', { partnerCompanyIds: ['crm-nw'], stage: 'CUSTOMER', closeDate: '2026-10-10', amount: { value: 600, currency: 'EUR' } }),
          crmDeal('opp-open', { partnerCompanyIds: ['crm-nw'], stage: 'MEETING', amount: { value: 300, currency: 'EUR' } }),
          crmDeal('opp-direct', { stage: 'CUSTOMER', closeDate: '2026-10-05', amount: { value: 1400, currency: 'EUR' } }),
        ],
      });
      deps.crmFor = () => crm;
      const { accountId } = await addPartner(deps, 'Northwind');
      value(await crmConnect(deps, owner, { companyId, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'twenty-key-1234' }));
      value(await crmSetUp(deps, owner, { companyId, lostStage: false }));
      value(await crmMatch(deps, owner, { companyId, stages: STAGES, partners: [{ crmCompanyId: 'crm-nw', crmName: 'Northwind', accountId }] }));
      return { deps, crm, connection: () => deps.crmConnections.rows[0]! };
    }

    it('gives the CRM block with the partner lines’ names', async () => {
      const { deps } = await withCrm();
      // Before a totals read: the block is there, with nothing kept and a read due.
      const first = value(await readOverview(deps, owner, { companyId }));
      expect(first.overview.crm).toMatchObject({ name: 'Twenty', readAt: null, stale: true, undated: null });
      value(await crmTotals(deps, owner, { companyId }));
      deps.events.events.length = 0;

      const read = value(await readOverview(deps, owner, { companyId }));
      const crm = read.overview.crm!;
      // Read at this very time: fresh.
      expect(crm).toMatchObject({
        name: 'Twenty', readAt: TEST_NOW, stale: false, refused: false, otherCurrency: 0, undated: 0,
        won: { total: { deals: 2, value: 2000, otherCurrency: 0 } }, open: { total: { deals: 1, value: 300, otherCurrency: 0 } },
      });
      const book = await deps.dealBooks.read({ fileId: (await deps.directory.dealBook(companyId))!.fileId });
      if (!book.ok) throw new Error('setup');
      const byCrm = new Map(book.snapshot.value.deals.map((d) => [d.crmId, d.id]));
      const lineIds = (total: typeof crm.won) => [...total.partner.deals, ...total.us.deals, ...total.notSet.deals];
      expect(lineIds(crm.won)).toEqual([byCrm.get('opp-won')]);
      expect(lineIds(crm.open)).toEqual([byCrm.get('opp-open')]);
      // Every deal of a partner line is named, with its partner.
      for (const id of [...lineIds(crm.won), ...lineIds(crm.open)]) {
        expect(read.deals[id!]).toEqual(expect.objectContaining({ customer: expect.stringMatching(/^Customer opp-/) }));
        expect(read.partners[read.deals[id!]!.partnerId]).toMatchObject({ company: 'Northwind' });
      }
      // A read: no event, nothing written.
      expect(deps.events.events).toEqual([]);
      // Twenty's are fresh for a minute (Ruling X); past it, stale: the owner's open reads them again (Ruling 3).
      deps.clock = () => new Date(Date.parse(TEST_NOW) + 60_000).toISOString();
      expect(value(await readOverview(deps, owner, { companyId })).overview.crm).toMatchObject({ stale: false, readAt: TEST_NOW });
      deps.clock = () => new Date(Date.parse(TEST_NOW) + 60_001).toISOString();
      expect(value(await readOverview(deps, owner, { companyId })).overview.crm).toMatchObject({ stale: true, readAt: TEST_NOW });
    });

    it('gives the currency the totals count in, without Company facts too, and without a Desk deal', async () => {
      // No Company facts file: the totals count in the starting currency, as the CRM's reads take it.
      const bare = await withCrm({ facts: false });
      value(await crmTotals(bare.deps, owner, { companyId }));
      expect(await bare.deps.directory.companyFacts(companyId)).toBeNull();
      expect(value(await readOverview(bare.deps, owner, { companyId })).dealsCurrency).toBe('EUR');

      // Company facts in dollars, and no Desk deal (none in Twenty names a partner): the totals' values in dollars.
      const { deps } = await withCrm({ deals: [crmDeal('opp-direct', { stage: 'CUSTOMER', closeDate: '2026-10-05', amount: { value: 1400, currency: 'USD' } })] });
      const facts = value(await readCompanyFacts(deps, owner, { companyId })).value;
      value(await saveCompanyFacts(deps, owner, { companyId, facts: { ...facts, currency: 'USD' }, base: facts, expectedUpdatedAt: facts.updatedAt || null }));
      value(await crmTotals(deps, owner, { companyId }));
      const read = value(await readOverview(deps, owner, { companyId }));
      expect(read.overview.deals).toMatchObject({ open: [], won: [], lost: [] });
      expect(read.overview.crm).toMatchObject({ won: { total: { deals: 1, value: 1400, otherCurrency: 0 } } });
      expect(read.dealsCurrency).toBe('USD');
    });

    it('canRefresh only for the connection’s owner', async () => {
      const { deps, connection } = await withCrm();
      const refresh = async (actor: Actor) => {
        const read = value(await readOverview(deps, actor, { companyId }));
        return [read.overview.crm === null ? null : read.overview.crm.name, read.canRefresh];
      };
      expect(await refresh(owner)).toEqual(['Twenty', true]);
      // An agent reads the block, and never asks the CRM: the key is the person's.
      for (const level of ['read', 'change', 'propose'] as const) {
        const agent: Actor = { kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' } };
        expect(await refresh(agent)).toEqual(['Twenty', false]);
      }
      // On a company server, as Read now: a viewer sees the kept totals, a partner manager and an admin may read them.
      const member = (role: 'viewer' | 'partnerManager' | 'admin'): Actor => ({ kind: 'owner', userId: 'u1', displayName: 'Anna', member: { personId: 'u_anna', role } });
      expect(await refresh(member('viewer'))).toEqual(['Twenty', false]);
      expect(await refresh(member('partnerManager'))).toEqual(['Twenty', true]);
      expect(await refresh(member('admin'))).toEqual(['Twenty', true]);
      // A refused key (Ruling R): the block stays, with the kept totals, and says so; nothing to refresh.
      value(await crmTotals(deps, owner, { companyId }));
      connection().status = 'needs_key';
      expect(await refresh(owner)).toEqual(['Twenty', false]);
      expect(value(await readOverview(deps, owner, { companyId })).overview.crm).toMatchObject({
        refused: true, readAt: TEST_NOW, won: { total: { deals: 2, value: 2000, otherCurrency: 0 } },
      });
      // No block, and nothing to refresh, before a match, when off, and without a CRM.
      connection().status = 'active';
      expect(value(await readOverview(deps, owner, { companyId })).overview.crm).toMatchObject({ refused: false });
      connection().matchedAt = null;
      expect(await refresh(owner)).toEqual([null, false]);
      connection().matchedAt = TEST_NOW;
      connection().status = 'off';
      expect(await refresh(owner)).toEqual([null, false]);
      deps.crmConnections.rows.length = 0;
      expect(await refresh(owner)).toEqual([null, false]);
      expect(value(await readOverview(makeTestDeps({ companies: { u1: companyId } }), owner, { companyId })).canRefresh).toBe(false);
    });
  });
});
