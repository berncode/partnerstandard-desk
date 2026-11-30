import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { COPY } from '@partner-desk/copy';
import { CRM_TOTALS_FRESH_MS, type CrmAdapter, type CrmCursor, type CrmDeal, type CrmResult, type CrmTotalsQuery } from '@partner-desk/core';
import { runCrmContract } from '@partner-desk/core/crm-contract';
import { afterEach, describe, expect, it } from 'vitest';
import { createTwentyAdapter, CRM_CALL_TIMEOUT_MS, type TwentyOptions } from './adapter';
import { startFakeTwenty, type FakeTwenty, type FakeTwentyOptions } from './fake-server';

const fakes: FakeTwenty[] = [];
const graphServers: Server[] = [];
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
  await Promise.all(graphServers.splice(0).map((server) => new Promise((resolve) => {
    server.closeAllConnections();
    server.close(resolve);
  })));
});

async function twenty(options: FakeTwentyOptions = {}): Promise<FakeTwenty> {
  const fake = await startFakeTwenty(options);
  fakes.push(fake);
  return fake;
}
const adapterOn = (fake: FakeTwenty, over: Partial<TwentyOptions> = {}): CrmAdapter =>
  createTwentyAdapter({ baseUrl: fake.url, key: fake.key, allowPrivate: true, ...over });

runCrmContract('twenty', async () => {
  const fake = await twenty();
  return { crm: adapterOn(fake), seed: fake.seed };
}, { writes: true, totals: true });

// Twenty's own pages smaller than Desk's: every list is read over several of them.
runCrmContract('twenty, two records a page', async () => {
  const fake = await twenty({ maxPageSize: 2 });
  return { crm: adapterOn(fake), seed: fake.seed };
}, { writes: true, totals: true });

const NORTHWIND = { id: 'company-northwind', name: 'Northwind Traders', website: 'northwind.example' };
const aDeal = (id: string, updatedAt: string, over: Partial<CrmDeal> = {}): CrmDeal => ({
  id, name: `Deal ${id}`, company: NORTHWIND, partnerCompanyIds: ['company-fabrikam'], stage: 'NEW', stageChangedAt: null,
  amount: { value: 1000, currency: 'EUR' }, closeDate: null, ownerName: 'Ruth Meyer', updatedAt, deletedAt: null, ...over,
});

/** A totals read of Twenty's won stage and two open ones, as the contract suite asks: two quarters and the year. */
const QUERY: CrmTotalsQuery = {
  wonStages: ['CUSTOMER'], openStages: ['NEW', 'SCREENING'], today: '2026-11-30', currency: 'EUR',
  ranges: [
    { key: 'last-quarter', from: '2026-07-01', to: '2026-09-30' },
    { key: 'this-quarter', from: '2026-10-01', to: '2026-12-31' },
    { key: 'this-year', from: '2026-01-01', to: '2026-12-31' },
  ],
};
const NONE = { deals: 0, value: 0, otherCurrency: 0 };
/** The GraphQL queries the adapter sent, in order. */
const graphql = (fake: FakeTwenty) => fake.requests.filter((r) => r.path === '/graphql').map((r) => (r.body as { query: string }).query);
/** A live check's recorded call: the request sent, Twenty's answer. */
const recorded = (name: string) =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as { request?: { query: string }; status: number; body: unknown };

/** A Twenty whose /graphql answers `answers` in turn, the last one again after them; and the queries Desk sent it. */
async function graphReplay(answers: Array<{ status: number; body: unknown }>): Promise<{ crm: CrmAdapter; sent: string[] }> {
  const sent: string[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => { raw += chunk; });
    req.on('end', () => {
      const json = (code: number, answer: unknown) => void res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
      if (req.url === '/client-config') return json(200, { appVersion: 'v2.50.1' });
      if (req.method !== 'POST' || req.url !== '/graphql') return json(404, {});
      sent.push((JSON.parse(raw) as { query: string }).query);
      const { status, body } = answers[Math.min(sent.length, answers.length) - 1]!;
      return json(status, body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  graphServers.push(server);
  return { crm: createTwentyAdapter({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: 'replay-key', allowPrivate: true }), sent };
}

async function readAll(crm: CrmAdapter, cursor: CrmCursor | null, limit: number): Promise<CrmDeal[]> {
  const deals: CrmDeal[] = [];
  let next = cursor;
  for (let page = 0; page < 20; page += 1) {
    const out = await crm.changedSince(next, limit);
    if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
    deals.push(...out.value.deals);
    next = out.value.next;
    if (next === null) return deals;
  }
  throw new Error('changedSince never said that nothing is left');
}

const calls = (fake: FakeTwenty, path: string, method = 'GET') => fake.requests.filter((r) => r.path === path && r.method === method);

const FABRIKAM = { id: 'company-fabrikam', name: 'Fabrikam', website: 'fabrikam.example' };
const must = <T>(out: CrmResult<T>): T => {
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out.value;
};

describe('the Twenty adapter', () => {
  it('refuses a Twenty older than 2.50 with its version, and takes 2.50.0 and later, with a v or without', async () => {
    const old = await twenty({ version: 'v2.49.9' });
    const crm = adapterOn(old);
    const refused = { ok: false, error: 'old_version', message: 'This Twenty is version 2.49.9. PartnerStandard Desk needs 2.50 or newer.' };
    expect(await crm.check()).toEqual(refused);
    expect(refused.message).toBe(COPY.CRM_OLD_VERSION('Twenty', '2.49.9'));
    expect(await crm.inspect()).toEqual(refused);
    expect(await crm.changedSince(null, 10)).toEqual(refused);
    expect(await crm.partnerDealIds()).toEqual(refused);
    expect(await crm.totals(QUERY)).toEqual(refused);
    expect(old.requests.filter((r) => r.path !== '/client-config')).toEqual([]);

    for (const [version, shown] of [['v2.50.0', '2.50.0'], ['2.51.3', '2.51.3'], ['v3.0.0', '3.0.0']] as const) {
      const fake = await twenty({ version });
      expect(await adapterOn(fake).check()).toEqual({ ok: true, value: { version: shown } });
    }
  });

  it('a key Twenty refuses is auth, with the words for it, and never the key in an answer', async () => {
    const fake = await twenty();
    const wrong = 'pd-wrong-key-7f3a9c';
    const crm = adapterOn(fake, { key: wrong });
    const refused = { ok: false, error: 'auth', message: COPY.CRM_KEY_REFUSED('Twenty') };
    const answers = [
      await crm.check(), await crm.inspect(), await crm.setUp({ partnerLink: true, lostStage: true }), await crm.changedSince(null, 10),
      await crm.partnerDealIds(), await crm.findCompanies({ website: 'northwind.example', name: 'Northwind' }),
      await crm.dealsAt(NORTHWIND.id), await crm.createCompany({ name: 'Litware', website: 'litware.example' }),
      await crm.createDeal({ name: 'Rollout', companyId: NORTHWIND.id, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: null }),
      await crm.setPartner('deal-a', null), await crm.trashDeal('deal-a'), await crm.totals(QUERY),
    ];
    expect(answers).toEqual(answers.map(() => refused));
    expect(JSON.stringify(answers)).not.toContain(wrong);
    expect(calls(fake, '/graphql', 'POST')).toHaveLength(1);
  });

  it('reads client-config once, without the key, and sends the key only with the /rest calls', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const crm = adapterOn(fake);
    expect((await crm.check()).ok).toBe(true);
    expect((await crm.inspect()).ok).toBe(true);
    expect((await crm.changedSince(null, 10)).ok).toBe(true);
    expect(calls(fake, '/client-config')).toEqual([expect.objectContaining({ hadKey: false })]);
    const rest = fake.requests.filter((r) => r.path.startsWith('/rest/'));
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.every((r) => r.hadKey)).toBe(true);
  });

  it('a 403 on setup is forbidden, and from then on the key may not change the data model', async () => {
    const fake = await twenty({ mayChangeModel: false });
    const crm = adapterOn(fake);
    expect(await crm.inspect()).toMatchObject({ ok: true, value: { partnerLink: 'missing', mayChangeModel: null } });
    expect(await crm.setUp({ partnerLink: true, lostStage: false })).toEqual({ ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(await crm.inspect()).toMatchObject({ ok: true, value: { partnerLink: 'missing', lostStage: false, mayChangeModel: false } });
    // The Lost stage alone is refused the same way.
    const other = adapterOn(fake);
    expect(await other.setUp({ partnerLink: false, lostStage: true })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await other.inspect()).toMatchObject({ ok: true, value: { lostStage: false, mayChangeModel: false } });
  });

  it('a field named partner of another type is wrong_type, and setup leaves it as it is', async () => {
    const fake = await twenty();
    fake.addField({ name: 'partner', type: 'TEXT', label: 'Partner' });
    const crm = adapterOn(fake);
    expect(await crm.inspect()).toMatchObject({ ok: true, value: { partnerLink: 'wrong_type' } });
    expect(await crm.setUp({ partnerLink: true, lostStage: false })).toMatchObject({ ok: true, value: { partnerLink: 'wrong_type', mayChangeModel: null } });
    expect(calls(fake, '/rest/metadata/fields', 'POST')).toEqual([]);

    // A link to people, or a link turned off, is no link to a company either.
    for (const field of [
      { name: 'partner', type: 'RELATION', settings: { relationType: 'MANY_TO_ONE' }, relationTargetObjectMetadataId: 'person-object-id' },
      { name: 'partner', type: 'RELATION', settings: { relationType: 'ONE_TO_MANY' } },
      { name: 'partner', type: 'RELATION', isActive: false },
    ]) {
      const other = await twenty();
      other.addField(field);
      expect(await adapterOn(other).inspect()).toMatchObject({ ok: true, value: { partnerLink: 'wrong_type' } });
    }
  });

  it('a field made meanwhile elsewhere: a taken name counts as present only once its type is read again', async () => {
    const fake = await twenty();
    fake.onRequest = (request) => {
      if (request.method === 'POST' && request.path === '/rest/metadata/fields') fake.addPartnerRelation();
    };
    expect(await adapterOn(fake).setUp({ partnerLink: true, lostStage: false })).toMatchObject({ ok: true, value: { partnerLink: 'present' } });
    expect(calls(fake, '/rest/metadata/objects')).toHaveLength(2);

    const text = await twenty();
    text.onRequest = (request) => {
      if (request.method === 'POST' && request.path === '/rest/metadata/fields') text.addField({ name: 'partner', type: 'TEXT' });
    };
    expect(await adapterOn(text).setUp({ partnerLink: true, lostStage: false })).toMatchObject({ ok: true, value: { partnerLink: 'wrong_type' } });
  });

  it('adds the partner field with its approved words, and Lost with every stage option sent back with its id and color', async () => {
    const fake = await twenty();
    const crm = adapterOn(fake);
    expect(await crm.setUp({ partnerLink: true, lostStage: true })).toMatchObject({ ok: true, value: { partnerLink: 'present', lostStage: true, mayChangeModel: true } });
    const [field] = calls(fake, '/rest/metadata/fields', 'POST');
    expect(field!.body).toEqual({
      objectMetadataId: '4a52d8b4-92cb-4d0b-bd55-eccb3388233e', type: 'RELATION', name: 'partner', label: 'Partner', icon: 'IconAffiliate',
      description: 'Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.', isNullable: true,
      relationCreationPayload: {
        type: 'MANY_TO_ONE', targetObjectMetadataId: expect.any(String), targetFieldLabel: 'Partner opportunities', targetFieldIcon: 'IconAffiliate',
      },
    });
    const [stage] = fake.requests.filter((r) => r.method === 'PATCH');
    expect(stage!.path).toBe('/rest/metadata/fields/132bc1d5-063e-4fcd-a610-94c6df74b6f3');
    expect(stage!.body).toEqual({
      options: [
        { id: '20202020-8e01-4afd-9c39-d2063097587a', color: 'red', label: 'New', value: 'NEW', position: 0 },
        { id: '20202020-e685-4671-ac32-26d304dacb6e', color: 'purple', label: 'Screening', value: 'SCREENING', position: 1 },
        { id: '20202020-dde9-4acc-b5ca-f6531a8ecb4a', color: 'sky', label: 'Meeting', value: 'MEETING', position: 2 },
        { id: '20202020-696e-4f6b-91bc-f413e9b2f654', color: 'turquoise', label: 'Proposal', value: 'PROPOSAL', position: 3 },
        { id: '20202020-0bb5-4a6f-a8b2-774bbad21104', color: 'yellow', label: 'Customer', value: 'CUSTOMER', position: 4 },
        { label: 'Lost', value: 'LOST', position: 5, color: 'gray' },
      ],
    });
  });

  it('reads a deal as Desk needs it: the amount from micros, the owner’s name, the bare website, the close day, no company', async () => {
    const fake = await twenty();
    const deals = [
      aDeal('deal-a', '2026-11-01T09:00:00.000Z', { amount: { value: 12000.5, currency: 'USD' }, closeDate: '2026-12-31', ownerName: 'Mary Ann Smith' }),
      aDeal('deal-b', '2026-11-01T10:00:00.000Z', { company: null, amount: null, ownerName: '', stage: 'PROPOSAL' }),
    ];
    for (const deal of deals) await fake.seed.putDeal(deal);
    expect(await readAll(adapterOn(fake), null, 10)).toEqual(deals);
    // As Twenty keeps them: micros, and a website without its scheme or www.
    const [listed] = calls(fake, '/rest/opportunities').filter((r) => r.query.depth === '1');
    expect(listed!.query).toMatchObject({ order_by: 'updatedAt[AscNullsFirst]' });
    await fake.seed.company({ id: 'company-contoso', name: 'Contoso', website: 'https://www.contoso.example/' });
    expect(await adapterOn(fake).findCompanies({ website: 'contoso.example', name: '' })).toEqual({
      ok: true, value: [{ id: 'company-contoso', name: 'Contoso', website: 'contoso.example' }],
    });
  });

  it('finds a company by its name, whatever legal form and punctuation it carries, and only that one', async () => {
    const fake = await twenty();
    await fake.seed.company({ id: 'company-gmbh', name: 'Northwind Traders GmbH', website: '' });
    await fake.seed.company({ id: 'company-other', name: 'Northwind Logistics', website: 'logistics.example' });
    expect(await adapterOn(fake).findCompanies({ website: '', name: 'Northwind Traders' })).toEqual({
      ok: true, value: [{ id: 'company-gmbh', name: 'Northwind Traders GmbH', website: '' }],
    });
    expect(await adapterOn(fake).findCompanies({ website: '', name: '' })).toEqual({ ok: true, value: [] });
  });

  it('dates the stage from its history: one call for each deal on the page that names a partner, none for others', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-p', '2026-11-01T09:00:00.000Z', { stage: 'MEETING', stageChangedAt: '2026-10-20T08:00:00.000Z' }));
    await fake.seed.putDeal(aDeal('deal-n', '2026-11-01T10:00:00.000Z', { partnerCompanyIds: [] }));
    await fake.seed.putDeal(aDeal('deal-t', '2026-11-01T11:00:00.000Z', { stageChangedAt: '2026-10-21T08:00:00.000Z' }));
    await fake.seed.remove('deal-t', 'trash');
    const crm = adapterOn(fake);
    const read = await readAll(crm, null, 10);
    expect(read.map((d) => [d.id, d.stageChangedAt])).toEqual([['deal-p', '2026-10-20T08:00:00.000Z'], ['deal-n', null], ['deal-t', null]]);
    const history = calls(fake, '/rest/timelineActivities');
    expect(history.map((r) => r.query)).toEqual([{ filter: 'targetOpportunityId[eq]:"deal-p"', order_by: 'happensAt[DescNullsLast]', limit: '50' }]);

    await fake.seed.update('deal-p', { stage: 'PROPOSAL' });
    const [moved] = await readAll(crm, { updatedAt: read.at(-1)!.updatedAt, id: read.at(-1)!.id }, 10);
    expect(moved).toMatchObject({ id: 'deal-p', stage: 'PROPOSAL' });
    expect(moved!.stageChangedAt).toBe(moved!.updatedAt);
  });

  it('a stage history Twenty can’t give now leaves the date unknown, asks no more for that page, and the read goes on', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z', { stageChangedAt: '2026-10-20T08:00:00.000Z' }));
    await fake.seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z', { stageChangedAt: '2026-10-21T08:00:00.000Z' }));
    fake.failNext('/rest/timelineActivities', 429);
    const out = await adapterOn(fake).changedSince(null, 10);
    expect(out).toMatchObject({ ok: true, value: { next: null } });
    if (!out.ok) return;
    expect(out.value.deals.map((d) => [d.id, d.stageChangedAt])).toEqual([['deal-a', null], ['deal-b', null]]);
    expect(calls(fake, '/rest/timelineActivities')).toHaveLength(1);
  });

  it('pages deals that share a millisecond in Twenty’s finer order without losing one', async () => {
    // Twenty orders by microseconds and shows milliseconds: deal-b comes first in its pages, deal-a first in Desk's order.
    const fake = await twenty({ maxPageSize: 1 });
    const at = '2026-11-02T09:00:00.000Z';
    await fake.seed.putDeal(aDeal('deal-a', at));
    await fake.seed.putDeal(aDeal('deal-b', at));
    fake.setSubMillisecond('deal-a', 500);
    fake.setSubMillisecond('deal-b', 14);
    expect((await readAll(adapterOn(fake), null, 1)).map((d) => d.id)).toEqual(['deal-a', 'deal-b']);
  });

  it('on Twenty’s cloud, the app on a workspace’s name and the API on api.twenty.com, the key goes to the API', async () => {
    // Plain http and names resolved to the local fakes: what counts is the host name.
    const app = await twenty();
    const api = await twenty();
    const typed = `http://acme.twenty.com:${new URL(app.url).port}`;
    app.config = { ...app.config, serverUrl: `http://api.twenty.com:${new URL(api.url).port}` };
    const crm = adapterOn(app, { baseUrl: typed, resolve: async () => ['127.0.0.1'] });
    expect(await crm.check()).toEqual({ ok: true, value: { version: '2.50.1' } });
    expect(app.requests.map((r) => r.path)).toEqual(['/client-config']);
    expect(api.requests.map((r) => r.path)).toEqual(['/rest/opportunities']);
    expect(crm.dealUrl('deal-a')).toBe(`${typed}/object/opportunity/deal-a`);
    // A name that only looks like Twenty's cloud is another site.
    for (const serverUrl of [`http://api.twenty.com.evil.test:${new URL(api.url).port}`, `http://eviltwenty.com:${new URL(api.url).port}`]) {
      app.config = { ...app.config, serverUrl };
      const before = api.requests.length;
      expect(await adapterOn(app, { baseUrl: typed, resolve: async () => ['127.0.0.1'] }).check()).toMatchObject({ ok: true });
      expect({ serverUrl, api: api.requests.length - before }).toEqual({ serverUrl, api: 0 });
    }
  });

  it('is caught up at a walk’s last page: the read’s start less a minute, with the lowest id, and a change after it comes next (Ruling 31)', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-old', '2026-11-01T09:00:00.000Z', { partnerCompanyIds: [] }));
    await fake.seed.putDeal(aDeal('deal-p', '2026-11-01T10:00:00.000Z'));
    const crm = adapterOn(fake);
    const before = Date.now();
    const walk = must(await crm.changedSince(null, 10, undefined, { partnersOnly: true }));
    const after = Date.now();
    expect(walk).toMatchObject({ deals: [expect.objectContaining({ id: 'deal-p' })], next: null, caughtUp: { id: '' } });
    const at = Date.parse(walk.caughtUp!.updatedAt);
    expect(at).toBeGreaterThanOrEqual(before - 60_000);
    expect(at).toBeLessThanOrEqual(after - 60_000);
    // Not on a page with more, nor without partnersOnly.
    expect(must(await crm.changedSince(null, 10)).caughtUp).toBeUndefined();
    await fake.seed.putDeal(aDeal('deal-q', '2026-11-01T11:00:00.000Z'));
    expect(must(await crm.changedSince(null, 1, undefined, { partnersOnly: true })).caughtUp).toBeUndefined();
    // A seller marks the old deal now: Twenty stamps the change with its own time, after the caught-up one.
    await fake.seed.update('deal-old', { partnerCompanyIds: [FABRIKAM.id] });
    expect((await readAll(crm, walk.caughtUp!, 10)).map((deal) => deal.id)).toEqual(['deal-old']);
  });

  it('a deal changed while the two lists are read is never lost: the trash is read first', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-x', '2026-11-01T09:00:00.000Z'));
    await fake.seed.putDeal(aDeal('deal-y', '2026-11-01T10:00:00.000Z'));
    const crm = adapterOn(fake);
    const first = await readAll(crm, null, 10);
    let lists = 0;
    fake.onRequest = (request) => {
      if (request.path !== '/rest/opportunities' || request.query.depth !== '1') return;
      lists += 1;
      // Between the two lists: deal-x changes, then deal-y goes to the trash.
      if (lists === 2) {
        void fake.seed.update('deal-x', { name: 'Changed meanwhile' });
        void fake.seed.remove('deal-y', 'trash');
      }
    };
    const read = await readAll(crm, { updatedAt: first.at(-1)!.updatedAt, id: first.at(-1)!.id }, 10);
    fake.onRequest = null;
    expect(read.find((d) => d.id === 'deal-x')).toMatchObject({ name: 'Changed meanwhile', deletedAt: null });
    // The cursor from the last deal read, as the read takes it: the deal moved to the trash comes next.
    const later = await readAll(crm, { updatedAt: read.at(-1)!.updatedAt, id: read.at(-1)!.id }, 10);
    expect(later).toEqual([expect.objectContaining({ id: 'deal-y', deletedAt: expect.any(String) })]);
  });

  it('a deal in both lists, taken out of the trash while they are read, comes once, as it is now', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-x', '2026-11-01T09:00:00.000Z'));
    await fake.seed.remove('deal-x', 'trash');
    let lists = 0;
    fake.onRequest = (request) => {
      if (request.path !== '/rest/opportunities' || request.query.depth !== '1') return;
      lists += 1;
      if (lists === 2) void fake.seed.update('deal-x', { deletedAt: null, name: 'Back from the trash' });
    };
    const out = await adapterOn(fake).changedSince(null, 10);
    fake.onRequest = null;
    expect(out).toMatchObject({ ok: true, value: { next: null } });
    if (!out.ok) return;
    expect(out.value.deals).toEqual([expect.objectContaining({ id: 'deal-x', name: 'Back from the trash', deletedAt: null })]);
  });

  it('merges the deals moved to the trash into the changed ones, in order, cut at the limit', async () => {
    const fake = await twenty();
    for (const id of ['deal-a', 'deal-b', 'deal-c', 'deal-d']) await fake.seed.putDeal(aDeal(id, '2026-11-01T09:00:00.000Z'));
    const crm = adapterOn(fake);
    const first = await readAll(crm, null, 10);
    const cursor = { updatedAt: first.at(-1)!.updatedAt, id: first.at(-1)!.id };
    await fake.seed.remove('deal-c', 'trash');
    await fake.seed.update('deal-a', { name: 'Renamed' });
    await fake.seed.remove('deal-b', 'trash');
    await fake.seed.update('deal-d', { stage: 'MEETING' });
    const page = await crm.changedSince(cursor, 3);
    if (!page.ok) throw new Error(page.message);
    expect(page.value.deals.map((d) => [d.id, d.deletedAt !== null])).toEqual([['deal-c', true], ['deal-a', false], ['deal-b', true]]);
    expect(page.value.next).toEqual({ updatedAt: page.value.deals[2]!.updatedAt, id: 'deal-b' });
    expect(await crm.changedSince(page.value.next, 3)).toMatchObject({ ok: true, value: { deals: [expect.objectContaining({ id: 'deal-d' })], next: null } });
  });

  it('Twenty down, or an answer Desk can’t read, is unavailable; a missing page is not_found; a refused request is invalid', async () => {
    const fake = await twenty();
    const crm = adapterOn(fake);
    const down = { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') };
    fake.failNext('/rest/opportunities', 503);
    expect(await crm.changedSince(null, 10)).toEqual(down);
    fake.failNext('/rest/opportunities', 400);
    expect(await crm.partnerDealIds()).toEqual({ ...down, error: 'invalid' });
    const other = await twenty();
    other.failNext('/client-config', 404);
    expect(await adapterOn(other).check()).toEqual({ ...down, error: 'not_found' });
    const weird = await twenty();
    weird.config = { ...weird.config, appVersion: undefined as unknown as string };
    expect(await adapterOn(weird).check()).toEqual(down);
  });

  it('never gives part of the partner deals: a page that fails fails the list', async () => {
    const fake = await twenty({ maxPageSize: 1 });
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    await fake.seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
    fake.failNext('/rest/opportunities', 500, 1);
    expect(await adapterOn(fake).partnerDealIds()).toMatchObject({ ok: false, error: 'unavailable' });
    expect(await adapterOn(fake).partnerDealIds()).toEqual({ ok: true, value: ['deal-a', 'deal-b'] });
  });

  it('reads one deal with its company, partner and owner, dated from its history; an id Twenty can’t have is none, with no call', async () => {
    const fake = await twenty();
    const deal = aDeal('deal-p', '2026-11-01T09:00:00.000Z', { stage: 'MEETING', stageChangedAt: '2026-10-20T08:00:00.000Z' });
    await fake.seed.putDeal(deal);
    const crm = adapterOn(fake);
    expect(await crm.deal('deal-p')).toEqual({ ok: true, value: deal });
    expect(calls(fake, '/rest/opportunities/deal-p').map((r) => r.query)).toEqual([{ depth: '1' }]);
    expect(calls(fake, '/rest/timelineActivities').map((r) => r.query.filter)).toEqual(['targetOpportunityId[eq]:"deal-p"']);
    const before = fake.requests.length;
    for (const id of ['', 'deal/../x', 'deal p', 'deal?x=1']) expect(await crm.deal(id)).toEqual({ ok: true, value: null });
    expect(fake.requests.length).toBe(before);
  });

  it('reading one deal: a key refused is auth, Twenty down is unavailable, a history it can’t give leaves the date unknown', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-p', '2026-11-01T09:00:00.000Z', { stageChangedAt: '2026-10-20T08:00:00.000Z' }));
    const crm = adapterOn(fake);
    fake.failNext('/rest/opportunities/deal-p', 401);
    expect(await crm.deal('deal-p')).toEqual({ ok: false, error: 'auth', message: COPY.CRM_KEY_REFUSED('Twenty') });
    fake.failNext('/rest/opportunities/deal-p', 503);
    expect(await crm.deal('deal-p')).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    fake.failNext('/rest/timelineActivities', 429);
    expect(await crm.deal('deal-p')).toMatchObject({ ok: true, value: { id: 'deal-p', stageChangedAt: null } });
  });

  it('stops asking for stage histories at its deadline: the page as it is, the dates left unknown', async () => {
    const fake = await twenty();
    for (const [i, id] of ['deal-a', 'deal-b', 'deal-c', 'deal-d'].entries()) {
      await fake.seed.putDeal(aDeal(id, `2026-11-01T0${i + 1}:00:00.000Z`, { stageChangedAt: `2026-10-2${i}T08:00:00.000Z` }));
    }
    // Each history answer takes 9 seconds on the deadline's clock.
    let now = 0;
    fake.onRequest = (request) => { if (request.path === '/rest/timelineActivities') now += 9_000; };
    const out = await adapterOn(fake).changedSince(null, 10, { until: 20_000, now: () => now });
    expect(out).toMatchObject({ ok: true, value: { next: null } });
    if (!out.ok) return;
    expect(out.value.deals.map((d) => [d.id, d.stageChangedAt])).toEqual([
      ['deal-a', '2026-10-20T08:00:00.000Z'], ['deal-b', '2026-10-21T08:00:00.000Z'], ['deal-c', '2026-10-22T08:00:00.000Z'], ['deal-d', null],
    ]);
    expect(calls(fake, '/rest/timelineActivities')).toHaveLength(3);
  });

  it('a list read past its deadline gives the deals it is sure of so far, and where to go on', async () => {
    const fake = await twenty({ maxPageSize: 2 });
    for (const [i, id] of ['deal-a', 'deal-b', 'deal-c'].entries()) await fake.seed.putDeal(aDeal(id, `2026-11-01T0${i + 1}:00:00.000Z`, { partnerCompanyIds: [] }));
    let now = 0;
    fake.onRequest = (request) => { if (request.path === '/rest/opportunities') now += 10_000; };
    const out = await adapterOn(fake).changedSince(null, 10, { until: 15_000, now: () => now });
    expect(out).toEqual({ ok: true, value: { deals: [expect.objectContaining({ id: 'deal-a' })], next: { updatedAt: '2026-11-01T01:00:00.000Z', id: 'deal-a' } } });
    const rest = await adapterOn(fake).changedSince({ updatedAt: '2026-11-01T01:00:00.000Z', id: 'deal-a' }, 10);
    expect(rest.ok && rest.value.deals.map((d) => d.id)).toEqual(['deal-b', 'deal-c']);
  });

  it('the full pass stops at its deadline and answers unavailable: never part of the partner deals', async () => {
    const fake = await twenty({ maxPageSize: 1 });
    for (const id of ['deal-a', 'deal-b', 'deal-c']) await fake.seed.putDeal(aDeal(id, '2026-11-01T09:00:00.000Z'));
    let now = 0;
    fake.onRequest = (request) => { if (request.path === '/rest/opportunities') now += 10_000; };
    const crm = adapterOn(fake);
    expect(await crm.partnerDealIds({ until: 15_000, now: () => now })).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    expect(calls(fake, '/rest/opportunities')).toHaveLength(2);
    fake.onRequest = null;
    expect(await crm.partnerDealIds()).toMatchObject({ ok: true, value: ['deal-a', 'deal-b', 'deal-c'] });
  });

  it('past its deadline asks Twenty nothing; one deal’s history past it is left unknown', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z', { stageChangedAt: '2026-10-20T08:00:00.000Z' }));
    const crm = adapterOn(fake);
    const past = { until: 1_000, now: () => 1_001 };
    const down = { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') };
    expect(await crm.changedSince(null, 10, past)).toEqual(down);
    expect(await crm.deal('deal-a', past)).toEqual(down);
    expect(await crm.partnerDealIds(past)).toEqual(down);
    expect(await crm.totals(QUERY, past)).toEqual(down);
    expect(fake.requests).toEqual([]);
    let now = 0;
    fake.onRequest = (request) => { if (request.path === '/rest/opportunities/deal-a') now += 10_000; };
    expect(await crm.deal('deal-a', { until: 5_000, now: () => now })).toMatchObject({ ok: true, value: { id: 'deal-a', stageChangedAt: null } });
    expect(calls(fake, '/rest/timelineActivities')).toEqual([]);
  });

  it('checking, inspecting, setting up and finding companies keep the deadline too: past it they ask nothing', async () => {
    const fake = await twenty();
    await fake.seed.company(NORTHWIND);
    const crm = adapterOn(fake);
    const past = { until: 1_000, now: () => 1_001 };
    const down = { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') };
    expect(await crm.check(past)).toEqual(down);
    expect(await crm.inspect(past)).toEqual(down);
    expect(await crm.setUp({ partnerLink: true, lostStage: true }, past)).toEqual(down);
    expect(await crm.findCompanies({ website: 'northwind.example', name: 'Northwind Traders' }, past)).toEqual(down);
    expect(fake.requests).toEqual([]);
    expect(await crm.findCompanies({ website: 'northwind.example', name: 'Northwind Traders' }, { until: 1_000, now: () => 0 })).toEqual({ ok: true, value: [NORTHWIND] });
  });

  it('a setup its deadline stops between the field and the stage Lost adds the rest when run again', async () => {
    const fake = await twenty();
    let now = 0;
    fake.onRequest = (request) => { if (request.method === 'POST') now += 10_000; };
    const crm = adapterOn(fake);
    expect(await crm.setUp({ partnerLink: true, lostStage: true }, { until: 5_000, now: () => now })).toMatchObject({ ok: false, error: 'unavailable' });
    expect(calls(fake, '/rest/metadata/fields', 'POST')).toHaveLength(1);
    expect(fake.requests.filter((r) => r.method === 'PATCH')).toEqual([]);
    fake.onRequest = null;
    expect(await crm.setUp({ partnerLink: true, lostStage: true })).toMatchObject({ ok: true, value: { partnerLink: 'present', lostStage: true } });
  });

  it(`a call never waits past its deadline, though a Twenty that never answers would hold it ${CRM_CALL_TIMEOUT_MS / 1000} seconds`, async () => {
    // client-config answers; every /rest call is held open.
    const server: Server = createServer((req, res) => {
      if (req.url === '/client-config') res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ appVersion: 'v2.50.1' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const crm = createTwentyAdapter({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: 'k', allowPrivate: true });
      const started = Date.now();
      expect(await crm.changedSince(null, 10, { until: started + 300 })).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('cuts every text it reads to 1,000 characters: a deal’s name, its company, its owner', async () => {
    const fake = await twenty();
    const long = (c: string) => c.repeat(5_000);
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z', {
      name: long('N'), company: { id: 'company-long', name: long('C'), website: 'long.example' }, ownerName: `${long('F')} ${long('L')}`,
    }));
    await fake.seed.company({ id: 'company-search', name: `Searchable ${long('S')}`, website: '' });
    const crm = adapterOn(fake);
    const out = await crm.changedSince(null, 10);
    if (!out.ok) throw new Error(out.message);
    const [deal] = out.value.deals;
    expect(deal!.name).toBe('N'.repeat(1_000));
    expect(deal!.company!.name).toBe('C'.repeat(1_000));
    expect(deal!.ownerName).toBe(`${'F'.repeat(1_000)} ${'L'.repeat(1_000)}`);
    expect((await crm.deal('deal-a')).ok && (await crm.deal('deal-a') as { value: CrmDeal }).value.name).toHaveLength(1_000);
    const found = await crm.searchCompanies('searchable');
    expect(found.ok && found.value[0]!.name).toHaveLength(1_000);
  });

  /** A Twenty of our own making: client-config, an empty trash list, and `live` for the list of changed deals. */
  async function hostile(live: (url: URL) => string): Promise<{ crm: CrmAdapter; pages: () => number; close: () => Promise<void> }> {
    let pages = 0;
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://hostile');
      if (url.pathname === '/client-config') return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ appVersion: 'v2.50.1' }));
      if (url.pathname === '/rest/opportunities' && (url.searchParams.get('filter') ?? '').includes('deletedAt')) {
        return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: { opportunities: [] }, pageInfo: { hasNextPage: false, endCursor: null } }));
      }
      if (url.pathname === '/rest/opportunities') {
        pages += 1;
        return void res.writeHead(200, { 'content-type': 'application/json' }).end(live(url));
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
      crm: createTwentyAdapter({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: 'k', allowPrivate: true }),
      pages: () => pages,
      close: async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      },
    };
  }
  const record = (id: string, updatedAt: string, size: number) => ({
    id, updatedAt, deletedAt: null, name: 'N'.repeat(size), stage: 'NEW', companyId: null, partnerId: null,
    company: { id: `c-${id}`, name: 'C'.repeat(size), domainName: { primaryLinkUrl: '' } }, owner: { name: { firstName: 'F'.repeat(size), lastName: 'L'.repeat(size) } },
  });

  it('the full pass keeps at most 8 MB of ids, each cut to 1,000 characters: past it, unavailable, never part of the list', async () => {
    const pageOfIds = (url: URL) => {
      const after = Number(url.searchParams.get('starting_after') ?? 0);
      const records = Array.from({ length: 200 }, (_, i) => ({ id: `${String(after + i).padStart(6, '0')}${'x'.repeat(1_500)}`, partnerId: 'p', deletedAt: null }));
      return JSON.stringify({ data: { opportunities: records }, pageInfo: { hasNextPage: after < 59 * 200, endCursor: String(after + 200) } });
    };
    const twentyOf = await hostile(pageOfIds);
    try {
      expect(await twentyOf.crm.partnerDealIds()).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
      // 200 ids of 1,000 characters a page: 8 MB on the 42nd page, never the 60th.
      expect(twentyOf.pages()).toBeLessThanOrEqual(43);
    } finally {
      await twentyOf.close();
    }
    const fewer = await hostile((url) => (Number(url.searchParams.get('starting_after') ?? 0) > 0
      ? JSON.stringify({ data: { opportunities: [] }, pageInfo: { hasNextPage: false, endCursor: null } })
      : pageOfIds(url).replace('"hasNextPage":true', '"hasNextPage":false')));
    try {
      const out = await fewer.crm.partnerDealIds();
      expect(out.ok && out.value.length).toBe(200);
      expect(out.ok && out.value.every((id) => id.length === 1_000)).toBe(true);
    } finally {
      await fewer.close();
    }
  });

  it('never reads an answer over 2 MB (this one about 2.6): the read is unavailable', async () => {
    const twentyOf = await hostile(() => JSON.stringify({
      data: { opportunities: [record('deal-a', '2026-11-01T09:00:00.000Z', 650_000)] }, pageInfo: { hasNextPage: false, endCursor: 'x' },
    }));
    try {
      expect(await twentyOf.crm.changedSince(null, 60)).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    } finally {
      await twentyOf.close();
    }
  });

  it('keeps at most 8 MB of deals in one read: a Twenty that sends page after page of one millisecond is stopped, as at a deadline', async () => {
    // Every deal in one millisecond, so none is ever sure, and always another page: only a limit stops the read.
    const twentyOf = await hostile((url) => {
      const after = Number(url.searchParams.get('starting_after') ?? 0);
      const records = Array.from({ length: 200 }, (_, i) => record(`deal-${after + i}`, '2026-11-01T09:00:00.000Z', 1_500));
      return JSON.stringify({ data: { opportunities: records }, pageInfo: { hasNextPage: after < 30 * 200, endCursor: String(after + 200) } });
    });
    try {
      expect(await twentyOf.crm.changedSince(null, 60)).toEqual({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
      // About 4 KB a deal once cut, 200 a page: 8 MB is reached on the tenth or eleventh page, never the thirtieth.
      expect(twentyOf.pages()).toBeGreaterThanOrEqual(9);
      expect(twentyOf.pages()).toBeLessThanOrEqual(12);
    } finally {
      await twentyOf.close();
    }
  });

  it('hosted, refuses a private address before any call', async () => {
    const fake = await twenty();
    expect(await adapterOn(fake, { allowPrivate: false }).check()).toEqual({ ok: false, error: 'address', message: COPY.CRM_ADDRESS });
    expect(fake.requests).toEqual([]);
  });

  it('sends the key only to the typed address’s own site: another API address client-config names gets nothing', async () => {
    const app = await twenty();
    const other = await twenty();
    const port = (fake: FakeTwenty) => new URL(fake.url).port;
    // Names, resolved to the local fakes: the typed address and the API address it names.
    const resolve = async () => ['127.0.0.1'];
    const typed = `http://app.crm.test:${port(app)}`;
    const restOn = (fake: FakeTwenty) => fake.requests.filter((r) => r.path.startsWith('/rest/') || r.path === '/graphql').length;
    for (const [serverUrl, used] of [
      [`http://evil.test:${port(other)}`, app], [`http://crm.test.evil.example:${port(other)}`, app], ['http://localhost:3000', app],
      // A form the typed address couldn't have: another scheme, or a user name in it.
      [`ftp://app.crm.test:${port(other)}/`, app], [`http://admin:pw@app.crm.test:${port(other)}`, app],
      // Another name on the same parent domain, and Twenty's cloud named from an address that isn't on it.
      [`http://api.crm.test:${port(other)}/`, app], [`http://api.twenty.com:${port(other)}`, app],
      // The same name, on another port.
      [`http://app.crm.test:${port(other)}/`, other],
    ] as const) {
      app.config = { ...app.config, serverUrl };
      const before = { app: restOn(app), other: restOn(other) };
      const crm = adapterOn(app, { baseUrl: typed, resolve });
      expect({ serverUrl, check: await crm.check() }).toEqual({ serverUrl, check: { ok: true, value: { version: '2.50.1' } } });
      // The totals' GraphQL call goes where the /rest calls go.
      expect({ serverUrl, totals: (await crm.totals(QUERY)).ok }).toEqual({ serverUrl, totals: true });
      expect({ serverUrl, app: restOn(app) - before.app, other: restOn(other) - before.other })
        .toEqual({ serverUrl, app: used === app ? 2 : 0, other: used === other ? 2 : 0 });
      expect(crm.dealUrl('deal-a')).toBe(`${typed}/object/opportunity/deal-a`);
    }
  });

  it('calls /rest where client-config says, and links each deal to the address the person typed', async () => {
    const app = await twenty();
    const api = await twenty();
    app.config = { ...app.config, serverUrl: `${api.url}/` };
    const crm = adapterOn(app, { baseUrl: `${app.url}/` });
    expect(await crm.check()).toMatchObject({ ok: true });
    expect(await crm.totals(QUERY)).toMatchObject({ ok: true });
    expect(app.requests.map((r) => r.path)).toEqual(['/client-config']);
    expect(api.requests.map((r) => [r.path, r.hadKey])).toEqual([['/rest/opportunities', true], ['/graphql', true]]);
    expect(crm.dealUrl('74f50301-acfe-4e5f-a842-cc352bb7bbb7')).toBe(`${app.url}/object/opportunity/74f50301-acfe-4e5f-a842-cc352bb7bbb7`);
    expect(crm.kind).toBe('twenty');
    // Twenty adds up itself: its totals are live within a minute (Rulings G, X).
    expect(crm.traits).toEqual({ partners: 'companies', trashInChanges: true, uniqueWebsites: true, totalsFreshMs: 60_000 });
    // The one limit the Overview reads too, with no key (Ruling P).
    expect(crm.traits.totalsFreshMs).toBe(CRM_TOTALS_FRESH_MS.twenty);
  });
});

describe('the Twenty adapter’s writes', () => {
  const unreachable = { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') };
  const notFound = { ...unreachable, error: 'not_found' };

  it('creates a company with its bare domain, and with none for no website; a website a company in the trash has is a conflict', async () => {
    const fake = await twenty();
    const crm = adapterOn(fake);
    const made = must(await crm.createCompany({ name: 'Litware', website: 'litware.example' }));
    expect(made).toEqual({ id: expect.any(String), name: 'Litware', website: 'litware.example' });
    expect(must(await crm.createCompany({ name: 'No site', website: '' }))).toEqual({ id: expect.any(String), name: 'No site', website: '' });
    expect(calls(fake, '/rest/companies', 'POST').map((r) => r.body)).toEqual([
      { name: 'Litware', domainName: { primaryLinkUrl: 'litware.example' } }, { name: 'No site' },
    ]);
    // In Twenty's trash, no search finds it, and its website stays taken (live check).
    fake.trashCompany(made.id);
    expect(await crm.findCompanies({ website: 'litware.example', name: '' })).toEqual({ ok: true, value: [] });
    expect(await crm.createCompany({ name: 'Litware again', website: 'litware.example' }))
      .toEqual({ ok: false, error: 'conflict', message: COPY.CRM_IN_TRASH('Twenty', 'litware.example') });
    // Another refusal is no conflict.
    fake.failNext('/rest/companies', 400);
    expect(await crm.createCompany({ name: 'Contoso', website: 'contoso.example' })).toEqual({ ...unreachable, error: 'invalid' });
  });

  it('creates a deal with its amount in whole micros, and gives it with its customer and partner read back', async () => {
    const fake = await twenty();
    await fake.seed.company(NORTHWIND);
    await fake.seed.company(FABRIKAM);
    fake.addPartnerRelation();
    const crm = adapterOn(fake);
    const made = must(await crm.createDeal({
      name: 'Warehouse rollout', companyId: NORTHWIND.id, partnerCompanyId: FABRIKAM.id, stage: 'MEETING', amount: { value: 1.2345678, currency: 'EUR' },
    }));
    expect(made).toEqual({
      id: expect.any(String), name: 'Warehouse rollout', company: NORTHWIND, partnerCompanyIds: [FABRIKAM.id], stage: 'MEETING', stageChangedAt: null,
      amount: { value: 1.234568, currency: 'EUR' }, closeDate: null, ownerName: '', updatedAt: expect.any(String), deletedAt: null,
    });
    must(await crm.createDeal({ name: 'Bare', companyId: null, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: null }));
    // Nothing else: no owner, no close date; no customer and no amount when there is none.
    expect(calls(fake, '/rest/opportunities', 'POST').map((r) => r.body)).toEqual([
      { name: 'Warehouse rollout', stage: 'MEETING', companyId: NORTHWIND.id, partnerId: FABRIKAM.id, amount: { amountMicros: 1234568, currencyCode: 'EUR' } },
      { name: 'Bare', stage: 'NEW', partnerId: FABRIKAM.id },
    ]);
    // One read back each, with depth=1, and no stage history: a new deal hasn't moved stage.
    expect(calls(fake, `/rest/opportunities/${made.id}`).map((r) => r.query)).toEqual([{ depth: '1' }]);
    expect(calls(fake, '/rest/timelineActivities')).toEqual([]);
  });

  it('a deal Twenty took is given though reading it back fails, so Desk can still move it to the trash', async () => {
    const fake = await twenty();
    await fake.seed.company(NORTHWIND);
    await fake.seed.company(FABRIKAM);
    fake.addPartnerRelation();
    const crm = adapterOn(fake);
    fake.failNext('/rest/opportunities/', 503);
    const made = must(await crm.createDeal({ name: 'Rollout', companyId: NORTHWIND.id, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: null }));
    expect(made).toMatchObject({ name: 'Rollout', company: { id: NORTHWIND.id }, partnerCompanyIds: [FABRIKAM.id], stage: 'NEW', deletedAt: null });
    expect(await crm.trashDeal(made.id)).toEqual({ ok: true, value: null });
    expect(await crm.deal(made.id)).toEqual({ ok: true, value: null });
  });

  it('a create Twenty answers 2xx in a shape Desk can’t read is read once by its id, so Desk can still undo it (T4 M1)', async () => {
    const opportunity = {
      id: 'deal-new', name: 'Rollout', stage: 'NEW', companyId: NORTHWIND.id, partnerId: FABRIKAM.id, updatedAt: '2026-11-29T09:00:00.000Z', deletedAt: null,
      company: { id: NORTHWIND.id, name: NORTHWIND.name, domainName: { primaryLinkUrl: NORTHWIND.website } },
    };
    /** A Twenty that answers a create with `created`, and a read by id with `byId` (a status, or the deal). */
    async function oddTwenty(created: unknown, byId: number | 'deal') {
      const seen: string[] = [];
      const server: Server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://odd');
        seen.push(`${req.method} ${url.pathname}`);
        const json = (status: number, body: unknown) => void res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
        if (url.pathname === '/client-config') return json(200, { appVersion: 'v2.50.1' });
        if (req.method === 'POST' && url.pathname === '/rest/opportunities') return json(201, created);
        if (req.method === 'GET' && url.pathname.startsWith('/rest/opportunities/')) return byId === 'deal' ? json(200, { data: { opportunity } }) : json(byId, {});
        res.writeHead(404).end();
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const crm = createTwentyAdapter({ baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: 'k', allowPrivate: true });
      const close = async () => {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      };
      return { crm, reads: () => seen.filter((s) => s.startsWith('GET /rest/opportunities/')), close };
    }
    const input = { name: 'Rollout', companyId: NORTHWIND.id, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: null };
    const cases: Array<[string, unknown, number | 'deal', CrmResult<CrmDeal>, number]> = [
      // Its id, without a time Desk can read: the deal as Twenty has it, read once.
      ['an id', { data: { createOpportunity: { id: 'deal-new', updatedAt: 'not a time' } } }, 'deal', {
        ok: true, value: {
          id: 'deal-new', name: 'Rollout', company: NORTHWIND, partnerCompanyIds: [FABRIKAM.id], stage: 'NEW', stageChangedAt: null, amount: null,
          closeDate: null, ownerName: '', updatedAt: '2026-11-29T09:00:00.000Z', deletedAt: null,
        },
      }, 1],
      // That read fails, or the id is no id of Twenty's, or there is none: unavailable.
      ['an id, the read failing', { data: { createOpportunity: { id: 'deal-new' } } }, 503, unreachable as CrmResult<CrmDeal>, 1],
      ['an id that isn’t one', { data: { createOpportunity: { id: 'deal/../x' } } }, 'deal', unreachable as CrmResult<CrmDeal>, 0],
      ['no id', { data: { createOpportunity: { name: 'Rollout' } } }, 'deal', unreachable as CrmResult<CrmDeal>, 0],
    ];
    for (const [what, created, byId, expected, reads] of cases) {
      const odd = await oddTwenty(created, byId);
      try {
        expect({ what, out: await odd.crm.createDeal(input) }).toEqual({ what, out: expected });
        expect({ what, reads: odd.reads().length }).toEqual({ what, reads });
      } finally {
        await odd.close();
      }
    }
  });

  it('refuses an amount whose whole micros aren’t a safe integer, without a call (T4 M2)', async () => {
    const fake = await twenty();
    await fake.seed.company(FABRIKAM);
    fake.addPartnerRelation();
    const crm = adapterOn(fake);
    const input = (value: number) => ({ name: 'Rollout', companyId: null, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: { value, currency: 'EUR' } });
    for (const value of [9_007_199_255, 1e20, Number.MAX_VALUE]) {
      expect({ value, out: await crm.createDeal(input(value)) }).toEqual({ value, out: { ...unreachable, error: 'invalid' } });
    }
    expect(calls(fake, '/rest/opportunities', 'POST')).toEqual([]);
    // The largest that fits is sent as it is.
    must(await crm.createDeal(input(9_007_199_254)));
    expect(calls(fake, '/rest/opportunities', 'POST').map((r) => (r.body as { amount: unknown }).amount)).toEqual([
      { amountMicros: 9_007_199_254_000_000, currencyCode: 'EUR' },
    ]);
  });

  it('a refused deal is the refusal: the key, Twenty down, a request it refuses', async () => {
    const fake = await twenty();
    await fake.seed.company(FABRIKAM);
    fake.addPartnerRelation();
    const crm = adapterOn(fake);
    const input = { name: 'Rollout', companyId: null, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: null };
    for (const [status, error] of [[401, 'auth'], [403, 'forbidden'], [503, 'unavailable'], [400, 'invalid']] as const) {
      fake.failNext('/rest/opportunities', status);
      expect({ status, out: await crm.createDeal(input) }).toEqual({ status, out: expect.objectContaining({ ok: false, error }) });
    }
  });

  it('sets and clears a deal’s partner with its id or null; a 403 is forbidden and changes nothing', async () => {
    const fake = await twenty();
    await fake.seed.company(FABRIKAM);
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const crm = adapterOn(fake);
    expect(must(await crm.setPartner('deal-a', null))).toMatchObject({ id: 'deal-a', partnerCompanyIds: [], deletedAt: null });
    fake.failNext('/rest/opportunities/deal-a', 403);
    expect(await crm.setPartner('deal-a', FABRIKAM.id)).toEqual({ ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(must(await crm.deal('deal-a'))).toMatchObject({ partnerCompanyIds: [] });
    expect(must(await crm.setPartner('deal-a', FABRIKAM.id))).toMatchObject({ partnerCompanyIds: [FABRIKAM.id] });
    expect(calls(fake, '/rest/opportunities/deal-a', 'PATCH').map((r) => r.body)).toEqual([{ partnerId: null }, { partnerId: FABRIKAM.id }, { partnerId: FABRIKAM.id }]);
    // A change of partner is no change of stage.
    expect(must(await crm.deal('deal-a'))).toMatchObject({ stageChangedAt: null });
  });

  it('moves a deal to Twenty’s trash, never deletes it for good: every DELETE asks soft_delete=true, a missing deal is not found', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const crm = adapterOn(fake);
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
    expect(await crm.trashDeal('deal-missing')).toEqual(notFound);
    expect(await crm.trashDeal('deal-a')).toEqual(notFound);
    const deletes = fake.requests.filter((r) => r.method === 'DELETE');
    expect(deletes.map((r) => [r.path, r.query, r.body])).toEqual([
      ['/rest/opportunities/deal-a', { soft_delete: 'true' }, null], ['/rest/opportunities/deal-missing', { soft_delete: 'true' }, null],
      ['/rest/opportunities/deal-a', { soft_delete: 'true' }, null],
    ]);
    // In the trash, not gone.
    expect(await readAll(crm, null, 10)).toEqual([expect.objectContaining({ id: 'deal-a', deletedAt: expect.any(String) })]);
    fake.failNext('/rest/opportunities/deal-b', 403);
    await fake.seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
    expect(await crm.trashDeal('deal-b')).toEqual({ ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(await crm.deal('deal-b')).toMatchObject({ ok: true, value: { id: 'deal-b' } });
  });

  it('lists a company’s deals with their partner’s name, its stage date left unknown: one call a page, no history', async () => {
    const fake = await twenty();
    await fake.seed.company(FABRIKAM);
    const deal = aDeal('deal-a', '2026-11-01T09:00:00.000Z', { stage: 'MEETING', stageChangedAt: '2026-10-20T08:00:00.000Z' });
    await fake.seed.putDeal(deal);
    const crm = adapterOn(fake);
    expect(await crm.dealsAt(NORTHWIND.id)).toEqual({ ok: true, value: [{ ...deal, stageChangedAt: null, partnerName: 'Fabrikam' }] });
    expect(calls(fake, '/rest/opportunities').map((r) => r.query)).toEqual([
      { filter: 'companyId[eq]:"company-northwind"', depth: '1', order_by: 'updatedAt[DescNullsLast]', limit: '20' },
    ]);
    expect(calls(fake, '/rest/timelineActivities')).toEqual([]);
  });

  it('an id Twenty can’t have is not found, with no call', async () => {
    const fake = await twenty();
    const crm = adapterOn(fake);
    for (const id of ['', 'deal/../x', 'deal p', 'deal?x=1', 'company"]']) {
      expect({ id, out: await crm.dealsAt(id) }).toEqual({ id, out: notFound });
      expect({ id, out: await crm.setPartner(id, null) }).toEqual({ id, out: notFound });
      expect({ id, out: await crm.setPartner('deal-a', id) }).toEqual({ id, out: notFound });
      expect({ id, out: await crm.trashDeal(id) }).toEqual({ id, out: notFound });
      expect({ id, out: await crm.createDeal({ name: 'X', companyId: id, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: null }) }).toEqual({ id, out: notFound });
      expect({ id, out: await crm.createDeal({ name: 'X', companyId: null, partnerCompanyId: id, stage: 'NEW', amount: null }) }).toEqual({ id, out: notFound });
    }
    expect(fake.requests).toEqual([]);
  });

  it('past its deadline a write asks Twenty nothing', async () => {
    const fake = await twenty();
    await fake.seed.company(NORTHWIND);
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const crm = adapterOn(fake);
    const past = { until: 1_000, now: () => 1_001 };
    expect(await crm.dealsAt(NORTHWIND.id, past)).toEqual(unreachable);
    expect(await crm.createCompany({ name: 'Litware', website: 'litware.example' }, past)).toEqual(unreachable);
    expect(await crm.createDeal({ name: 'X', companyId: NORTHWIND.id, partnerCompanyId: FABRIKAM.id, stage: 'NEW', amount: null }, past)).toEqual(unreachable);
    expect(await crm.setPartner('deal-a', null, past)).toEqual(unreachable);
    expect(await crm.trashDeal('deal-a', past)).toEqual(unreachable);
    expect(fake.requests).toEqual([]);
  });
});

describe('the Twenty adapter reads the real answers of Twenty 2.50.1 (live check 2026-11-29)', () => {
  const real = (name: string): { status: number; body: unknown } =>
    JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as { status: number; body: unknown };
  const PARTNER_ID = 'e248f86c-6654-4071-bc5f-ce27a77ff9be';
  const CUSTOMER_ID = '53545667-c189-45a3-af21-179fed0d383a';
  const DEAL_ID = 'ef615ea8-b026-49f2-8b46-4b51121b9422';
  const notFound = { ok: false, error: 'not_found', message: COPY.CRM_UNREACHABLE('Twenty') };

  /** A Twenty that answers every `/rest` call with one recorded answer (a read of one deal by its id is a 404). */
  async function replay(name: string): Promise<CrmAdapter> {
    const { status, body } = real(name);
    const server: Server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://replay');
      const json = (code: number, answer: unknown) => void res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(answer));
      if (url.pathname === '/client-config') return json(200, { appVersion: 'v2.50.1' });
      if (req.method === 'GET' && /^\/rest\/opportunities\/[^/]+$/.test(url.pathname)) return json(404, {});
      return json(status, body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    replays.push(server);
    const { port } = server.address() as AddressInfo;
    return createTwentyAdapter({ baseUrl: `http://127.0.0.1:${port}`, key: 'replay-key', allowPrivate: true });
  }
  const replays: Server[] = [];
  afterEach(async () => {
    await Promise.all(replays.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
  });

  it('createCompany reads a company made without a website, and the second one too', async () => {
    for (const name of ['create-company-no-domain', 'create-company-no-domain-second']) {
      const crm = await replay(name);
      const body = real(name).body as { data: { createCompany: { id: string; name: string } } };
      expect(await crm.createCompany({ name: body.data.createCompany.name, website: '' }))
        .toEqual({ ok: true, value: { id: body.data.createCompany.id, name: body.data.createCompany.name, website: '' } });
    }
  });

  it('createDeal reads a deal made without a customer and without an amount: no company, no amount', async () => {
    const crm = await replay('create-opportunity-bare');
    const made = must(await crm.createDeal({ name: 'Desk check deal bare 084207 (test)', companyId: null, partnerCompanyId: PARTNER_ID, stage: 'NEW', amount: null }));
    expect(made).toMatchObject({ id: '53f7eccc-e18a-4fc9-94d0-363507784d0c', company: null, amount: null, stage: 'NEW', partnerCompanyIds: [PARTNER_ID], deletedAt: null });
  });

  it('createDeal reads a full create, which carries no related objects: the customer by id, the amount from micros', async () => {
    const crm = await replay('create-opportunity-full');
    const made = must(await crm.createDeal({
      name: 'Desk check deal p2 084207 (test)', companyId: CUSTOMER_ID, partnerCompanyId: PARTNER_ID, stage: 'NEW', amount: { value: 12345.67, currency: 'EUR' },
    }));
    expect(made).toMatchObject({ company: { id: CUSTOMER_ID }, partnerCompanyIds: [PARTNER_ID], stage: 'NEW', amount: { value: 12345.67, currency: 'EUR' } });
  });

  it('dealsAt reads the company’s deals with depth=1: the deal with its partner’s name and its customer', async () => {
    const crm = await replay('opportunities-at-company');
    const deals = must(await crm.dealsAt(CUSTOMER_ID));
    expect(deals).toEqual([expect.objectContaining({
      id: DEAL_ID, partnerCompanyIds: [PARTNER_ID], partnerName: 'Desk check partner p2 084207 (test)', stage: 'NEW',
      company: expect.objectContaining({ id: CUSTOMER_ID, name: 'Desk check customer p2 084207 (test)', website: 'desk-check-p2-customer-084207.example' }),
      amount: { value: 12345.67, currency: 'EUR' }, deletedAt: null,
    })]);
  });

  it('setPartner(id, null) reads the answer of a cleared partner: the deal with no partner', async () => {
    const crm = await replay('clear-partner');
    expect(must(await crm.setPartner(DEAL_ID, null))).toMatchObject({ id: DEAL_ID, partnerCompanyIds: [], deletedAt: null, stage: 'NEW' });
  });

  it('trashDeal reads a soft delete as ok, and a second one, one of a missing deal and a change of a missing deal as not found', async () => {
    expect(await (await replay('soft-delete')).trashDeal(DEAL_ID)).toEqual({ ok: true, value: null });
    expect(await (await replay('soft-delete-again')).trashDeal(DEAL_ID)).toEqual(notFound);
    expect(await (await replay('soft-delete-missing')).trashDeal('00000000-0000-4000-8000-000000000000')).toEqual(notFound);
    expect(await (await replay('patch-missing')).setPartner('00000000-0000-4000-8000-000000000000', PARTNER_ID)).toEqual(notFound);
  });

  it('createCompany with a website a company in the trash holds is a conflict, in the words for it', async () => {
    const crm = await replay('create-company-trashed-domain');
    expect(await crm.createCompany({ name: 'Desk check again (test)', website: 'desk-check-p2-customer-084207.example' }))
      .toEqual({ ok: false, error: 'conflict', message: COPY.CRM_IN_TRASH('Twenty', 'desk-check-p2-customer-084207.example') });
  });

  it('the test server changes a deal in the trash as Twenty does (200, deletedAt set), and setPartner still says not found', async () => {
    const fake = await twenty();
    await fake.seed.company(FABRIKAM);
    fake.addPartnerRelation();
    await fake.seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z', { partnerCompanyIds: [] }));
    const crm = adapterOn(fake);
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
    const raw = await fetch(`${fake.url}/rest/opportunities/deal-a`, {
      method: 'PATCH', headers: { authorization: `Bearer ${fake.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ partnerId: FABRIKAM.id }),
    });
    expect(raw.status).toBe(200);
    expect(await raw.json()).toMatchObject({ data: { updateOpportunity: { id: 'deal-a', partnerId: FABRIKAM.id, deletedAt: expect.any(String) } } });
    expect(await crm.setPartner('deal-a', null)).toEqual({ ok: false, error: 'not_found', message: COPY.CRM_UNREACHABLE('Twenty') });
  });
});

describe('the Twenty adapter adds up deals', () => {
  const AT = '2026-11-01T09:00:00.000Z';
  const euros = (value: number) => ({ amount: { value, currency: 'EUR' } });
  const down = { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') };
  /** The query of one won range's sums, as the live check asked it (totals-won-range.json), without its test filter. */
  const wonIn = (from: string, to: string) => '{ opportunitiesGroupBy(groupBy: [{amount: {currencyCode: true}}], filter: {and: [{stage: {in: [CUSTOMER]}}, '
    + `{closeDate: {gte: "${from}T00:00:00.000Z"}}, {closeDate: {lte: "${to}T23:59:59.999Z"}}]}) { groupByDimensionValues totalCount sumAmountAmountMicros countNotEmptyAmount } }`;
  const UNDATED = '{ opportunitiesGroupBy(groupBy: [{amount: {currencyCode: true}}], filter: {and: [{stage: {in: [CUSTOMER]}}, '
    + '{or: [{closeDate: {is: NULL}}, {closeDate: {gt: "2026-11-30T23:59:59.999Z"}}]}]}) { groupByDimensionValues totalCount } }';
  const STAGES_IN_USE = '{ opportunitiesGroupBy(groupBy: [{stage: true}]) { groupByDimensionValues totalCount } }';
  /** A won deal this quarter and an open one. */
  async function withDeals(): Promise<FakeTwenty> {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('won', AT, { stage: 'CUSTOMER', closeDate: '2026-10-15', ...euros(1000) }));
    await fake.seed.putDeal(aDeal('open', AT, { stage: 'NEW', ...euros(400) }));
    return fake;
  }

  it('counts a won opportunity with no close date as undated', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('won-dated', AT, { stage: 'CUSTOMER', closeDate: '2026-10-15', ...euros(1000) }));
    await fake.seed.putDeal(aDeal('won-undated', AT, { stage: 'CUSTOMER', closeDate: null, ...euros(700) }));
    expect(await adapterOn(fake).totals(QUERY)).toEqual({
      ok: true, value: {
        won: { 'last-quarter': NONE, 'this-quarter': { deals: 1, value: 1000, otherCurrency: 0 }, 'this-year': { deals: 1, value: 1000, otherCurrency: 0 } },
        open: NONE, undated: 1,
      },
    });
    // The won deals with no close date or one after the end of today, as the live check asked (totals-undated.json).
    expect(graphql(fake)).toContain(UNDATED);
  });

  it('asks one total a request: the stages in use, each range up to today, the undated, the open; nothing for a range after today', async () => {
    const fake = await withDeals();
    const query = { ...QUERY, ranges: [...QUERY.ranges, { key: 'next-year', from: '2027-01-01', to: '2027-12-31' }] };
    expect(await adapterOn(fake).totals(query)).toEqual({
      ok: true, value: {
        won: {
          'last-quarter': NONE, 'this-quarter': { deals: 1, value: 1000, otherCurrency: 0 }, 'this-year': { deals: 1, value: 1000, otherCurrency: 0 },
          'next-year': NONE,
        },
        open: { deals: 1, value: 400, otherCurrency: 0 }, undated: 0,
      },
    });
    expect(graphql(fake)).toEqual([
      STAGES_IN_USE,
      wonIn('2026-07-01', '2026-09-30'), wonIn('2026-10-01', '2026-11-30'), wonIn('2026-01-01', '2026-11-30'),
      UNDATED,
      // No deal is at SCREENING: no total asks for it.
      '{ opportunitiesGroupBy(groupBy: [{amount: {currencyCode: true}}], filter: {and: [{stage: {in: [NEW]}}]}) { groupByDimensionValues totalCount sumAmountAmountMicros countNotEmptyAmount } }',
    ]);
  });

  it('counts a deal with no amount inside another currency’s group in the number only (final wave S4)', async () => {
    const fake = await twenty();
    await fake.seed.putDeal(aDeal('won-eur', AT, { stage: 'CUSTOMER', closeDate: '2026-10-15', ...euros(1000) }));
    await fake.seed.putDeal(aDeal('won-usd', AT, { stage: 'CUSTOMER', closeDate: '2026-10-16', amount: { value: 500, currency: 'USD' } }));
    await fake.seed.putDeal(aDeal('won-usd-cleared', AT, { stage: 'CUSTOMER', closeDate: '2026-10-17', amount: { value: 700, currency: 'USD' } }));
    // Its amount cleared by hand: Twenty keeps its currency, so it groups with the dollars, with nothing to add up.
    fake.clearAmount('won-usd-cleared');
    expect(must(await adapterOn(fake).totals(QUERY)).won['this-quarter']).toEqual({ deals: 3, value: 1000, otherCurrency: 1 });
  });

  it('never sends a stage Twenty doesn’t have, nor a value that is no stage name: left out, the totals whole (Ruling H)', async () => {
    const fake = await withDeals();
    const crm = adapterOn(fake);
    const whole = must(await crm.totals(QUERY));
    const before = graphql(fake).length;
    expect(await crm.totals({ ...QUERY, wonStages: ['GONE', 'CUSTOMER'], openStages: ['NEW', 'LEGACY_STAGE', 'two words', 'NEW]}}, {x'] }))
      .toEqual({ ok: true, value: whole });
    expect(graphql(fake).slice(before).join('\n')).not.toMatch(/GONE|LEGACY|two words|\{x/);
    // Nothing to add up without a stage in use: no total asked.
    const none = await twenty();
    expect(await adapterOn(none).totals(QUERY)).toEqual({ ok: true, value: { won: { 'last-quarter': NONE, 'this-quarter': NONE, 'this-year': NONE }, open: NONE, undated: 0 } });
    expect(graphql(none)).toEqual([STAGES_IN_USE]);
    expect(await adapterOn(none).totals({ ...QUERY, wonStages: [], openStages: ['not a stage'] })).toMatchObject({ ok: true });
    expect(graphql(none)).toEqual([STAGES_IN_USE]);
  });

  it('a 429 mid-way answers unavailable, and the next read is whole', async () => {
    const fake = await withDeals();
    const whole = must(await adapterOn(fake).totals(QUERY));
    const reads = graphql(fake).length;
    expect(reads).toBe(6);
    // Each call of the read refused in turn: never part of the totals.
    for (let skip = 0; skip < reads; skip += 1) {
      fake.failNext('/graphql', 429, skip);
      expect({ skip, out: await adapterOn(fake).totals(QUERY) }).toEqual({ skip, out: down });
    }
    expect(await adapterOn(fake).totals(QUERY)).toEqual({ ok: true, value: whole });
  });

  it('stops at its deadline and answers unavailable: never part of the totals', async () => {
    const fake = await withDeals();
    let now = 0;
    fake.onRequest = (request) => { if (request.path === '/graphql') now += 10_000; };
    expect(await adapterOn(fake).totals(QUERY, { until: 15_000, now: () => now })).toEqual(down);
    expect(graphql(fake)).toHaveLength(2);
  });

  it('refuses a day it can’t read, and asks nothing', async () => {
    const fake = await withDeals();
    const crm = adapterOn(fake);
    for (const query of [
      { ...QUERY, today: '30.11.2026' }, { ...QUERY, today: '2026-02-30' }, { ...QUERY, today: '2026-13-01' },
      { ...QUERY, ranges: [{ key: 'q', from: '2026-10-01', to: '2026-12' }] },
      { ...QUERY, ranges: [{ key: 'q', from: '2026-10-01"}}, {x: "', to: '2026-12-31' }] },
    ]) expect(await crm.totals(query)).toEqual({ ...down, error: 'invalid' });
    expect(fake.requests).toEqual([]);
  });

  it('reads Twenty’s refusals in Desk’s words, never its own: the key, a right, a request refused, an answer it can’t read', async () => {
    const refusal = (code: string) => ({ status: 200, body: { errors: [{ message: `Twenty says ${code} of CUSTOMER`, extensions: { code } }] } });
    const auth = { ok: false, error: 'auth', message: COPY.CRM_KEY_REFUSED('Twenty') };
    const rows = (opportunitiesGroupBy: unknown) => ({ status: 200, body: { data: { opportunitiesGroupBy } } });
    for (const [answer, out] of [
      // A key refused, in any of Twenty's ways (Ruling M): FORBIDDEN is how its GraphQL refused a made-up key.
      [refusal('UNAUTHENTICATED'), auth],
      [refusal('FORBIDDEN'), auth],
      [{ status: 401, body: recorded('unauthorized').body }, auth],
      [refusal('BAD_USER_INPUT'), { ...down, error: 'invalid' }],
      [refusal('INTERNAL_SERVER_ERROR'), down],
      // Rows with an error beside them are never part of the totals.
      [{ status: 200, body: { data: { opportunitiesGroupBy: [] }, errors: [{ message: 'x', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] } }, down],
      [{ status: 503, body: {} }, down],
      [rows(null), down], [rows({}), down], [{ status: 200, body: { data: {} } }, down], [{ status: 200, body: null }, down],
      [rows([{ groupByDimensionValues: ['CUSTOMER'], totalCount: -1 }]), down], [rows([{ groupByDimensionValues: ['CUSTOMER'], totalCount: 1.5 }]), down],
      [rows([{ groupByDimensionValues: 'CUSTOMER', totalCount: 1 }]), down], [rows([{ groupByDimensionValues: ['CUSTOMER'] }]), down],
    ] as const) {
      const { crm } = await graphReplay([answer]);
      const got = await crm.totals(QUERY);
      expect({ answer, got }).toEqual({ answer, got: out });
      expect(JSON.stringify(got)).not.toContain('Twenty says');
    }
    // A sum Desk can't read, in a total's answer.
    const { crm } = await graphReplay([rows([{ groupByDimensionValues: ['CUSTOMER'], totalCount: 1 }]), rows([{ groupByDimensionValues: ['EUR'], totalCount: 1, sumAmountAmountMicros: 'lots' }])]);
    expect(await crm.totals(QUERY)).toEqual(down);
  });

  it('reads a sum Twenty gives as text; a currency with no sum, or none at all, counts in the number only', async () => {
    const rows = (opportunitiesGroupBy: unknown[]) => ({ status: 200, body: { data: { opportunitiesGroupBy } } });
    const inUse = rows([{ groupByDimensionValues: ['CUSTOMER'], totalCount: 1 }, { groupByDimensionValues: ['NEW'], totalCount: 5 }]);
    const nothing = rows([]);
    const open = rows([
      { groupByDimensionValues: ['EUR'], totalCount: 1, sumAmountAmountMicros: '1234560000' },
      { groupByDimensionValues: ['eur'], totalCount: 1, sumAmountAmountMicros: 10_000 },
      // An amount cleared by hand keeps its currency in Twenty: nothing of it to add up.
      { groupByDimensionValues: ['USD'], totalCount: 2, sumAmountAmountMicros: null },
      { groupByDimensionValues: [null], totalCount: 1, sumAmountAmountMicros: null },
    ]);
    // In turn: the stages in use, the three ranges, the undated, the open.
    const { crm } = await graphReplay([inUse, nothing, nothing, nothing, nothing, open]);
    expect(must(await crm.totals(QUERY)).open).toEqual({ deals: 5, value: 1234.57, otherCurrency: 0 });
  });

  it('counts in another currency only the deals with an amount, by Twenty’s countNotEmptyAmount; without it, every deal of a group with a sum', async () => {
    const rows = (opportunitiesGroupBy: unknown[]) => ({ status: 200, body: { data: { opportunitiesGroupBy } } });
    const inUse = rows([{ groupByDimensionValues: ['CUSTOMER'], totalCount: 1 }, { groupByDimensionValues: ['NEW'], totalCount: 5 }]);
    const nothing = rows([]);
    const open = rows([
      { groupByDimensionValues: ['EUR'], totalCount: 2, sumAmountAmountMicros: 400_000_000, countNotEmptyAmount: 1 },
      // Three in dollars, one with an amount: one left out of the value.
      { groupByDimensionValues: ['USD'], totalCount: 3, sumAmountAmountMicros: 500_000_000, countNotEmptyAmount: 1 },
      // An older answer without the count: every deal of the group, as before.
      { groupByDimensionValues: ['GBP'], totalCount: 2, sumAmountAmountMicros: 300_000_000 },
    ]);
    const { crm } = await graphReplay([inUse, nothing, nothing, nothing, nothing, open]);
    expect(must(await crm.totals(QUERY)).open).toEqual({ deals: 7, value: 400, otherCurrency: 3 });
    // A count Desk can't read is no answer.
    for (const count of [-1, 1.5, 'one', 4]) {
      const bad = rows([{ groupByDimensionValues: ['USD'], totalCount: 3, sumAmountAmountMicros: 1, countNotEmptyAmount: count }]);
      const replay = await graphReplay([inUse, nothing, nothing, nothing, nothing, bad]);
      expect({ count, out: await replay.crm.totals(QUERY) }).toEqual({ count, out: down });
    }
  });
});

describe('the Twenty adapter adds up as Twenty’s GraphQL answered (live check 2026-11-30)', () => {
  /** The live check's request without its test filter. */
  const asLive = (name: string) => recorded(name).request!.query.replace('{name: {like: "Desk check%"}}, ', '');
  /**
   * What Desk sends: the live check's request, and with sums the count of deals with an amount (`countNotEmptyAmount`,
   * final wave S4), which the live check confirmed on its own (totals-count-not-empty-amount.json).
   */
  const asDesk = (name: string) => asLive(name).replace(' sumAmountAmountMicros }', ' sumAmountAmountMicros countNotEmptyAmount }');
  const answer = (name: string) => ({ status: recorded(name).status, body: recorded(name).body });
  const AT = '2026-11-30T09:00:00.000Z';
  /** The live check's read: the won stage, the four open ones, Q4 to today, in euros. */
  const LIVE: CrmTotalsQuery = {
    wonStages: ['CUSTOMER'], openStages: ['NEW', 'SCREENING', 'MEETING', 'PROPOSAL'], ranges: [{ key: 'live', from: '2026-10-01', to: '2026-11-30' }],
    today: '2026-11-30', currency: 'EUR',
  };

  it('asks as the live check did and reads its answers: the stages in use, the range, the undated, the open, and the trash never counted', async () => {
    // The stages in use, from the live group-by by stage and currency (totals-groupby.json): CUSTOMER and NEW.
    const { crm, sent } = await graphReplay([answer('totals-groupby'), answer('totals-won-range'), answer('totals-undated'), answer('totals-open')]);
    expect(await crm.totals(LIVE)).toEqual({
      ok: true, value: { won: { live: { deals: 2, value: 1000, otherCurrency: 1 } }, open: { deals: 2, value: 400, otherCurrency: 0 }, undated: 1 },
    });
    expect(sent).toEqual([
      '{ opportunitiesGroupBy(groupBy: [{stage: true}]) { groupByDimensionValues totalCount } }',
      asDesk('totals-won-range'), asDesk('totals-undated'),
      // SCREENING, MEETING and PROPOSAL hold no deal: no total asks for them.
      asDesk('totals-open').replace('[NEW, SCREENING, MEETING, PROPOSAL]', '[NEW]'),
    ]);
    // After A (EUR 1,000) went to the trash: only C, in dollars.
    const after = await graphReplay([answer('totals-groupby'), answer('totals-won-range-after-trash'), answer('totals-undated'), answer('totals-open')]);
    expect(must(await after.crm.totals(LIVE)).won).toEqual({ live: { deals: 1, value: 0, otherCurrency: 1 } });
  });

  it('reads the count of deals with an amount as Twenty answered it: none of four deals with no amount', async () => {
    // totals-count-not-empty-amount.json: every opportunity by currency, all four with no amount.
    const inUse = { status: 200, body: { data: { opportunitiesGroupBy: [{ groupByDimensionValues: ['NEW'], totalCount: 4 }] } } };
    const { crm } = await graphReplay([inUse, answer('totals-count-not-empty-amount')]);
    expect(must(await crm.totals({ ...LIVE, wonStages: [] })).open).toEqual({ deals: 4, value: 0, otherCurrency: 0 });
    expect(recorded('totals-count-not-empty-amount').request!.query).toContain('countNotEmptyAmount');
  });

  it('asks for the stages in use as the live check did, and sends only those it answered', async () => {
    // totals-stages.json: CUSTOMER and MEETING hold deals; NEW and SCREENING none.
    const nothing = { status: 200, body: { data: { opportunitiesGroupBy: [] } } };
    const { crm, sent } = await graphReplay([answer('totals-stages'), nothing]);
    expect(await crm.totals({ ...LIVE, openStages: ['NEW', 'SCREENING', 'MEETING'] })).toEqual({
      ok: true, value: { won: { live: NONE }, open: NONE, undated: 0 },
    });
    expect(sent[0]).toBe(recorded('totals-stages').request!.query);
    expect(sent.at(-1)).toBe('{ opportunitiesGroupBy(groupBy: [{amount: {currencyCode: true}}], filter: {and: [{stage: {in: [MEETING]}}]}) { groupByDimensionValues totalCount sumAmountAmountMicros countNotEmptyAmount } }');
    expect(sent).toHaveLength(4);
  });

  it('a key Twenty’s GraphQL refuses (200, FORBIDDEN) is auth, in Desk’s words (Ruling M)', async () => {
    const { crm, sent } = await graphReplay([answer('totals-bad-key')]);
    expect(await crm.totals(LIVE)).toEqual({ ok: false, error: 'auth', message: COPY.CRM_KEY_REFUSED('Twenty') });
    expect(sent).toHaveLength(1);
  });

  it('a stage Twenty refuses (an enum value it no longer has) fails the totals: invalid, never part of them', async () => {
    const { crm, sent } = await graphReplay([answer('totals-groupby'), answer('totals-unknown-stage')]);
    expect(await crm.totals(LIVE)).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_UNREACHABLE('Twenty') });
    expect(sent).toHaveLength(2);
  });

  it('the test server answers the live check’s requests as Twenty did, the trash left out, and refuses two roots and an unknown stage as it did', async () => {
    const fake = await twenty();
    // The live check's six test deals: A won EUR 1,000 in Q4, B won EUR 2,000 in Q3, C won USD 500 in Q4, D won EUR 300 with
    // no close date, E open EUR 400, F open with no amount.
    for (const deal of [
      aDeal('A', AT, { stage: 'CUSTOMER', closeDate: '2026-10-15', amount: { value: 1000, currency: 'EUR' } }),
      aDeal('B', AT, { stage: 'CUSTOMER', closeDate: '2026-08-20', amount: { value: 2000, currency: 'EUR' } }),
      aDeal('C', AT, { stage: 'CUSTOMER', closeDate: '2026-11-10', amount: { value: 500, currency: 'USD' } }),
      aDeal('D', AT, { stage: 'CUSTOMER', closeDate: null, amount: { value: 300, currency: 'EUR' } }),
      aDeal('E', AT, { stage: 'NEW', closeDate: null, amount: { value: 400, currency: 'EUR' } }),
      aDeal('F', AT, { stage: 'NEW', closeDate: null, amount: null }),
    ]) await fake.seed.putDeal(deal);
    const post = async (request: unknown) => {
      const res = await fetch(`${fake.url}/graphql`, {
        method: 'POST', headers: { authorization: `Bearer ${fake.key}`, 'content-type': 'application/json' }, body: JSON.stringify(request),
      });
      return { status: res.status, body: await res.json() as unknown };
    };
    // Twenty gives its groups in no set order.
    const inAnyOrder = (out: { status: number; body: unknown }) => {
      const rows = (out.body as { data?: { opportunitiesGroupBy?: unknown } } | null)?.data?.opportunitiesGroupBy;
      return Array.isArray(rows) ? { ...out, body: { ...(out.body as object), data: { opportunitiesGroupBy: rows.map((r) => JSON.stringify(r)).sort() } } } : out;
    };
    for (const name of ['totals-won-range', 'totals-undated', 'totals-open', 'totals-unknown-stage']) {
      expect({ name, out: inAnyOrder(await post({ query: asLive(name) })) }).toEqual({ name, out: inAnyOrder(answer(name)) });
    }
    expect(await post(recorded('totals-two-roots').request)).toEqual(answer('totals-two-roots'));
    await fake.seed.remove('A', 'trash');
    expect(inAnyOrder(await post({ query: asLive('totals-won-range-after-trash') }))).toEqual(inAnyOrder(answer('totals-won-range-after-trash')));
    // A wrong key: refused as Twenty's GraphQL refused a made-up one (totals-bad-key.json).
    const res = await fetch(`${fake.url}/graphql`, {
      method: 'POST', headers: { authorization: 'Bearer wrong', 'content-type': 'application/json' }, body: JSON.stringify(recorded('totals-bad-key').request),
    });
    expect({ status: res.status, body: await res.json() as unknown }).toEqual(answer('totals-bad-key'));
  });

});
