import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { COPY } from '@partner-desk/copy';
import { CRM_TOTALS_FRESH_MS, type CrmAdapter, type CrmChoice, type CrmCursor, type CrmDeal, type CrmResult, type CrmTotals, type CrmTotalsQuery } from '@partner-desk/core';
import { runCrmContract } from '@partner-desk/core/crm-contract';
import { afterEach, describe, expect, it } from 'vitest';
import { createHubSpotAdapter, type HubSpotOptions } from './adapter';
import { FAKE_HUBSPOT_SCOPES, startFakeHubSpot, type FakeHubSpot, type FakeHubSpotOptions, type FakeHubSpotRequest } from './fake-server';

type Json = Record<string, unknown>;

const HOME = 'https://app.hubspot.com/contacts/1234567';
const fakes: FakeHubSpot[] = [];
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(fakes.splice(0).map((fake) => fake.close()));
  await Promise.all(servers.splice(0).map((server) => {
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  }));
});

async function hubspot(options: FakeHubSpotOptions = {}): Promise<FakeHubSpot> {
  const fake = await startFakeHubSpot(options);
  fakes.push(fake);
  return fake;
}
const adapterOn = (fake: FakeHubSpot, over: Partial<HubSpotOptions> = {}): CrmAdapter =>
  createHubSpotAdapter({ key: fake.key, partnerField: null, home: HOME, apiUrl: fake.url, allowPrivate: true, ...over });

/**
 * The suite reads its own writes at once: its clock a minute past the test server's (Ruling 19), so they have settled.
 * Each reading a millisecond on at least, so a deal the suite puts at the time one read was caught up at (Ruling 31)
 * has settled at the next.
 */
runCrmContract('hubspot', async () => {
  const fake = await hubspot();
  let last = 0;
  return { crm: adapterOn(fake, { now: () => (last = Math.max(last + 1, Date.now() + 61_000)) }), seed: fake.seed };
}, { writes: true, totals: true });

const NORTHWIND = { id: 'company-northwind', name: 'Northwind Traders', website: 'northwind.example' };
const FABRIKAM = { id: 'company-fabrikam', name: 'Fabrikam' };
const ACME: CrmChoice = { value: 'x1', label: 'Acme', hidden: false };
const OLD: CrmChoice = { value: 'x2', label: 'Old', hidden: true };
const aDeal = (id: string, updatedAt: string, over: Partial<CrmDeal> = {}): CrmDeal => ({
  id, name: `Deal ${id}`, company: NORTHWIND, partnerCompanyIds: [FABRIKAM.id], stage: 'default:appointmentscheduled', stageChangedAt: null,
  amount: { value: 1000, currency: 'EUR' }, closeDate: null, ownerName: 'Ruth Meyer', updatedAt, deletedAt: null, ...over,
});
/** A clock long after every deal the tests seed: all of them have settled. */
const LATER = () => Date.parse('2026-11-30T00:00:00.000Z');
const SEARCH = '/crm/objects/2026-09/deals/search';
const unreachable = { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('HubSpot') };
/** A totals read of the default pipeline's won stage and two open ones, as the contract suite asks: two quarters and the year. */
const WON = 'default:closedwon';
const OPEN = ['default:appointmentscheduled', 'default:qualifiedtobuy'];
const QUERY: CrmTotalsQuery = {
  wonStages: [WON], openStages: OPEN, today: '2026-11-30', currency: 'EUR',
  ranges: [
    { key: 'last-quarter', from: '2026-07-01', to: '2026-09-30' },
    { key: 'this-quarter', from: '2026-10-01', to: '2026-12-31' },
    { key: 'this-year', from: '2026-01-01', to: '2026-12-31' },
  ],
};
const NONE = { deals: 0, value: 0, otherCurrency: 0 };

const must = <T>(out: CrmResult<T>): T => {
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out.value;
};
/** A fresh test server with the partner Fabrikam as a choice of Desk's field. */
async function withPartner(options: FakeHubSpotOptions = {}): Promise<FakeHubSpot> {
  const fake = await hubspot(options);
  await fake.seed.partner(FABRIKAM);
  return fake;
}
/** The ids of every page from `cursor` on, page by page. */
async function pagesOf(crm: CrmAdapter, cursor: CrmCursor | null, limit: number): Promise<string[][]> {
  const pages: string[][] = [];
  let next = cursor;
  for (let page = 0; page < 20; page += 1) {
    const out = must(await crm.changedSince(next, limit));
    pages.push(out.deals.map((deal) => deal.id));
    next = out.next;
    if (next === null) return pages;
  }
  throw new Error('changedSince never said that nothing is left');
}
const searches = (fake: FakeHubSpot, path = SEARCH) => fake.seed.requests.filter((r) => r.method === 'POST' && r.path === path);
const filtersOf = (request: FakeHubSpotRequest): Json[] => ((request.body as Json).filterGroups as Array<{ filters: Json[] }>).flatMap((g) => g.filters);

/** A recorded answer of the live check (fixtures/): its status and body, the rest left out. */
const real = (name: string): { status: number; body: unknown } => {
  const { status, body } = JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as { status: number; body: unknown };
  return { status, body };
};
/** What the live check sent in a recorded call. */
const sent = (name: string): unknown => (JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as Json).request;
type Answer = { status: number; body: unknown };
/**
 * A HubSpot that answers each call, found by its method and path (the query left out), with recorded answers: a list
 * in turn, its last one again. Anything else is a 404.
 */
async function replay(routes: Record<string, Answer | Answer[]>): Promise<{ crm: (over?: Partial<HubSpotOptions>) => CrmAdapter; seen: Array<{ call: string; query: string; body: unknown }> }> {
  const seen: Array<{ call: string; query: string; body: unknown }> = [];
  const turns = new Map<string, number>();
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += String(chunk); });
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://replay');
      const call = `${req.method} ${url.pathname}`;
      seen.push({ call, query: url.search, body: raw === '' ? null : JSON.parse(raw) as unknown });
      const route = routes[call];
      const list = route === undefined ? [] : Array.isArray(route) ? route : [route];
      const turn = turns.get(call) ?? 0;
      turns.set(call, turn + 1);
      const answer = list[Math.min(turn, list.length - 1)];
      if (answer === undefined) return void res.writeHead(404).end();
      if (answer.body === '' || answer.body === undefined) return void res.writeHead(answer.status).end();
      // A recorded page, not JSON (token-info-unknown-key.json), as it came.
      if (typeof answer.body === 'string') return void res.writeHead(answer.status, { 'content-type': 'text/html;charset=iso-8859-1' }).end(answer.body);
      res.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { crm: (over = {}) => createHubSpotAdapter({ key: 'replay-key', partnerField: null, home: HOME, apiUrl: url, allowPrivate: true, ...over }), seen };
}
const ACCOUNT = 'GET /account-info/2026-09/details';
const TOKEN_INFO = 'POST /oauth/v2/private-apps/get/access-token-info';
/** The account's details with some changed. */
const accountWith = (over: Json): Answer => {
  const account = real('account-details');
  return { ...account, body: { ...(account.body as Json), ...over } };
};

describe('the HubSpot adapter', () => {
  it('reads the account and builds where a deal opens', async () => {
    const { crm, seen } = await replay({ [TOKEN_INFO]: real('token-info'), [ACCOUNT]: real('account-details') });
    const adapter = crm();
    expect(await adapter.check()).toEqual({ ok: true, value: { version: '2026-09', home: HOME } });
    expect(adapter.dealUrl('19')).toBe(`${HOME}/record/0-3/19`);
    expect(adapter.kind).toBe('hubspot');
    expect(adapter.traits).toEqual({ partners: 'choices', trashInChanges: false, uniqueWebsites: false, totalsFreshMs: 15 * 60_000 });
    // The one limit the Overview reads too, with no key (Ruling P).
    expect(adapter.traits.totalsFreshMs).toBe(CRM_TOTALS_FRESH_MS.hubspot);
    // The key's rights from its own body, the only place it goes besides the header.
    expect(seen.find((s) => s.call === TOKEN_INFO)?.body).toEqual({ tokenKey: 'replay-key' });

    // An account on HubSpot's EU data center opens on its own domain (account-details-eu.json).
    const eu = await replay({ [TOKEN_INFO]: real('token-info'), [ACCOUNT]: real('account-details-eu') });
    expect(await eu.crm().check()).toEqual({ ok: true, value: { version: '2026-09', home: 'https://app-eu1.hubspot.com/contacts/1234567' } });
  });

  it('refuses a key HubSpot doesn’t know as a refused key: the account first, then the rights', async () => {
    // Ruling 21: the account answers 401 (account-details-bad-key.json); the rights' call is never made.
    const fake = await hubspot();
    const crm = adapterOn(fake, { key: 'pat-made-up-key' });
    const refused = { ok: false, error: 'auth', message: COPY.CRM_KEY_REFUSED('HubSpot') };
    expect(await crm.check()).toEqual(refused);
    expect(fake.seed.requests.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /account-info/2026-09/details']);
    // The rights' call answers such a key with an HTML 404 page, with the header or without (token-info-unknown-key.json).
    const page = await fetch(`${fake.url}/oauth/v2/private-apps/get/access-token-info`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tokenKey: 'pat-made-up-key' }),
    });
    expect({ status: page.status, type: page.headers.get('content-type'), text: await page.text() })
      .toEqual({ status: 404, type: 'text/html;charset=iso-8859-1', text: real('token-info-unknown-key').body });
    // Should the account take it, a 404 of the rights' call is a refused key too.
    const { crm: replayed, seen } = await replay({ [ACCOUNT]: real('account-details'), [TOKEN_INFO]: real('token-info-unknown-key') });
    expect(await replayed().check()).toEqual(refused);
    expect(seen.map((s) => s.call)).toEqual([ACCOUNT, TOKEN_INFO]);
  });

  it('refuses a home outside hubspot.com', async () => {
    for (const account of [
      { uiDomain: 'evil.example' }, { uiDomain: 'app.hubspot.com.evil.example' }, { uiDomain: 'hubspot.com' }, { uiDomain: 'app-eu1.hubspot.com/x' },
      { portalId: 'x1' }, { portalId: -5 },
    ]) {
      const { crm } = await replay({ [TOKEN_INFO]: real('token-info'), [ACCOUNT]: accountWith(account) });
      expect({ account, out: await crm().check() }).toEqual({ account, out: { ok: false, error: 'invalid', message: COPY.CRM_UNREACHABLE('HubSpot') } });
    }
  });

  it('names the right a key lacks', async () => {
    const refused = (right: string) => ({ ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED('HubSpot'), right });
    // At a read: the owners read of a page answers missing-scope-owners.json.
    const fake = await withPartner();
    await fake.seed.putDeal(aDeal('1', '2026-11-01T09:00:00.000Z'));
    fake.seed.failNext(403, real('missing-scope-owners').body, { path: '/crm/owners/' });
    expect(await adapterOn(fake, { now: LATER }).changedSince(null, 10)).toEqual(refused('crm.objects.owners.read'));

    // At the check: the key's rights, as access-token-info lists them; the first missing in Desk's order.
    const owners = FAKE_HUBSPOT_SCOPES.filter((scope) => scope !== 'crm.objects.owners.read');
    expect(await adapterOn(await hubspot({ scopes: owners })).check()).toEqual(refused('crm.objects.owners.read'));
    const two = FAKE_HUBSPOT_SCOPES.filter((scope) => scope !== 'crm.objects.owners.read' && scope !== 'crm.objects.deals.write');
    expect(await adapterOn(await hubspot({ scopes: two })).check()).toEqual(refused('crm.objects.deals.write'));
    // A key without the right to change deal properties is refused at the field's creation, by the right's name.
    const noSchema = await hubspot({ scopes: FAKE_HUBSPOT_SCOPES.filter((scope) => scope !== 'crm.schemas.deals.write') });
    const crm = adapterOn(noSchema);
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [{ value: 'a_1', label: 'Northwind', hidden: false }] } }))
      .toEqual(refused('crm.schemas.deals.write'));
    expect(await crm.inspect()).toMatchObject({ ok: true, value: { partnerLink: 'missing', mayChangeModel: false } });
    // And at a deal's first write.
    const noWrite = await withPartner({ scopes: FAKE_HUBSPOT_SCOPES.filter((scope) => scope !== 'crm.objects.deals.write') });
    expect(await adapterOn(noWrite).createDeal({ name: 'Rollout', companyId: null, partnerCompanyId: FABRIKAM.id, stage: 'default:appointmentscheduled', amount: null }))
      .toEqual(refused('crm.objects.deals.write'));

    // Another 403 names the first right of those HubSpot lists (missing-scope.json); one that names none, no right.
    const { crm: other } = await replay({ [ACCOUNT]: real('account-details'), [`POST ${SEARCH}`]: real('missing-scope') });
    expect(await other().changedSince(null, 10)).toEqual(refused('crm.objects.contacts.read'));
    const { crm: bare } = await replay({ [ACCOUNT]: real('account-details'), [`POST ${SEARCH}`]: { status: 403, body: { status: 'error', message: 'No.' } } });
    expect(await bare().changedSince(null, 10)).toEqual({ ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED('HubSpot') });
  });

  it('sends the key only to the API host', async () => {
    const fake = await withPartner();
    const crm = adapterOn(fake, { allowPrivate: false });
    const refused = { ok: false, error: 'address', message: COPY.CRM_ADDRESS };
    const choice = { value: 'a_1', label: 'Northwind', hidden: false };
    const answers = [
      await crm.check(), await crm.inspect(), await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [choice] } }),
      await crm.choices!.list(), await crm.choices!.put([choice]), await crm.changedSince(null, 10), await crm.deal('5'), await crm.partnerDealIds(),
      await crm.dealsAt('475001948350'), await crm.findCompanies({ website: 'northwind.example', name: 'Northwind' }), await crm.searchCompanies('north'),
      await crm.createCompany({ name: 'Litware', website: 'litware.example' }),
      await crm.createDeal({ name: 'Rollout', companyId: null, partnerCompanyId: FABRIKAM.id, stage: 'default:appointmentscheduled', amount: null }),
      await crm.setPartner('5', null), await crm.trashDeal('5'), await crm.totals(QUERY),
    ];
    expect(answers).toEqual(answers.map(() => refused));
    expect(fake.seed.requests).toEqual([]);

    // HubSpot's own host is asked for by name and nothing else: here its name resolves to a local address, which is
    // refused before a byte is sent.
    const hosts: string[] = [];
    const resolve = async (host: string) => {
      hosts.push(host);
      return ['127.0.0.1'];
    };
    const own = createHubSpotAdapter({ key: 'k', partnerField: null, home: HOME, allowPrivate: false, resolve });
    expect(await own.check()).toEqual(refused);
    expect(hosts).toEqual(['api.hubapi.com']);
    // Another https host, one that looks like HubSpot's too, without allowPrivate: refused without a lookup.
    for (const apiUrl of ['https://api.hubapi.com.evil.example', 'https://api-eu1.hubapi.com', 'https://user@api.hubapi.com', 'http://api.hubapi.com']) {
      const other = createHubSpotAdapter({ key: 'k', partnerField: null, home: HOME, apiUrl, allowPrivate: false, resolve });
      expect({ apiUrl, out: await other.check() }).toEqual({ apiUrl, out: refused });
    }
    expect(hosts).toEqual(['api.hubapi.com']);
  });

  it('waits for a change to settle before it lists it', async () => {
    // Review Focus 1: HubSpot's search shows a change seconds late (live check), so a read lists only those a minute old.
    const fake = await withPartner();
    const at = Date.parse('2026-11-20T12:00:00.000Z');
    const iso = (ms: number) => new Date(ms).toISOString();
    await fake.seed.putDeal(aDeal('1', iso(at - 120_000)));
    await fake.seed.putDeal(aDeal('2', iso(at - 90_000)));
    await fake.seed.putDeal(aDeal('3', iso(at - 10_000)));
    let clock = at;
    const crm = adapterOn(fake, { now: () => clock });
    const ids = (out: CrmResult<{ deals: CrmDeal[]; next: CrmCursor | null }>) => {
      const { deals, next } = must(out);
      return { ids: deals.map((deal) => deal.id), next };
    };
    expect(ids(await crm.changedSince(null, 10))).toEqual({ ids: ['1', '2'], next: null });
    // The next page starts at the last deal it gave, never past a change too new to be sure of.
    expect(ids(await crm.changedSince(null, 1))).toEqual({ ids: ['1'], next: { updatedAt: iso(at - 120_000), id: '1' } });
    const cursor = { updatedAt: iso(at - 90_000), id: '2' };
    expect(ids(await crm.changedSince(cursor, 10))).toEqual({ ids: [], next: null });
    expect(searches(fake).every((r) => filtersOf(r).some((f) => f.propertyName === 'hs_lastmodifieddate' && f.operator === 'LT' && f.value === String(at - 60_000))))
      .toBe(true);
    // A read 61 seconds later finds it.
    clock = at + 61_000;
    expect(ids(await crm.changedSince(cursor, 10))).toEqual({ ids: ['3'], next: null });
  });

  it('pages deals of one millisecond by their numeric ids', async () => {
    // Review Focus 2: ids of different lengths in one millisecond, across a page edge, each once, in numeric order.
    const fake = await withPartner();
    const at = '2026-11-20T12:00:00.000Z';
    for (const id of ['11', '9', '12', '10']) await fake.seed.putDeal(aDeal(id, at));
    await fake.seed.putDeal(aDeal('8', '2026-11-20T12:00:01.000Z'));
    const crm = adapterOn(fake, { now: LATER });
    expect(await pagesOf(crm, null, 2)).toEqual([['9', '10'], ['11', '12'], ['8']]);
    expect((await pagesOf(crm, { updatedAt: at, id: '10' }, 2)).flat()).toEqual(['11', '12', '8']);
    expect((await pagesOf(crm, { updatedAt: at, id: '9' }, 10)).flat()).toEqual(['10', '11', '12', '8']);
    // One sort a search, by hs_object_id within the millisecond (two are refused: search-two-sorts.json).
    expect(searches(fake).every((r) => ((r.body as Json).sorts as unknown[]).length === 1)).toBe(true);
    expect(searches(fake).some((r) => filtersOf(r).some((f) => f.propertyName === 'hs_object_id' && f.operator === 'GT' && f.value === '10'))).toBe(true);
  });

  it('keeps the account’s own choices as they were when it puts Desk’s', async () => {
    // Review Focus 3: every choice of the account's own dropdown stays, its label, hidden flag and place.
    const fake = await hubspot();
    await fake.seed.accountField({ name: 'partner', label: 'Partner', type: 'select', choices: [ACME, OLD] });
    const crm = adapterOn(fake, { partnerField: 'partner' });
    const northwind: CrmChoice = { value: 'a_k3m9x2', label: 'Northwind', hidden: false };
    expect(await crm.choices!.put([northwind])).toEqual({ ok: true, value: { choices: [ACME, OLD, northwind], wrote: true } });
    const patches = () => fake.seed.requests.filter((r) => r.method === 'PATCH').map((r) => [r.path, r.body]);
    // The whole list, each with its place: HubSpot replaces the list, and moves a hidden choice sent without one (Ruling 10).
    expect(patches()).toEqual([['/crm/properties/2026-09/deals/partner', {
      options: [
        { label: 'Acme', value: 'x1', hidden: false, displayOrder: 0 }, { label: 'Old', value: 'x2', hidden: true, displayOrder: 1 },
        { label: 'Northwind', value: 'a_k3m9x2', hidden: false, displayOrder: 2 },
      ],
    }]]);
    // Nothing differs: read, and nothing written.
    expect(await crm.choices!.put([northwind])).toEqual({ ok: true, value: { choices: [ACME, OLD, northwind], wrote: false } });
    expect(patches()).toHaveLength(1);
    expect(await crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD, northwind] });
  });

  it('is caught up at a walk’s last page: the settle line, with the lowest id, from which a deal of that millisecond comes (Ruling 31)', async () => {
    const fake = await withPartner();
    const at = Date.parse('2026-11-20T12:00:00.000Z');
    const iso = (ms: number) => new Date(ms).toISOString();
    await fake.seed.putDeal(aDeal('7', iso(at - 3_600_000), { partnerCompanyIds: [] }));
    await fake.seed.putDeal(aDeal('8', iso(at - 3_000_000)));
    let clock = at;
    const crm = adapterOn(fake, { now: () => clock });
    const settle = iso(at - 60_000);
    // The walk's last page: every partner deal settled by then was given, so the next read starts there.
    expect(must(await crm.changedSince(null, 10, undefined, { partnersOnly: true }))).toMatchObject({
      deals: [expect.objectContaining({ id: '8' })], next: null, caughtUp: { updatedAt: settle, id: '0' },
    });
    // Not on a page with more, nor without partnersOnly.
    await fake.seed.putDeal(aDeal('9', iso(at - 2_000_000)));
    expect(must(await crm.changedSince(null, 1, undefined, { partnersOnly: true })).caughtUp).toBeUndefined();
    expect(must(await crm.changedSince(null, 10)).caughtUp).toBeUndefined();
    // From it, a deal changed at that very millisecond, a bigger id than any, comes (the cursor's id '0' is below every id).
    await fake.seed.putDeal(aDeal('549684958419', settle, { partnerCompanyIds: [] }));
    clock = at + 1;
    expect(must(await crm.changedSince({ updatedAt: settle, id: '0' }, 10)).deals.map((deal) => deal.id)).toEqual(['549684958419']);
  });

  it('says which currencies a deal may be in: the account’s, read once (Ruling 33)', async () => {
    const fake = await hubspot({ account: { additionalCurrencies: ['EUR'] } });
    const crm = adapterOn(fake);
    expect(await crm.takes!('EUR')).toEqual({ ok: true, value: true });
    expect(await crm.takes!('USD')).toEqual({ ok: true, value: true });
    expect(await crm.takes!('GBP')).toEqual({ ok: true, value: false });
    expect(fake.seed.requests.filter((r) => r.path === '/account-info/2026-09/details')).toHaveLength(1);
  });

  it('an empty page that says more is unavailable, never “nothing left”', async () => {
    // HubSpot's page has no deal Desk can read but says there is more: the read waits, and a walk isn't done.
    const fake = await withPartner();
    await fake.seed.putDeal(aDeal('1', '2026-11-20T12:00:00.000Z'));
    const crm = adapterOn(fake, { now: LATER });
    const empty = { total: 400, results: [], paging: { next: { after: '200', link: '?after=' } } };
    fake.seed.failNext(200, empty, { path: SEARCH });
    expect(await crm.changedSince({ updatedAt: '2026-11-20T12:00:00.000Z', id: '0' }, 10)).toEqual(unreachable);
    fake.seed.failNext(200, empty, { path: SEARCH });
    expect(await crm.changedSince(null, 10, undefined, { partnersOnly: true })).toEqual(unreachable);
  });

  it('stops a read at a 429 with what it is sure of', async () => {
    const fake = await withPartner();
    const at = '2026-11-20T12:00:00.000Z';
    for (const id of ['1', '2']) await fake.seed.putDeal(aDeal(id, at));
    await fake.seed.putDeal(aDeal('3', '2026-11-20T12:00:05.000Z'));
    const crm = adapterOn(fake, { now: LATER });
    const limited = real('search-429').body;
    // The rest of the cursor's millisecond read, the search after it refused: those, and where to go on.
    fake.seed.failNext(429, limited, { path: SEARCH, skip: 1 });
    expect(await crm.changedSince({ updatedAt: at, id: '1' }, 10)).toEqual({
      ok: true, value: { deals: [expect.objectContaining({ id: '2' })], next: { updatedAt: at, id: '2' } },
    });
    // Nothing sure: unavailable.
    fake.seed.failNext(429, limited, { path: SEARCH });
    expect(await crm.changedSince(null, 10)).toEqual(unreachable);
    fake.seed.failNext(429, limited, { path: SEARCH, skip: 1 });
    expect(await crm.changedSince({ updatedAt: at, id: '2' }, 10)).toEqual(unreachable);
    expect((await pagesOf(crm, { updatedAt: at, id: '2' }, 10)).flat()).toEqual(['3']);
  });

  it('takes the stage date from the history, and the close date in the account’s time zone', async () => {
    const routes = {
      'GET /crm/objects/2026-09/deals/549684958419': real('deal-with-history'),
      'POST /crm/objects/2026-09/companies/batch/read': real('companies-batch'),
    };
    const { crm, seen } = await replay({ ...routes, [ACCOUNT]: accountWith({ timeZone: 'Europe/Berlin' }) });
    const deal: CrmDeal = {
      id: '549684958419', name: 'Desk check deal one (test)',
      company: { id: '475001948350', name: 'Desk check Northwind (test)', website: 'desk-check-northwind.example' }, partnerCompanyIds: ['a_k3m9x2'],
      // The oldest of the newest entries with the deal's stage, which history lists newest first.
      stage: 'default:qualifiedtobuy', stageChangedAt: '2026-11-29T20:38:14.950Z', amount: { value: 12000, currency: 'USD' },
      // 2026-12-14T23:30:00Z is half past midnight in Berlin.
      closeDate: '2026-12-15', ownerName: '', updatedAt: '2026-11-29T20:38:15.445Z', deletedAt: null,
    };
    expect(await crm().deal('549684958419')).toEqual({ ok: true, value: deal });
    // The read the live check made: the properties, the stage's history, the companies.
    expect(Object.fromEntries(new URLSearchParams(seen.find((s) => s.call.startsWith('GET /crm/objects'))!.query))).toEqual({
      properties: 'dealname,pipeline,dealstage,amount,deal_currency_code,closedate,hubspot_owner_id,hs_lastmodifieddate,partnerstandard_desk_partner',
      propertiesWithHistory: 'dealstage', associations: 'companies',
    });
    // In the account's own US/Eastern, the same instant is still the 14th; a time zone HubSpot names as of old works.
    const eastern = await replay({ ...routes, [ACCOUNT]: real('account-details') });
    expect(await eastern.crm().deal('549684958419')).toEqual({ ok: true, value: { ...deal, closeDate: '2026-12-14' } });
  });
});

describe('the HubSpot adapter keeps what it can’t read', () => {
  it('puts no choice when the field holds one it can’t read: nothing written, unavailable', async () => {
    const field = { ...(real('create-property').body as Json) };
    const options = [{ label: 'Acme', value: 'x1', displayOrder: 0, hidden: false }, { label: 7, value: 'x2', displayOrder: 1, hidden: false }];
    const { crm, seen } = await replay({ 'GET /crm/properties/2026-09/deals/partner': { status: 200, body: { ...field, name: 'partner', options } } });
    expect(await crm({ partnerField: 'partner' }).choices!.put([{ value: 'a_1', label: 'Northwind', hidden: false }])).toEqual(unreachable);
    expect(seen.filter((s) => s.call.startsWith('PATCH'))).toEqual([]);
  });

  it('uses only the dropdown inspect names, never one HubSpot defines (Ruling 34)', async () => {
    const fake = await hubspot();
    await fake.seed.accountField({ name: 'partner', label: 'Partner', type: 'select', choices: [ACME] });
    await fake.seed.accountField({ name: 'deal_source', label: 'Source', type: 'select', choices: [OLD] });
    const crm = adapterOn(fake);
    for (const use of ['hs_partner_tech_win', 'deal_source']) {
      expect({ use, out: await crm.setUp({ partnerLink: true, lostStage: false, field: { use } }) }).toEqual({ use, out: { ...unreachable, error: 'invalid' } });
    }
    expect(must(await crm.inspect()).partnerLink).toBe('theirs');
    expect(must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } }))).toMatchObject({ partnerLink: 'present', partnerField: { name: 'partner' } });
  });
});

describe('the HubSpot adapter reads the real answers of HubSpot (live check 2026-11-29)', () => {
  it('reads a page: a search, a 207 of histories, the company ids as numbers, the companies', async () => {
    const { crm, seen } = await replay({
      [ACCOUNT]: real('account-details'),
      [`POST ${SEARCH}`]: real('search-changed'),
      'POST /crm/associations/2026-09/deals/companies/batch/read': real('associations'),
      'POST /crm/objects/2026-09/companies/batch/read': real('companies-batch'),
      'POST /crm/objects/2026-09/deals/batch/read': real('batch-history'),
    });
    const bare = { company: null, partnerCompanyIds: [], stage: 'default:appointmentscheduled', stageChangedAt: null, amount: null, closeDate: null, ownerName: '', deletedAt: null };
    expect(await crm({ now: LATER }).changedSince(null, 10)).toEqual({
      ok: true, value: {
        next: null, deals: [
          {
            id: '549684958419', name: 'Desk check deal one (test)',
            company: { id: '475001948350', name: 'Desk check Northwind (test)', website: 'desk-check-northwind.example' }, partnerCompanyIds: ['a_k3m9x2'],
            stage: 'default:qualifiedtobuy', stageChangedAt: '2026-11-29T20:38:14.950Z', amount: null, closeDate: null, ownerName: '',
            updatedAt: '2026-11-29T20:38:19.143Z', deletedAt: null,
          },
          { ...bare, id: '549656280290', name: 'Desk check lag 0 renamed (test)', updatedAt: '2026-11-29T20:38:36.068Z' },
          { ...bare, id: '549699634421', name: 'Desk check lag 1 renamed (test)', updatedAt: '2026-11-29T20:38:46.163Z' },
        ],
      },
    });
    // The history only for the deal that names a partner; no owner named, no owners read.
    expect(seen.find((s) => s.call === 'POST /crm/objects/2026-09/deals/batch/read')?.body).toEqual({
      properties: ['dealstage', 'pipeline'], propertiesWithHistory: ['dealstage'], inputs: [{ id: '549684958419' }],
    });
    expect(seen.filter((s) => s.call.startsWith('GET /crm/owners'))).toEqual([]);
  });

  it('takes a group and a field HubSpot has already (409) as there, and reads the field it made', async () => {
    const properties = real('properties');
    const made = real('create-property').body as Json;
    const withField = { ...properties, body: { results: [...((properties.body as Json).results as Json[]), made] } };
    const { crm, seen } = await replay({
      'GET /crm/properties/2026-09/deals': [properties, withField], 'GET /crm/pipelines/2026-09/deals': real('pipelines'),
      'POST /crm/properties/2026-09/deals/groups': real('group-exists'), 'POST /crm/properties/2026-09/deals': real('property-exists'),
    });
    const out = await crm().setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [{ value: 'a_k3m9x2', label: 'Desk check Northwind (test)', hidden: true }] } });
    expect(out).toMatchObject({ ok: true, value: { partnerLink: 'present', partnerField: { name: 'partnerstandard_desk_partner', label: 'Partner', ours: true } } });
    // As the live check sent them (create-group.json, create-property.json).
    expect(seen.filter((s) => s.call.startsWith('POST')).map((s) => s.body)).toEqual([sent('create-group'), sent('create-property')]);
    // Stages of the pipeline with their outcomes from the probability, text in HubSpot's answer.
    expect(out.ok && out.value.stages.map((s) => [s.value, s.outcome])).toEqual([
      ['default:appointmentscheduled', 'open'], ['default:qualifiedtobuy', 'open'], ['default:presentationscheduled', 'open'],
      ['default:decisionmakerboughtin', 'open'], ['default:contractsent', 'open'], ['default:closedwon', 'won'], ['default:closedlost', 'lost'],
    ]);
  });

  it('reads a cleared field as no partner, refuses what HubSpot refuses, and takes every delete as done', async () => {
    const { crm } = await replay({
      [ACCOUNT]: real('account-details'),
      'PATCH /crm/objects/2026-09/deals/549684958419': real('clear-partner'), 'GET /crm/objects/2026-09/deals/549684958419': real('get-deleted'),
      'PATCH /crm/objects/2026-09/deals/1': real('patch-missing'), 'DELETE /crm/objects/2026-09/deals/1': real('delete-missing'),
      'DELETE /crm/objects/2026-09/deals/549699634421': real('delete-again'), 'POST /crm/objects/2026-09/deals': real('invalid-choice'),
    });
    // Ruling 13: the value "" is no partner.
    expect(must(await crm().setPartner('549684958419', null))).toMatchObject({ id: '549684958419', partnerCompanyIds: [], stage: 'default:qualifiedtobuy' });
    expect(await crm().setPartner('1', 'a_k3m9x2')).toEqual({ ...unreachable, error: 'not_found' });
    // Ruling 12: 204 for a deal deleted already and for one never there.
    expect(await crm().trashDeal('549699634421')).toEqual({ ok: true, value: null });
    expect(await crm().trashDeal('1')).toEqual({ ok: true, value: null });
    expect(await crm().createDeal({ name: 'Desk check bad choice (test)', companyId: null, partnerCompanyId: 'not_a_choice', stage: 'default:appointmentscheduled', amount: null }))
      .toEqual({ ...unreachable, error: 'invalid' });
  });
});

describe('the HubSpot adapter, as it asks', () => {
  it('makes the field as Desk writes it: the group, then the dropdown with its choices in order, labels unique', async () => {
    const fake = await hubspot();
    const crm = adapterOn(fake);
    const choices = [
      { value: 'a_1', label: 'Northwind', hidden: false }, { value: 'a_2', label: 'Contoso', hidden: true }, { value: 'a_3', label: 'Northwind', hidden: false },
    ];
    expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices } })).toMatchObject({
      ok: true, value: { partnerLink: 'present', lostStage: true, mayChangeModel: true, partnerField: { name: 'partnerstandard_desk_partner', label: 'Partner', ours: true } },
    });
    expect(fake.seed.requests.filter((r) => r.method === 'POST').map((r) => [r.path, r.body])).toEqual([
      ['/crm/properties/2026-09/deals/groups', { name: 'partnerstandard_desk', label: 'PartnerStandard Desk', displayOrder: -1 }],
      ['/crm/properties/2026-09/deals', {
        name: 'partnerstandard_desk_partner', label: 'Partner', type: 'enumeration', fieldType: 'select', groupName: 'partnerstandard_desk',
        description: 'Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.',
        options: [{ label: 'Northwind', value: 'a_1', hidden: false, displayOrder: 0 }, { label: 'Contoso', value: 'a_2', hidden: true, displayOrder: 1 }],
      }],
    ]);
    // From then on the adapter uses it.
    expect(await crm.choices!.list()).toEqual({ ok: true, value: choices.slice(0, 2) });
    // The field in use there, setUp without a field changes nothing (Ruling 17); a second make writes nothing either.
    const before = fake.seed.requests.length;
    expect(await crm.setUp({ partnerLink: true, lostStage: false })).toMatchObject({ ok: true, value: { partnerLink: 'present' } });
    expect(await crm.setUp({ partnerLink: true, lostStage: true, field: { make: 'Partner', choices } })).toMatchObject({ ok: true, value: { partnerLink: 'present' } });
    expect(fake.seed.requests.slice(before).filter((r) => r.method !== 'GET')).toEqual([]);
  });

  it('creates a deal in its pipeline at its stage, the customer its primary company, and refuses a currency the account lacks', async () => {
    const fake = await withPartner({ account: { additionalCurrencies: [] } });
    await fake.seed.company(NORTHWIND);
    const crm = adapterOn(fake);
    const input = { name: 'Warehouse rollout', companyId: NORTHWIND.id, partnerCompanyId: FABRIKAM.id, stage: 'default:contractsent', amount: { value: 5000, currency: 'USD' } };
    const made = must(await crm.createDeal(input));
    expect(made).toMatchObject({ name: 'Warehouse rollout', company: NORTHWIND, partnerCompanyIds: [FABRIKAM.id], stage: 'default:contractsent', amount: { value: 5000, currency: 'USD' } });
    expect(fake.seed.lastChange(made.id)).toEqual({
      properties: {
        dealname: 'Warehouse rollout', pipeline: 'default', dealstage: 'contractsent', amount: '5000', deal_currency_code: 'USD',
        partnerstandard_desk_partner: FABRIKAM.id,
      },
      associations: [{ to: { id: NORTHWIND.id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 5 }] }],
    });
    // Ruling 11: a currency the account doesn't have is refused with its code, before anything is sent.
    const creates = () => fake.seed.requests.filter((r) => r.method === 'POST' && r.path === '/crm/objects/2026-09/deals').length;
    expect(await crm.createDeal({ ...input, amount: { value: 5000, currency: 'EUR' } })).toEqual({ ...unreachable, error: 'invalid', currency: 'EUR' });
    // A stage that names no pipeline is no stage of HubSpot's.
    expect(await crm.createDeal({ ...input, stage: 'NEW' })).toEqual({ ...unreachable, error: 'invalid' });
    expect(creates()).toBe(1);
    // HubSpot took the deal, reading it back fails: the deal as HubSpot answered it, so Desk can still undo it.
    fake.seed.failNext(503, undefined, { path: '/crm/objects/2026-09/deals/' });
    const unread = must(await crm.createDeal({ ...input, name: 'Unread' }));
    expect(unread).toMatchObject({ name: 'Unread', company: { id: NORTHWIND.id, name: '', website: '' }, partnerCompanyIds: [FABRIKAM.id], stage: 'default:contractsent' });
    expect(await crm.trashDeal(unread.id)).toEqual({ ok: true, value: null });

    // A deal whose currency is empty is in the account's own.
    const answer = real('deal-with-history');
    const body = answer.body as Json;
    const { crm: replayed } = await replay({
      [ACCOUNT]: real('account-details'), 'POST /crm/objects/2026-09/companies/batch/read': real('companies-batch'),
      'GET /crm/objects/2026-09/deals/549684958419': { ...answer, body: { ...body, properties: { ...(body.properties as Json), deal_currency_code: '' } } },
    });
    expect(await replayed().deal('549684958419')).toMatchObject({ ok: true, value: { amount: { value: 12000, currency: 'USD' } } });
  });

  it('clears the partner with an empty value, and moves a deal to the recycling bin with DELETE', async () => {
    const fake = await withPartner();
    await fake.seed.putDeal(aDeal('5', '2026-11-01T09:00:00.000Z'));
    const crm = adapterOn(fake, { now: LATER });
    expect(must(await crm.setPartner('5', null))).toMatchObject({ id: '5', partnerCompanyIds: [], company: NORTHWIND, ownerName: 'Ruth Meyer' });
    expect(fake.seed.lastChange('5')).toEqual({ properties: { partnerstandard_desk_partner: '' } });
    expect(must(await crm.partnerDealIds())).toEqual([]);
    expect(await crm.trashDeal('5')).toEqual({ ok: true, value: null });
    expect(await crm.trashDeal('5')).toEqual({ ok: true, value: null });
    expect(fake.seed.requests.filter((r) => r.method === 'DELETE').map((r) => r.path)).toEqual(['/crm/objects/2026-09/deals/5', '/crm/objects/2026-09/deals/5']);
    expect(await crm.deal('5')).toEqual({ ok: true, value: null });
  });

  it('reads the owners’ names from the owners list, the archived ones too, once a read', async () => {
    const fake = await withPartner();
    await fake.seed.putDeal(aDeal('1', '2026-11-01T09:00:00.000Z'));
    await fake.seed.putDeal(aDeal('2', '2026-11-01T10:00:00.000Z', { ownerName: 'Pat Morgan' }));
    await fake.seed.putDeal(aDeal('3', '2026-11-01T11:00:00.000Z', { ownerName: '' }));
    fake.seed.archiveOwner('Pat Morgan');
    const crm = adapterOn(fake, { now: LATER });
    const owners = () => fake.seed.requests.filter((r) => r.path === '/crm/owners/2026-09').map((r) => r.query);
    expect(must(await crm.changedSince(null, 10)).deals.map((d) => d.ownerName)).toEqual(['Ruth Meyer', 'Pat Morgan', '']);
    expect(owners()).toEqual([{ limit: '100' }, { limit: '100', archived: 'true' }]);
    // Every owner on the list: one read of it.
    expect(must(await crm.changedSince({ updatedAt: '2026-11-01T09:00:00.000Z', id: '0' }, 1)).deals.map((d) => d.ownerName)).toEqual(['Ruth Meyer']);
    expect(owners()).toHaveLength(3);
  });

  it('asks as the live check did: a company’s deals, partner deals by their ids, never HubSpot’s offset', async () => {
    const fake = await withPartner();
    for (let i = 1; i <= 250; i += 1) await fake.seed.putDeal(aDeal(String(i), '2026-11-01T09:00:00.000Z'));
    const crm = adapterOn(fake);
    const ids = must(await crm.partnerDealIds());
    expect(ids).toHaveLength(250);
    expect(new Set(ids).size).toBe(250);
    const field = { propertyName: 'partnerstandard_desk_partner', operator: 'HAS_PROPERTY' };
    expect(searches(fake).map((r) => r.body)).toEqual([
      { filterGroups: [{ filters: [field] }], sorts: [{ propertyName: 'hs_object_id', direction: 'ASCENDING' }], properties: ['partnerstandard_desk_partner'], limit: 200 },
      {
        filterGroups: [{ filters: [field, { propertyName: 'hs_object_id', operator: 'GT', value: '200' }] }],
        sorts: [{ propertyName: 'hs_object_id', direction: 'ASCENDING' }], properties: ['partnerstandard_desk_partner'], limit: 200,
      },
    ]);
    // Never part of the partner deals: a page that fails fails the list.
    fake.seed.failNext(503, undefined, { path: SEARCH, skip: 1 });
    expect(await crm.partnerDealIds()).toEqual(unreachable);
    const deals = must(await crm.dealsAt(NORTHWIND.id));
    expect(deals).toHaveLength(20);
    expect(deals[0]).toMatchObject({ partnerName: 'Fabrikam', company: NORTHWIND });
    expect(searches(fake).at(-1)!.body).toMatchObject({
      filterGroups: [{ filters: [{ propertyName: 'associations.company', operator: 'EQ', value: NORTHWIND.id }] }],
      sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'DESCENDING' }], limit: 20,
    });
  });

  it('finds companies by their domain and by the words of their name, as HubSpot searches', async () => {
    const fake = await hubspot();
    await fake.seed.company({ id: '1', name: 'Northwind Traders GmbH', website: 'northwind.example' });
    await fake.seed.company({ id: '2', name: 'Northwind Logistics', website: 'logistics.example' });
    await fake.seed.company({ id: '3', name: 'NorthwindTraders', website: '' });
    const crm = adapterOn(fake);
    expect(must(await crm.findCompanies({ website: '', name: 'Northwind Traders' })).map((c) => c.id).sort()).toEqual(['1', '3']);
    expect(must(await crm.findCompanies({ website: 'https://www.NORTHWIND.example/', name: '' }))).toEqual([{ id: '1', name: 'Northwind Traders GmbH', website: 'northwind.example' }]);
    expect(must(await crm.searchCompanies('TRADERS north')).map((c) => c.name)).toEqual(['Northwind Traders GmbH', 'NorthwindTraders']);
    const companySearches = searches(fake, '/crm/objects/2026-09/companies/search').map((r) => r.body);
    expect(companySearches).toEqual([
      { filterGroups: [{ filters: [{ propertyName: 'name', operator: 'CONTAINS_TOKEN', value: '*northwind*' }] }], properties: ['name', 'domain'], limit: 100 },
      { filterGroups: [{ filters: [{ propertyName: 'domain', operator: 'EQ', value: 'northwind.example' }] }], properties: ['name', 'domain'], limit: 100 },
      {
        filterGroups: [{ filters: [{ propertyName: 'name', operator: 'CONTAINS_TOKEN', value: '*traders*' }, { propertyName: 'name', operator: 'CONTAINS_TOKEN', value: '*north*' }] }],
        sorts: [{ propertyName: 'name', direction: 'ASCENDING' }], properties: ['name', 'domain'], limit: 100,
      },
    ]);
  });

  it('searches at most five times a second: 200 ms apart', async () => {
    const fake = await hubspot();
    const crm = adapterOn(fake);
    for (let i = 0; i < 4; i += 1) must(await crm.searchCompanies('north'));
    const times = searches(fake, '/crm/objects/2026-09/companies/search').map((r) => r.at);
    expect(times.slice(1).map((at, i) => at - times[i]!).every((gap) => gap >= 190)).toBe(true);
  });

  it('a key HubSpot refuses is auth, with the words for it, and never the key in an answer', async () => {
    const fake = await withPartner();
    const wrong = 'pd-wrong-key-7f3a9c';
    const crm = adapterOn(fake, { key: wrong });
    const refused = { ok: false, error: 'auth', message: COPY.CRM_KEY_REFUSED('HubSpot') };
    const choice = { value: 'a_1', label: 'Northwind', hidden: false };
    const answers = [
      await crm.check(), await crm.inspect(), await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [choice] } }),
      await crm.choices!.list(), await crm.choices!.put([choice]), await crm.changedSince(null, 10), await crm.deal('5'), await crm.partnerDealIds(),
      await crm.dealsAt(NORTHWIND.id), await crm.findCompanies({ website: 'northwind.example', name: 'Northwind' }), await crm.searchCompanies('north'),
      await crm.createCompany({ name: 'Litware', website: 'litware.example' }),
      await crm.createDeal({ name: 'Rollout', companyId: null, partnerCompanyId: FABRIKAM.id, stage: 'default:appointmentscheduled', amount: null }),
      await crm.setPartner('5', null), await crm.trashDeal('5'), await crm.totals(QUERY),
    ];
    expect(answers).toEqual(answers.map(() => refused));
    expect(JSON.stringify(answers)).not.toContain(wrong);
  });

  it('past its deadline asks HubSpot nothing', async () => {
    const fake = await withPartner();
    const crm = adapterOn(fake);
    const past = { until: 1_000, now: () => 1_001 };
    const choice = { value: 'a_1', label: 'Northwind', hidden: false };
    const answers = [
      await crm.check(past), await crm.inspect(past), await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [choice] } }, past),
      await crm.choices!.list(past), await crm.choices!.put([choice], past), await crm.changedSince(null, 10, past), await crm.deal('5', past),
      await crm.partnerDealIds(past), await crm.dealsAt(NORTHWIND.id, past), await crm.findCompanies({ website: 'northwind.example', name: 'Northwind' }, past),
      await crm.searchCompanies('north', past), await crm.createCompany({ name: 'Litware', website: 'litware.example' }, past),
      await crm.createDeal({ name: 'Rollout', companyId: null, partnerCompanyId: FABRIKAM.id, stage: 'default:appointmentscheduled', amount: null }, past),
      await crm.setPartner('5', null, past), await crm.trashDeal('5', past), await crm.totals(QUERY, past),
    ];
    expect(answers).toEqual(answers.map(() => unreachable));
    expect(fake.seed.requests).toEqual([]);
  });

  it('reads stage histories 50 deals at a time, and dates every deal of a longer page', async () => {
    const fake = await withPartner();
    const deals = Array.from({ length: 60 }, (_, i) => aDeal(String(i + 1), new Date(Date.parse('2026-11-01T09:00:00.000Z') + i * 1000).toISOString(), {
      stageChangedAt: new Date(Date.parse('2026-10-01T09:00:00.000Z') + i * 1000).toISOString(),
    }));
    for (const deal of deals) await fake.seed.putDeal(deal);
    const out = must(await adapterOn(fake, { now: LATER }).changedSince(null, 60));
    expect(out.deals.map((d) => [d.id, d.stageChangedAt])).toEqual(deals.map((d) => [d.id, d.stageChangedAt]));
    const reads = fake.seed.requests.filter((r) => r.path === '/crm/objects/2026-09/deals/batch/read').map((r) => ((r.body as Json).inputs as unknown[]).length);
    expect(reads).toEqual([50, 10]);
    // As HubSpot: a history read of more than 50 is refused.
    const refused = await fetch(`${fake.url}/crm/objects/2026-09/deals/batch/read`, {
      method: 'POST', headers: { authorization: `Bearer ${fake.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ properties: ['dealstage'], propertiesWithHistory: ['dealstage'], inputs: deals.slice(0, 51).map((d) => ({ id: d.id })) }),
    });
    expect(refused.status).toBe(400);
  });

  it('cuts every text it reads to 1,000 characters, and never reads an answer over 2 MB', async () => {
    const fake = await withPartner();
    const long = (c: string) => c.repeat(5_000);
    await fake.seed.putDeal(aDeal('1', '2026-11-01T09:00:00.000Z', {
      name: long('N'), company: { id: 'company-long', name: long('C'), website: 'long.example' }, ownerName: `${long('F')} ${long('L')}`,
    }));
    const [deal] = must(await adapterOn(fake, { now: LATER }).changedSince(null, 10)).deals;
    expect(deal!.name).toBe('N'.repeat(1_000));
    expect(deal!.company!.name).toBe('C'.repeat(1_000));
    expect(deal!.ownerName).toBe(`${'F'.repeat(1_000)} ${'L'.repeat(1_000)}`);

    const huge = { total: 1, results: [{ id: '1', properties: { dealname: 'N'.repeat(2_600_000), hs_lastmodifieddate: '2026-11-01T09:00:00.000Z' } }] };
    const { crm } = await replay({ [ACCOUNT]: real('account-details'), [`POST ${SEARCH}`]: { status: 200, body: huge } });
    expect(await crm({ now: LATER }).changedSince(null, 10)).toEqual(unreachable);
  });
});

describe('the HubSpot adapter adds up deals', () => {
  /** A deal made through HubSpot's API, with these properties as sent: its close date to the millisecond. */
  async function postDeal(fake: FakeHubSpot, properties: Json): Promise<void> {
    const res = await fetch(`${fake.url}/crm/objects/2026-09/deals`, {
      method: 'POST', headers: { authorization: `Bearer ${fake.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ properties: { dealname: 'Deal', pipeline: 'default', dealstage: 'closedwon', ...properties } }),
    });
    expect(res.status).toBe(201);
  }

  it('asks as the live check did and reads its answers (live check 2026-11-30)', async () => {
    const count = real('totals-undated');
    const { crm, seen } = await replay({
      [ACCOUNT]: real('account-details'),
      // In turn: the won deals of the range, the won ones with no close date, those closing after today, the open ones.
      [`POST ${SEARCH}`]: [real('totals-won-range'), count, count, real('totals-open')],
    });
    const open = ['appointmentscheduled', 'qualifiedtobuy', 'presentationscheduled', 'decisionmakerboughtin', 'contractsent'];
    const query: CrmTotalsQuery = {
      wonStages: [WON], openStages: open.map((stage) => `default:${stage}`), ranges: [{ key: 'live', from: '2026-10-01', to: '2026-11-30' }],
      today: '2026-11-30', currency: 'USD',
    };
    // The deal won this afternoon, whose close date HubSpot filled then (won-fills-close-date.json), is in today's range.
    expect(await crm().totals(query)).toEqual({
      ok: true, value: { won: { live: { deals: 2, value: 1300, otherCurrency: 0 } }, open: { deals: 1, value: 400, otherCurrency: 0 }, undated: 0 },
    });
    const stages = (values: string[]) => [{ propertyName: 'pipeline', operator: 'IN', values: ['default'] }, { propertyName: 'dealstage', operator: 'IN', values }];
    const byId = [{ propertyName: 'hs_object_id', direction: 'ASCENDING' }];
    expect(seen.filter((s) => s.call === `POST ${SEARCH}`).map((s) => s.body)).toEqual([
      // The range's days in the account's US/Eastern: 1 October starts at 04:00 UTC (summer time), 30 November ends at 05:00.
      {
        filterGroups: [{
          filters: [
            ...stages(['closedwon']), { propertyName: 'closedate', operator: 'GTE', value: '2026-10-01T04:00:00.000Z' },
            { propertyName: 'closedate', operator: 'LTE', value: '2026-12-01T04:59:59.999Z' },
          ],
        }],
        sorts: byId, properties: ['amount', 'deal_currency_code', 'closedate'], limit: 200,
      },
      // Counts only: the total, no deal.
      { filterGroups: [{ filters: [...stages(['closedwon']), { propertyName: 'closedate', operator: 'NOT_HAS_PROPERTY' }] }], properties: ['hs_object_id'], limit: 0 },
      { filterGroups: [{ filters: [...stages(['closedwon']), { propertyName: 'closedate', operator: 'GTE', value: '2026-12-01T05:00:00.000Z' }] }], properties: ['hs_object_id'], limit: 0 },
      { filterGroups: [{ filters: stages(open) }], sorts: byId, properties: ['amount', 'deal_currency_code'], limit: 200 },
    ]);
  });

  it('counts a won deal by its close day in the account’s time zone; one later than today is undated', async () => {
    const fake = await hubspot({ account: { timeZone: 'Europe/Berlin' } });
    const euros = (value: number) => ({ amount: String(value), deal_currency_code: 'EUR' });
    // Half past eleven on 30 September in Berlin: last quarter. Half past midnight on 1 October: this quarter.
    await postDeal(fake, { closedate: '2026-09-30T21:30:00.000Z', ...euros(100) });
    await postDeal(fake, { closedate: '2026-09-30T22:30:00.000Z', ...euros(200) });
    // The last millisecond of today in Berlin, and the first of tomorrow.
    await postDeal(fake, { closedate: '2026-11-30T22:59:59.999Z', ...euros(400) });
    await postDeal(fake, { closedate: '2026-11-30T23:00:00.000Z', ...euros(800) });
    // Half past midnight on New Year's Day in Berlin, still 2025 in UTC: this year.
    await postDeal(fake, { closedate: '2025-12-31T23:30:00.000Z', ...euros(1600) });
    expect(await adapterOn(fake).totals(QUERY)).toEqual({
      ok: true, value: {
        won: {
          'last-quarter': { deals: 1, value: 100, otherCurrency: 0 }, 'this-quarter': { deals: 2, value: 600, otherCurrency: 0 },
          'this-year': { deals: 4, value: 2300, otherCurrency: 0 },
        },
        open: NONE, undated: 1,
      },
    });
  });

  it('counts an empty currency as the account’s', async () => {
    const fake = await withPartner({ account: { companyCurrency: 'EUR', additionalCurrencies: ['USD'] } });
    const at = '2026-11-01T09:00:00.000Z';
    await fake.seed.putDeal(aDeal('1', at, { stage: WON, closeDate: '2026-10-15', amount: { value: 700, currency: '' } }));
    await fake.seed.putDeal(aDeal('2', at, { stage: OPEN[0], amount: { value: 300, currency: '' } }));
    await fake.seed.putDeal(aDeal('3', at, { stage: OPEN[1], amount: { value: 50, currency: 'USD' } }));
    const totals = must(await adapterOn(fake).totals({ ...QUERY, currency: 'eur' }));
    expect(totals.won['this-quarter']).toEqual({ deals: 1, value: 700, otherCurrency: 0 });
    expect(totals.open).toEqual({ deals: 2, value: 300, otherCurrency: 1 });

    // A deal HubSpot answers with no currency at all: in the account's too (here USD).
    const open = real('totals-open');
    const body = open.body as Json;
    const [record] = body.results as Json[];
    const bare = { ...open, body: { ...body, results: [{ ...record, properties: { ...(record!.properties as Json), deal_currency_code: null } }] } };
    const none = { status: 200, body: { total: 0, results: [] } };
    const { crm } = await replay({ [ACCOUNT]: real('account-details'), [`POST ${SEARCH}`]: [none, none, none, bare] });
    expect(must(await crm().totals({ ...QUERY, currency: 'USD' })).open).toEqual({ deals: 1, value: 400, otherCurrency: 0 });
  });

  it('refuses a day it can’t read, and searches for nothing', async () => {
    const fake = await withPartner();
    const crm = adapterOn(fake);
    const days = ['30.11.2026', '2026-02-30', '2026-13-01', '2026-12-32', '2026-12-00'];
    for (const query of [...days.map((today) => ({ ...QUERY, today })), { ...QUERY, ranges: [{ key: 'q', from: '2026-10-01', to: '2026-12' }] }]) {
      expect(await crm.totals(query)).toEqual({ ...unreachable, error: 'invalid' });
    }
    expect(searches(fake)).toEqual([]);
  });

  it('reads past a page of 200 by id, won deals counted into their ranges on every page', async () => {
    const fake = await withPartner();
    const at = '2026-11-01T09:00:00.000Z';
    // 250 won, by id 1001 to 1250, closing in turn before last quarter, in it and this quarter; every 50th in dollars.
    const closing = ['2026-05-01', '2026-08-15', '2026-11-15'];
    for (let i = 0; i < 250; i += 1) {
      await fake.seed.putDeal(aDeal(String(1001 + i), at, {
        stage: WON, closeDate: closing[i % 3]!, amount: i % 50 === 49 ? { value: 10, currency: 'USD' } : { value: 10, currency: 'EUR' },
      }));
    }
    // 450 open, by id 1 to 450, worth 1 to 450 euros: three pages.
    for (let i = 0; i < 450; i += 1) await fake.seed.putDeal(aDeal(String(1 + i), at, { stage: OPEN[i % 2], amount: { value: i + 1, currency: 'EUR' } }));
    expect(await adapterOn(fake).totals(QUERY)).toEqual({
      ok: true, value: {
        won: {
          'last-quarter': { deals: 83, value: 810, otherCurrency: 2 }, 'this-quarter': { deals: 83, value: 820, otherCurrency: 1 },
          'this-year': { deals: 250, value: 2450, otherCurrency: 5 },
        },
        open: { deals: 450, value: 101_475, otherCurrency: 0 }, undated: 0,
      },
    });
    // Each page a search from the last id of the one before; the counts in between in one search each.
    const after = (request: FakeHubSpotRequest) => filtersOf(request).find((f) => f.propertyName === 'hs_object_id')?.value ?? null;
    expect(searches(fake).map(after)).toEqual([null, '1200', null, null, null, '200', '400']);
    const [, wonNext, , , , openNext] = searches(fake);
    const stages = (values: string[]) => [{ propertyName: 'pipeline', operator: 'IN', values: ['default'] }, { propertyName: 'dealstage', operator: 'IN', values }];
    expect(filtersOf(wonNext!)).toEqual([
      ...stages(['closedwon']), { propertyName: 'closedate', operator: 'GTE', value: '2026-01-01T05:00:00.000Z' },
      { propertyName: 'closedate', operator: 'LTE', value: '2026-12-01T04:59:59.999Z' }, { propertyName: 'hs_object_id', operator: 'GT', value: '1200' },
    ]);
    expect(filtersOf(openNext!)).toEqual([...stages(['appointmentscheduled', 'qualifiedtobuy']), { propertyName: 'hs_object_id', operator: 'GT', value: '200' }]);
  });

  it('answers unavailable when a page that says more gives no later id', async () => {
    const page = (ids: number[]) => ({
      status: 200, body: {
        total: 250, results: ids.map((id) => ({ id: String(id), properties: { amount: '1', deal_currency_code: 'USD' } })),
        paging: { next: { after: '200' } },
      },
    });
    const first = page(Array.from({ length: 200 }, (_, i) => i + 1));
    // The same page again, and one with no deal: no way on.
    for (const next of [first, page([])]) {
      const { crm } = await replay({ [ACCOUNT]: real('account-details'), [`POST ${SEARCH}`]: [first, next] });
      expect(await crm().totals({ ...QUERY, wonStages: [] })).toEqual(unreachable);
    }
  });

  it('reads deals of one millisecond past the cap by their ids (Ruling L)', async () => {
    const fake = await withPartner({ searchCap: 5 });
    // Seven won on one close date (one millisecond in HubSpot), six with no close date made at one millisecond, and six
    // closing at one millisecond after today: more than a search finds, and no halving parts them.
    for (let i = 1; i <= 7; i += 1) {
      await fake.seed.putDeal(aDeal(`won-${i}`, '2026-11-01T09:00:00.000Z', { stage: WON, closeDate: '2026-10-15', amount: { value: 100 * i, currency: 'EUR' } }));
    }
    for (let i = 1; i <= 6; i += 1) await fake.seed.putDeal(aDeal(`undated-${i}`, '2026-10-01T09:00:00.000Z', { stage: WON, closeDate: null }));
    for (let i = 1; i <= 6; i += 1) await fake.seed.putDeal(aDeal(`later-${i}`, '2026-11-01T09:00:00.000Z', { stage: WON, closeDate: '2027-01-15' }));
    expect(await adapterOn(fake, { searchCap: 5 }).totals(QUERY)).toEqual({
      ok: true, value: {
        won: { 'last-quarter': NONE, 'this-quarter': { deals: 7, value: 2800, otherCurrency: 0 }, 'this-year': { deals: 7, value: 2800, otherCurrency: 0 } },
        open: NONE, undated: 12,
      },
    });
  });

  it('answers unavailable, never throws, when HubSpot gives a date no JavaScript date holds', async () => {
    // The open deals reach the cap; the first and the last of them, by creation date, close the window to halve: the
    // last a date out of reach.
    const full = { status: 200, body: { total: 5, results: [] } };
    const edge = (createdate: string) => ({ status: 200, body: { total: 5, results: [{ id: '1', properties: { createdate } }] } });
    const { crm } = await replay({ [ACCOUNT]: real('account-details'), [`POST ${SEARCH}`]: [full, edge('2026-11-01T09:00:00.000Z'), edge('99999999999999999')] });
    expect(await crm({ searchCap: 5 }).totals({ ...QUERY, wonStages: [] })).toEqual(unreachable);
  });

  it('a 429 mid-way answers unavailable, and the next read is whole', async () => {
    const fake = await withPartner();
    const at = '2026-11-01T09:00:00.000Z';
    await fake.seed.putDeal(aDeal('1', at, { stage: WON, closeDate: '2026-10-15' }));
    await fake.seed.putDeal(aDeal('2', at, { stage: OPEN[0] }));
    const whole = must(await adapterOn(fake).totals(QUERY));
    expect(whole).toEqual({
      won: { 'last-quarter': NONE, 'this-quarter': { deals: 1, value: 1000, otherCurrency: 0 }, 'this-year': { deals: 1, value: 1000, otherCurrency: 0 } },
      open: { deals: 1, value: 1000, otherCurrency: 0 }, undated: 0,
    });
    const reads = searches(fake).length;
    expect(reads).toBe(4);
    // Each search of the read refused in turn: never part of the totals.
    for (let skip = 0; skip < reads; skip += 1) {
      fake.seed.failNext(429, real('search-429').body, { path: SEARCH, skip });
      expect({ skip, out: await adapterOn(fake).totals(QUERY) }).toEqual({ skip, out: unreachable });
    }
    expect(await adapterOn(fake).totals(QUERY)).toEqual({ ok: true, value: whole });
  });

  it('splits a search past the result cap', async () => {
    const capped = await withPartner({ searchCap: 5 });
    const plain = await withPartner();
    const euros = (value: number) => ({ amount: { value, currency: 'EUR' } });
    const day = (date: string) => `${date}T09:00:00.000Z`;
    const deals: CrmDeal[] = [
      // Twelve won this year, each on its own day: four last quarter, four this quarter; two in dollars.
      ...['2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-07-10', '2026-08-10', '2026-09-10', '2026-09-30', '2026-10-01', '2026-10-20', '2026-11-10', '2026-11-30']
        .map((closeDate, i) => aDeal(`won-${i}`, day('2026-11-01'), {
          stage: WON, closeDate, ...(i % 5 === 4 ? { amount: { value: 1, currency: 'USD' } } : euros(100 * (i + 1))),
        })),
      // Six won with no close date, each made on its own day, and six closing after today: undated, more than a count finds.
      ...[1, 2, 3, 4, 5, 6].map((d) => aDeal(`undated-${d}`, day(`2026-10-0${d}`), { stage: WON, closeDate: null })),
      ...['2026-12-01', '2026-12-15', '2027-01-10', '2027-02-10', '2027-03-10', '2027-04-10']
        .map((closeDate, i) => aDeal(`later-${i}`, day('2026-11-01'), { stage: WON, closeDate })),
      // Six open, each made on its own day.
      ...[1, 2, 3, 4, 5, 6].map((d) => aDeal(`open-${d}`, day(`2026-11-0${d}`), { stage: OPEN[d % 2]!, ...euros(10 * d) })),
    ];
    for (const fake of [capped, plain]) for (const deal of deals) await fake.seed.putDeal(deal);
    const expected: CrmTotals = {
      won: {
        'last-quarter': { deals: 4, value: 2100, otherCurrency: 1 }, 'this-quarter': { deals: 4, value: 3200, otherCurrency: 1 },
        'this-year': { deals: 12, value: 6300, otherCurrency: 2 },
      },
      open: { deals: 6, value: 210, otherCurrency: 0 },
      undated: 12,
    };
    expect(await adapterOn(plain).totals(QUERY)).toEqual({ ok: true, value: expected });
    // Each search that reaches the cap is halved by its date window until it finds fewer: the same totals.
    expect(await adapterOn(capped, { searchCap: 5 }).totals(QUERY)).toEqual({ ok: true, value: expected });
    // An adapter that didn't split would add up only the first five deals a search finds.
    expect(must(await adapterOn(capped).totals(QUERY))).not.toEqual(expected);
  }, 30_000);
});
