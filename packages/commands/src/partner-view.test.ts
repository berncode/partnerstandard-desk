// The reads of the one view of a person at a partner (partner access, part 2): the menu, all shared deals, the shared
// business cases and the sent review summaries. Every refusal is tested as hard as every read: the person reads only
// their own company's things, only with the tick, and only while their link, their People row and the thing's own link
// stand.
import { describe, expect, it, vi } from 'vitest';
import { sharedDealsViewers, type MapChange, type PartnerAccess } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { MapStore, PartnerBookStore } from '@partner-desk/storage';
import type { Actor, PartnerPersonActor } from './actor';
import { createCase, openSharedCase, readSharedCase, shareCase, unshareCase, type ShareDeps } from './cases';
import { addDeal, changeDeal, ensureDealBook, setDealFlow } from './deals';
import { emailHash, revokeMapLinks, shareMap } from './map-links';
import { changeMap, startMap } from './maps';
import { readPartnerAccess, setPartnerAccess, turnOffPartnerAccess } from './partner-access';
import { openPartnerLink, requestNewPartnerLink, resolvePartnerSession, type PartnerRelinkDeps } from './partner-links';
import { listSentSummaries, listSharedCases, readPartnerView, readSharedDeals } from './partner-view';
import { changePartner, readPartners } from './partners';
import { acceptRegistration } from './registrations';
import { readCompanyFacts, saveCompanyFacts } from './programs';
import { openSharedSummary, readSentSummary, revokeSummary, shareSummary, type SummaryMail } from './review-links';
import { closeReview, openReview } from './reviews';
import { hashToken, newToken } from './share-tokens';
import { makeTestDeps } from './testing';

const NOW = '2026-11-27T09:30:00.000Z';
const TODAY = '2026-11-27';
const COMPANY = 'co_test000001';
const owner: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const agent: Actor = { kind: 'agent', userId: 'u_anna', displayName: 'Anna', agentName: 'Claude', level: 'propose', via: { kind: 'app', clientId: 'c_1' } };
const ALL = ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'] as const;
const DAY_MS = 86_400_000;

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

const personActor = (personId: string, linkId: string, accountId: string, access: readonly string[]): PartnerPersonActor => ({
  kind: 'partnerPerson', userId: 'u_anna', linkId, companyId: COMPANY, accountId, personId, access: access as PartnerPersonActor['access'], name: '',
});

/**
 * Anna's company (Europe/Berlin, EUR): Litware Group (reseller p_res001 signed, referral p_ref001 not; Lena Ortiz the seller,
 * Ben Kim the contact) and Fabrikam (reseller p_fab001 signed; Sara Diaz). Links: Ben all four, Lena Register deals, Sara
 * all four. Deals: Northwind (p_res001), Contoso Retail (p_ref001, won), Tailspin (p_fab001). Registrations: Ben's Wingtip
 * (declined), Lena's Fourth Coffee (waiting), Sara's Tailspin Toys. A MAP for p_res001 and p_fab001, each with its partner
 * person (Lena; Sara) and our Ben Ito, a plan link for each, and a held review whose summary went out (Litware's
 * without the scorecard). Cases: p_res001 one shared and one never shared, p_fab001 one shared.
 */
async function setup(opts: { sendLitware?: boolean } = {}) {
  const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
  deps.clock = () => NOW;
  await deps.companies.rename('u_anna', 'Contoso');
  value(await readPartners(deps, owner, { companyId: COMPANY }));
  const add = async (entity: string, values: Record<string, unknown>) =>
    value(await changePartner(deps, owner, { companyId: COMPANY, change: { kind: 'add', entity, values } as never }));
  await add('account', { id: 'a_lit001', company: 'Litware Group' });
  await add('account', { id: 'a_fab001', company: 'Fabrikam' });
  await add('person', { id: 'e_lena01', accountId: 'a_lit001', name: 'Lena Ortiz', role: 'seller', email: 'lena.ortiz@example.com' });
  await add('person', { id: 'e_benk01', accountId: 'a_lit001', name: 'Ben Kim', role: 'contact', email: 'ben.kim@example.com' });
  await add('person', { id: 'e_sara01', accountId: 'a_fab001', name: 'Sara Diaz', role: 'seller', email: 'sara.diaz@example.com' });
  await add('partner', { id: 'p_res001', accountId: 'a_lit001', partnerType: 'reseller' });
  await add('partner', { id: 'p_ref001', accountId: 'a_lit001', partnerType: 'referral' });
  await add('partner', { id: 'p_fab001', accountId: 'a_fab001', partnerType: 'reseller' });
  const partners = (await deps.directory.partnerBook(COMPANY))!;

  // The MAPs, before the signing as a MAP usually is, then the signing.
  const mapChange = async (mapId: string, c: MapChange) => value(await changeMap(deps, owner, { mapId, change: c })).entityId!;
  const person = (mapId: string, side: 'us' | 'partner', name: string, email: string) =>
    mapChange(mapId, { kind: 'add', entity: 'person', values: { side, name, title: '', email, role: 'other' } });
  const litMap = value(await startMap(deps, owner, { companyId: COMPANY, partnerId: 'p_res001' })).mapId;
  const fabMap = value(await startMap(deps, owner, { companyId: COMPANY, partnerId: 'p_fab001' })).mapId;
  const lenaInMap = await person(litMap, 'partner', 'Lena Ortiz', 'lena.ortiz@example.com');
  const benItoInLit = await person(litMap, 'us', 'Ben Ito', 'ben.ito@example.com');
  const saraInMap = await person(fabMap, 'partner', 'Sara Diaz', 'sara.diaz@example.com');
  const benItoInFab = await person(fabMap, 'us', 'Ben Ito', 'ben.ito@example.com');
  for (const partnerId of ['p_res001', 'p_fab001']) {
    value(await changePartner(deps, owner, { companyId: COMPANY, change: { kind: 'markSigned', partnerId, signedDate: '2026-10-01' } }));
  }
  for (const [mapId, personId] of [[litMap, lenaInMap], [litMap, benItoInLit], [fabMap, saraInMap], [fabMap, benItoInFab]] as const) {
    value(await shareMap(deps, owner, { mapId, personId }));
  }

  // Company facts with the currency, then the deals and the registrations.
  const facts = value(await readCompanyFacts(deps, owner, { companyId: COMPANY }));
  value(await saveCompanyFacts(deps, owner, {
    companyId: COMPANY, facts: { ...facts.value, currency: 'EUR' }, base: facts.value, expectedUpdatedAt: facts.value.updatedAt || null,
  }));
  const deal = async (values: Record<string, unknown>) => value(await addDeal(deps, owner, { companyId: COMPANY, values })).entityId;
  const northwind = await deal({
    partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', value: 12000, status: 'open', broughtBy: 'partner',
    ourOwner: 'Anna', partnerOwnerId: 'e_lena01', nextStep: 'Demo on Friday',
  });
  const contosoRetail = await deal({
    partnerId: 'p_ref001', customer: 'Contoso Retail', status: 'won', closedOn: '2026-11-10', broughtBy: 'us', partnerOwnerId: null,
  });
  await deal({ partnerId: 'p_fab001', customer: 'Tailspin', status: 'open', broughtBy: 'partner' });
  const dealsFile = (await deps.directory.dealBook(COMPANY))!;
  const register = async (partnerId: string, registeredById: string, customer: string, website: string, at: string) => {
    const out = await deps.dealBooks.apply({ fileId: dealsFile.fileId }, {
      kind: 'register', registeredOn: at.slice(0, 10), answerHours: 48,
      values: { partnerId, registeredById, customer, customerWebsite: website, workDone: 'Calls with their IT lead.' },
    }, { now: at, actor: 'Test' });
    if (!out.ok || out.entityId === null) throw new Error(`setup ${JSON.stringify(out)}`);
    return out;
  };
  const wingtip = await register('p_res001', 'e_benk01', 'Wingtip', 'wingtip.example', '2026-11-20T08:00:00.000Z');
  const declined = await deps.dealBooks.apply({ fileId: dealsFile.fileId }, {
    kind: 'decline', id: wingtip.entityId!, expectedUpdatedAt: wingtip.snapshot.value.registrations.find((r) => r.id === wingtip.entityId)!.updatedAt,
    today: '2026-11-21', reason: 'known', note: 'We sell to them already.',
  }, { now: '2026-11-21T08:00:00.000Z', actor: 'Anna' });
  if (!declined.ok) throw new Error('setup decline');
  const fourthCoffee = await register('p_res001', 'e_lena01', 'Fourth Coffee', 'fourthcoffee.example', '2026-11-24T08:00:00.000Z');
  await register('p_fab001', 'e_sara01', 'Tailspin Toys', 'tailspintoys.example', '2026-11-25T08:00:00.000Z');

  // The reviews: held today, and the summary sent to the partner person (Litware's without the scorecard).
  const hold = async (mapId: string) => {
    const reviewId = value(await openReview(deps, owner, { mapId })).review!.id;
    value(await closeReview(deps, owner, { mapId, reviewId, heldOn: TODAY }));
    return reviewId;
  };
  const litReview = await hold(litMap);
  const fabReview = await hold(fabMap);
  const send = async (mapId: string, reviewId: string, personId: string, includeScorecard: boolean) => {
    let token = '';
    const mail: SummaryMail = async (summary, t) => {
      token = t;
      return summary.to.map((to) => to.personId);
    };
    value(await shareSummary(deps, owner, { mapId, reviewId, personIds: [personId], includeScorecard }, mail));
    return token;
  };
  const litSummaryToken = opts.sendLitware === false ? '' : await send(litMap, litReview, lenaInMap, false);
  const fabSummaryToken = await send(fabMap, fabReview, saraInMap, false);

  // The business cases.
  const litShared = value(await createCase(deps, owner, { companyId: COMPANY, partnerId: 'p_res001' })).caseId;
  const litNever = value(await createCase(deps, owner, { companyId: COMPANY, partnerId: 'p_res001' })).caseId;
  const fabShared = value(await createCase(deps, owner, { companyId: COMPANY, partnerId: 'p_fab001' })).caseId;
  const litCaseToken = value(await shareCase(deps, owner, { caseId: litShared })).token;
  const fabCaseToken = value(await shareCase(deps, owner, { caseId: fabShared })).token;

  // The personal links.
  const link = async (id: string, accountId: string, personId: string, email: string, access: readonly string[]) => {
    await deps.partnerLinks.create({
      id, ownerUserId: 'u_anna', companyId: COMPANY, accountId, personId, emailHash: emailHash(email),
      access: [...access] as PartnerAccess[], createdAt: NOW, issuedAt: NOW, tokenHash: hashToken(newToken()),
    });
  };
  await link('pl_ben0000000000001', 'a_lit001', 'e_benk01', 'ben.kim@example.com', ALL);
  await link('pl_lena000000000001', 'a_lit001', 'e_lena01', 'lena.ortiz@example.com', ['registerDeals']);
  await link('pl_sara000000000001', 'a_fab001', 'e_sara01', 'sara.diaz@example.com', ALL);
  const ben = personActor('e_benk01', 'pl_ben0000000000001', 'a_lit001', ALL);
  const lena = personActor('e_lena01', 'pl_lena000000000001', 'a_lit001', ['registerDeals']);
  const sara = personActor('e_sara01', 'pl_sara000000000001', 'a_fab001', ALL);

  const log = vi.fn();
  const share: ShareDeps = {
    shareLinks: deps.shareLinks, reviewLinks: deps.reviewLinks, directory: deps.directory, companies: deps.companies,
    casesFor: async (userId) => (userId === 'u_anna' ? deps.cases : null),
    partnerBooksFor: async (userId): Promise<PartnerBookStore | null> => (userId === 'u_anna' ? deps.partnerBooks : null),
    mapsFor: async (userId): Promise<MapStore | null> => (userId === 'u_anna' ? deps.maps : null),
    ownerName: async (userId) => (userId === 'u_anna' ? 'Anna' : null),
    log,
  };
  deps.events.events.length = 0;
  return {
    deps, share, ben, lena, sara, partners, dealsFile, send,
    ids: {
      litMap, fabMap, lenaInMap, benItoInLit, saraInMap, litReview, fabReview, litShared, litNever, fabShared,
      northwind, contosoRetail, fourthCoffee: fourthCoffee.entityId!, wingtip: wingtip.entityId!,
    },
    tokens: { litSummaryToken, fabSummaryToken, litCaseToken, fabCaseToken },
  };
}
type World = Awaited<ReturnType<typeof setup>>;

/** The Partners file changed in the store, as a hand edit does: the sweep does not run. */
async function editPartners(w: World, change: Record<string, unknown>) {
  const out = await w.deps.partnerBooks.apply({ fileId: w.partners.fileId }, change as never, { now: NOW, actor: 'Hand' });
  if (!out.ok) throw new Error(`edit ${JSON.stringify(out)}`);
}

/** Every command of the view, as `actor` runs it, with the ids of Litware's case and summary. */
function everyCommand(w: World, actor: Actor) {
  return {
    readPartnerView: () => readPartnerView(w.deps, actor, {}),
    readSharedDeals: () => readSharedDeals(w.deps, actor, {}),
    listSharedCases: () => listSharedCases(w.deps, actor, {}),
    listSentSummaries: () => listSentSummaries(w.deps, actor, {}),
    readSharedCase: () => readSharedCase(w.deps, actor, { caseId: w.ids.litShared }, w.share),
    readSentSummary: () => readSentSummary(w.deps, actor, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share),
  };
}

async function expectAllForbidden(w: World, actor: Actor) {
  for (const [name, run] of Object.entries(everyCommand(w, actor))) {
    expect(await run(), name).toMatchObject({ ok: false, error: 'forbidden' });
  }
}

const CASE_GONE = { ok: false, error: 'not_found', message: COPY.PARTNER_CASE_GONE };
const SUMMARY_GONE = { ok: false, error: 'not_found', message: COPY.PARTNER_SUMMARY_GONE };
const UNAVAILABLE = { ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE };

describe('readPartnerView', () => {
  it('the menu from the ticks and the plan links', async () => {
    const w = await setup();
    const forBen = value(await readPartnerView(w.deps, w.ben, {}));
    expect(forBen).toMatchObject({ personName: 'Ben Kim', kinds: ['deals', 'cases', 'reviews'], plans: [], access: [...ALL] });
    const forLena = value(await readPartnerView(w.deps, w.lena, {}));
    expect(forLena).toStrictEqual({
      personName: 'Lena Ortiz', partnerName: 'Litware Group', kinds: ['deals', 'plan'], access: ['registerDeals'],
      plans: [{ mapId: w.ids.litMap, partnerId: 'p_res001', partnerType: 'reseller' }],
      partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller' }, { partnerId: 'p_ref001', partnerType: 'referral' }],
      now: NOW,
    });
    expect(w.deps.events.events).toEqual([]);
  });

  it('takes the plan out when Lena’s plan link is revoked', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    expect(value(await readPartnerView(w.deps, w.lena, {}))).toMatchObject({ kinds: ['deals'], plans: [] });
  });

  it('keeps a plan link that is idle, 91 days made and never used (owner, 2026-11-27)', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    await w.deps.mapLinks.create({
      id: 'ml_idle000000000001', mapId: w.ids.litMap, ownerUserId: 'u_anna', personId: w.ids.lenaInMap, side: 'partner',
      emailHash: emailHash('lena.ortiz@example.com'), createdAt: new Date(Date.parse(NOW) - 91 * DAY_MS).toISOString(), tokenHash: hashToken(newToken()),
    });
    expect(value(await readPartnerView(w.deps, w.lena, {}))).toMatchObject({
      kinds: ['deals', 'plan'], plans: [{ mapId: w.ids.litMap, partnerId: 'p_res001', partnerType: 'reseller' }],
    });
  });

  it('shows only the plan to Lena without a tick', async () => {
    const w = await setup();
    value(await setPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', access: [] }));
    expect(value(await readPartnerView(w.deps, w.lena, {}))).toMatchObject({ kinds: ['plan'], access: [] });
  });

  it('an our-side plan link is not the person’s', async () => {
    const w = await setup();
    // Ben Ito, our side, given Ben Kim's personal address in the MAP, and a link for it.
    value(await changeMap(w.deps, owner, {
      mapId: w.ids.litMap, change: { kind: 'update', entity: 'person', id: w.ids.benItoInLit, patch: { email: 'ben.kim@example.com' } },
    }));
    const shared = value(await shareMap(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.benItoInLit }));
    expect(shared.side).toBe('us');
    expect(value(await readPartnerView(w.deps, w.ben, {}))).toMatchObject({ kinds: ['deals', 'cases', 'reviews'], plans: [] });
  });

  it('does not count a plan link of another owner, or one for another address', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    const base = { mapId: w.ids.litMap, personId: w.ids.lenaInMap, side: 'partner' as const, createdAt: NOW };
    await w.deps.mapLinks.create({ ...base, id: 'ml_bert00000000001', ownerUserId: 'u_bert', emailHash: emailHash('lena.ortiz@example.com'), tokenHash: hashToken(newToken()) });
    await w.deps.mapLinks.create({ ...base, id: 'ml_else00000000001', ownerUserId: 'u_anna', emailHash: emailHash('lena@example.com'), tokenHash: hashToken(newToken()) });
    expect(value(await readPartnerView(w.deps, w.lena, {}))).toMatchObject({ kinds: ['deals'], plans: [] });
  });

  it('refuses any input, an owner, an agent and a plan link holder', async () => {
    const w = await setup();
    expect(await readPartnerView(w.deps, w.ben, { companyId: COMPANY })).toMatchObject({ ok: false, error: 'invalid' });
    const planLink: Actor = { kind: 'link', userId: 'u_anna', linkId: 'ml_1', mapId: w.ids.litMap, personId: w.ids.lenaInMap, side: 'partner', name: 'Lena' };
    for (const actor of [owner, agent, planLink]) await expectAllForbidden(w, actor);
  });
});

describe('readSharedDeals', () => {
  it('Ben sees every deal and every registration of Litware', async () => {
    const w = await setup();
    const r = value(await readSharedDeals(w.deps, w.ben, {}));
    expect(r.deals.map((d) => d.customer)).toEqual(['Northwind', 'Contoso Retail']);
    expect(r.deals[0]).toStrictEqual({
      id: w.ids.northwind, partnerId: 'p_res001', customer: 'Northwind', name: '', value: 12000, status: 'open', stage: 'registered', closedOn: null, broughtBy: 'partner',
      ourOwner: 'Anna', partnerOwnerName: 'Lena Ortiz', nextStep: 'Demo on Friday', mayChangeNextStep: false, lead: null,
    });
    expect(r.deals[1]).toMatchObject({ customer: 'Contoso Retail', status: 'won', stage: null, closedOn: '2026-11-10', broughtBy: 'us', partnerOwnerName: null });
    expect(r.registrations.map((x) => [x.customer, x.registeredByName, x.state])).toEqual([
      ['Fourth Coffee', 'Lena Ortiz', 'waiting'], ['Wingtip', 'Ben Kim', 'declined'],
    ]);
    expect(r.registrations[1]).toMatchObject({ reason: 'known', note: 'We sell to them already.' });
    for (const row of r.registrations) {
      expect(Object.keys(row).sort()).toEqual([
        'answerBy', 'customer', 'customerWebsite', 'deal', 'extended', 'id', 'name', 'note', 'partnerId', 'protectedUntil', 'reason', 'registeredByName',
        'registeredOn', 'state', 'value',
      ].sort());
    }
    expect(r).toMatchObject({
      partnerName: 'Litware Group', currency: 'EUR', timeZone: 'Europe/Berlin', now: NOW,
      partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller' }, { partnerId: 'p_ref001', partnerType: 'referral' }],
    });
    expect(Object.keys(r).sort()).toEqual(['crm', 'currency', 'deals', 'flows', 'now', 'partnerName', 'partnerTypes', 'registrations', 'timeZone']);
    expect(r.crm).toBeNull();
    expect(r.flows).toEqual([]);
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/@|updatedBy|updatedAt|dealId|partnerOwnerId|registeredById|workDone|e_lena01|e_benk01|Test/);
    expect(w.deps.events.events).toEqual([]);
  });

  it('the person’s own waiting row carries its stamp, for Withdraw, only with Register deals; no other row does (ruling F3)', async () => {
    const w = await setup();
    const mine = await w.deps.dealBooks.apply({ fileId: w.dealsFile.fileId }, {
      kind: 'register', registeredOn: '2026-11-26', answerHours: 48,
      values: { partnerId: 'p_res001', registeredById: 'e_benk01', customer: 'Alpine Ski', customerWebsite: 'alpineski.example', workDone: 'A call.' },
    }, { now: '2026-11-26T08:00:00.000Z', actor: 'Test' });
    if (!mine.ok) throw new Error('register');
    const rows = value(await readSharedDeals(w.deps, w.ben, {})).registrations;
    // Ben's waiting row has its stamp; Lena's waiting row and Ben's answered one have no stamp at all.
    expect(rows.map((r) => [r.customer, r.updatedAt])).toEqual([
      ['Alpine Ski', '2026-11-26T08:00:00.000Z'], ['Fourth Coffee', undefined], ['Wingtip', undefined],
    ]);
    expect(rows.filter((r) => 'updatedAt' in r).map((r) => r.customer)).toEqual(['Alpine Ski']);
    // Without Register deals, Withdraw can't be done: no stamp, on the link row or in the session.
    value(await setPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01', access: ['sharedDeals'] }));
    const seeOnly = value(await readSharedDeals(w.deps, { ...w.ben, access: ['sharedDeals'] }, {}));
    expect(seeOnly.registrations.filter((r) => 'updatedAt' in r)).toEqual([]);
  });

  it('says which CRM the deals come from and when it was last read, and nothing else of the connection', async () => {
    const w = await setup();
    const saved = await w.deps.crmConnections.save({ userId: 'u_anna', companyId: COMPANY, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-secret-1234' });
    expect(value(await readSharedDeals(w.deps, w.ben, {})).crm).toStrictEqual({ kind: 'twenty', lastReadAt: null });
    await w.deps.crmConnections.markRead(saved.id, { cursor: null, at: '2026-11-27T09:00:00.000Z', full: false });
    const r = value(await readSharedDeals(w.deps, w.ben, {}));
    expect(r.crm).toStrictEqual({ kind: 'twenty', lastReadAt: '2026-11-27T09:00:00.000Z' });
    // A refused key keeps the last read time, so the partner still reads how old the list is.
    await w.deps.crmConnections.markNeedsKey(saved.id);
    expect(value(await readSharedDeals(w.deps, w.ben, {})).crm).toStrictEqual({ kind: 'twenty', lastReadAt: '2026-11-27T09:00:00.000Z' });
    expect(JSON.stringify(r)).not.toMatch(/crm\.example|k-secret|1234|cursor/);
    // Disconnected: the partner reads the list as without a CRM.
    await w.deps.crmConnections.disconnect(saved.id);
    expect(value(await readSharedDeals(w.deps, w.ben, {})).crm).toBeNull();
  });

  it('a deal shows its stage as it moves, and an accepted registration in the company’s list shows no next step', async () => {
    const w = await setup();
    const book = (await w.deps.dealBooks.read({ fileId: w.dealsFile.fileId }));
    if (!book.ok) throw new Error('book');
    const row = book.snapshot.value.registrations.find((x) => x.customer === 'Fourth Coffee')!;
    const accepted = value(await acceptRegistration(w.deps, owner, { companyId: COMPANY, id: row.id, expectedUpdatedAt: row.updatedAt }));
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { stage: 'demo' } }));
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: accepted.dealId, patch: { stage: 'negotiation', nextStep: 'Send the terms' } }));
    const r = value(await readSharedDeals(w.deps, w.ben, {}));
    expect(r.deals.find((d) => d.customer === 'Northwind')).toMatchObject({ stage: 'demo' });
    expect(r.deals.find((d) => d.customer === 'Fourth Coffee')).toMatchObject({ stage: 'negotiation', nextStep: 'Send the terms' });
    // No Change in the company's list either: the deal's own row above has it (plan decision 10).
    expect(r.registrations.find((x) => x.customer === 'Fourth Coffee')!.deal)
      .toStrictEqual({ id: accepted.dealId, status: 'open', stage: 'negotiation', closedOn: null, nextStep: null, mayChangeNextStep: false });
    expect(JSON.stringify(r)).not.toMatch(/stageSince|updatedBy/);
  });

  it('a partner’s owner of another company reads as no name, and so does a registrant gone from People', async () => {
    const w = await setup();
    const out = await w.deps.dealBooks.apply({ fileId: w.dealsFile.fileId }, { kind: 'update', id: w.ids.northwind, patch: { partnerOwnerId: 'e_sara01' } }, { now: NOW, actor: 'Hand' });
    expect(out.ok).toBe(true);
    expect(value(await readSharedDeals(w.deps, w.ben, {})).deals[0]).toMatchObject({ customer: 'Northwind', partnerOwnerName: null });

    const gone = await setup();
    await editPartners(gone, { kind: 'delete', entity: 'person', id: 'e_lena01' });
    const r = value(await readSharedDeals(gone.deps, gone.ben, {}));
    expect(r.registrations.find((x) => x.customer === 'Fourth Coffee')).toMatchObject({ registeredByName: null });
    expect(r.deals[0]).toMatchObject({ customer: 'Northwind', partnerOwnerName: null });
  });

  it('Ben reads each of his company’s agreements and each open deal’s lead, field by field', async () => {
    const w = await setup();
    value(await setDealFlow(w.deps, owner, { companyId: COMPANY, partnerId: 'p_res001', leads: { registered: 'partner', first_call: null, demo: 'together', negotiation: null }, expectedUpdatedAt: null }));
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { stage: 'demo' } }));
    w.deps.events.events.length = 0;
    const r = value(await readSharedDeals(w.deps, w.ben, {}));
    expect(r.flows).toStrictEqual([{ partnerId: 'p_res001', leads: { registered: 'partner', first_call: null, demo: 'together', negotiation: null } }]);
    expect(r.deals.find((d) => d.customer === 'Northwind')!.lead).toStrictEqual({ lead: 'together', changed: false });
    expect(r.deals.find((d) => d.customer === 'Contoso Retail')!.lead).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/updatedAt|updatedBy|df_|Test/);
    expect(w.deps.events.events).toEqual([]);

    // A deal handled differently says so, as the company's row does.
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { lead: 'us' } }));
    w.deps.events.events.length = 0;
    const again = value(await readSharedDeals(w.deps, w.ben, {}));
    expect(again.deals.find((d) => d.customer === 'Northwind')!.lead).toStrictEqual({ lead: 'us', changed: true });
    expect(w.deps.events.events).toEqual([]);
  });

  it('Fabrikam’s agreement never shows to Ben, and Litware’s never to Sara', async () => {
    const w = await setup();
    const leads = { registered: 'us', first_call: 'us', demo: 'us', negotiation: 'us' } as const;
    value(await setDealFlow(w.deps, owner, { companyId: COMPANY, partnerId: 'p_fab001', leads, expectedUpdatedAt: null }));
    value(await setDealFlow(w.deps, owner, { companyId: COMPANY, partnerId: 'p_res001', leads: { ...leads, demo: 'together' }, expectedUpdatedAt: null }));
    expect(value(await readSharedDeals(w.deps, w.ben, {})).flows.map((f) => f.partnerId)).toEqual(['p_res001']);
    const forSara = value(await readSharedDeals(w.deps, w.sara, {}));
    expect(forSara.flows).toStrictEqual([{ partnerId: 'p_fab001', leads }]);
    expect(forSara.deals.find((d) => d.customer === 'Tailspin')!.lead).toStrictEqual({ lead: 'us', changed: false });
  });

  it('none, or four empty: no entry, and a deal with nothing set shows no lead', async () => {
    const w = await setup();
    const none = { registered: null, first_call: null, demo: null, negotiation: null };
    value(await setDealFlow(w.deps, owner, { companyId: COMPANY, partnerId: 'p_ref001', leads: none, expectedUpdatedAt: null }));
    const r = value(await readSharedDeals(w.deps, w.ben, {}));
    expect(r.flows).toEqual([]);
    expect(r.deals.find((d) => d.customer === 'Northwind')!.lead).toBeNull();
    // Register deals alone reads neither: the shared deals are not Lena's to read.
    expect(await readSharedDeals(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('a Deals file with no deals answers empty lists', async () => {
    const w = await setup();
    await w.deps.directory.removeDealBook({ companyId: COMPANY, fileId: w.dealsFile.fileId });
    const made = await ensureDealBook(w.deps, owner, COMPANY);
    expect(made.ok).toBe(true);
    expect(value(await readSharedDeals(w.deps, w.ben, {}))).toMatchObject({ deals: [], registrations: [] });
  });

  it('no Deals file answers the same, and no file is made', async () => {
    const w = await setup();
    await w.deps.directory.removeDealBook({ companyId: COMPANY, fileId: w.dealsFile.fileId });
    expect(value(await readSharedDeals(w.deps, w.ben, {}))).toMatchObject({ deals: [], registrations: [], flows: [] });
    expect(await w.deps.directory.dealBook(COMPANY)).toBeNull();
  });

  it('answers unavailable, never forbidden, for a Deals file of another owner or one the store refuses', async () => {
    const w = await setup();
    await w.deps.directory.removeDealBook({ companyId: COMPANY, fileId: w.dealsFile.fileId });
    await w.deps.directory.addDealBook({ companyId: COMPANY, ownerUserId: 'u_other', fileId: w.dealsFile.fileId });
    expect(await readSharedDeals(w.deps, w.ben, {})).toMatchObject({ ok: false, error: 'file_not_found', message: COPY.PARTNER_VIEW_UNAVAILABLE });

    const refused = await setup();
    vi.spyOn(refused.deps.dealBooks, 'read').mockResolvedValue({ ok: false, error: 'forbidden', message: 'Google says no.' });
    expect(await readSharedDeals(refused.deps, refused.ben, {})).toEqual(UNAVAILABLE);
  });
});

describe('listSharedCases and readSharedCase', () => {
  it('lists the shared case of Litware, and opens it exactly as its link does', async () => {
    const w = await setup();
    const r = value(await listSharedCases(w.deps, w.ben, {}));
    expect(r).toStrictEqual({
      cases: [{ caseId: w.ids.litShared, partnerId: 'p_res001', partnerType: 'reseller', sharedAt: NOW }], timeZone: 'Europe/Berlin', now: NOW,
    });
    const opened = await openSharedCase(w.share, w.tokens.litCaseToken);
    if (opened.kind !== 'ok') throw new Error('setup');
    const view = value(await readSharedCase(w.deps, w.ben, { caseId: w.ids.litShared }, w.share));
    expect(view).toStrictEqual(opened.view);
    expect(JSON.stringify(view)).not.toContain(w.tokens.litCaseToken);
    expect(JSON.stringify(view)).not.toContain(hashToken(w.tokens.litCaseToken));
    expect(w.deps.events.events).toEqual([]);
  });

  it('answers no longer shared for the never-shared case, Fabrikam’s case, and an unknown id', async () => {
    const w = await setup();
    for (const caseId of [w.ids.litNever, w.ids.fabShared, 'case_nope00000001']) {
      expect(await readSharedCase(w.deps, w.ben, { caseId }, w.share), caseId).toEqual(CASE_GONE);
    }
    expect(await readSharedCase(w.deps, w.ben, { caseId: w.ids.litShared, token: w.tokens.litCaseToken }, w.share)).toMatchObject({ ok: false, error: 'invalid' });
    expect(await readSharedCase(w.deps, w.ben, {}, w.share)).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('answers no longer shared for a case row of another company or another owner', async () => {
    const moved = async (row: { companyId?: string; ownerUserId?: string }) => {
      const w = await setup();
      const entry = (await w.deps.directory.businessCase(w.ids.litShared))!;
      await w.deps.directory.removeBusinessCases([w.ids.litShared]);
      await w.deps.directory.addBusinessCase({ ...entry, ...row, caseId: w.ids.litShared });
      if (row.ownerUserId) {
        await w.deps.shareLinks.create({ id: 'sl_bert0000000001', ownerUserId: row.ownerUserId, caseId: w.ids.litShared, tokenHash: hashToken(newToken()), createdAt: NOW });
      }
      return w;
    };
    for (const row of [{ companyId: 'co_other000001' }, { ownerUserId: 'u_bert' }]) {
      const w = await moved(row);
      expect(await readSharedCase(w.deps, w.ben, { caseId: w.ids.litShared }, w.share), JSON.stringify(row)).toEqual(CASE_GONE);
      expect(value(await listSharedCases(w.deps, w.ben, {})).cases).toEqual([]);
    }
  });

  it('a case whose link stopped while its file still says shared is no longer shared', async () => {
    const w = await setup();
    await w.deps.shareLinks.revokeCases('u_anna', [w.ids.litShared], NOW);
    expect(value(await listSharedCases(w.deps, w.ben, {})).cases).toEqual([]);
    expect(await readSharedCase(w.deps, w.ben, { caseId: w.ids.litShared }, w.share)).toEqual(CASE_GONE);
  });

  it('a case file with an unreadable row answers unavailable, not forbidden', async () => {
    const w = await setup();
    const real = await w.deps.cases.read({ fileId: (await w.deps.directory.businessCase(w.ids.litShared))!.fileId });
    if (!real.ok) throw new Error('setup');
    vi.spyOn(w.deps.cases, 'read').mockResolvedValue({ ok: true, snapshot: { ...real.snapshot, issues: [{ tab: 'Products', row: 3, message: 'x' }] } });
    expect(await readSharedCase(w.deps, w.ben, { caseId: w.ids.litShared }, w.share)).toEqual(UNAVAILABLE);
  });
});

describe('listSentSummaries and readSentSummary', () => {
  it('lists Litware’s sent summary, and opens it exactly as its link does, without the scorecard', async () => {
    const w = await setup();
    const sentAt = (await w.deps.reviewLinks.activeFor('u_anna', w.ids.litMap, w.ids.litReview))!.createdAt;
    const r = value(await listSentSummaries(w.deps, w.ben, {}));
    expect(r).toStrictEqual({
      summaries: [{ mapId: w.ids.litMap, reviewId: w.ids.litReview, partnerId: 'p_res001', partnerType: 'reseller', heldOn: TODAY, sentAt }],
      timeZone: 'Europe/Berlin', now: NOW,
    });
    const opened = await openSharedSummary(w.share, w.tokens.litSummaryToken);
    if (opened.kind !== 'ok') throw new Error('setup');
    const view = value(await readSentSummary(w.deps, w.ben, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share));
    expect(view).toStrictEqual(opened.view);
    expect(view.scorecard).toBeNull();
    expect(JSON.stringify(view)).not.toContain(w.tokens.litSummaryToken);
    expect(w.deps.events.events).toEqual([]);
  });

  it('shows the scorecard once the summary went out again with it', async () => {
    const w = await setup();
    const token = await w.send(w.ids.litMap, w.ids.litReview, w.ids.lenaInMap, true);
    w.deps.events.events.length = 0;
    const view = value(await readSentSummary(w.deps, w.ben, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share));
    expect(view.scorecard).not.toBeNull();
    const opened = await openSharedSummary(w.share, token);
    if (opened.kind !== 'ok') throw new Error('setup');
    expect(view).toStrictEqual(opened.view);
    expect(w.deps.events.events).toEqual([]);
  });

  it('leaves out a review that is not held, even with a working link', async () => {
    const w = await setup();
    const realRead = w.deps.maps.read.bind(w.deps.maps);
    vi.spyOn(w.deps.maps, 'read').mockImplementation(async (ref) => {
      const read = await realRead(ref);
      if (!read.ok) return read;
      const reviews = read.snapshot.value.reviews.map((r) => (r.id === w.ids.litReview ? { ...r, state: 'prep' as const, heldOn: null } : r));
      return { ...read, snapshot: { ...read.snapshot, value: { ...read.snapshot.value, reviews } } };
    });
    expect(value(await listSentSummaries(w.deps, w.ben, {})).summaries).toEqual([]);
    expect(await readSentSummary(w.deps, w.ben, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share)).toEqual(SUMMARY_GONE);
  });

  it('leaves out a review held but never sent', async () => {
    const w = await setup({ sendLitware: false });
    expect(value(await listSentSummaries(w.deps, w.ben, {})).summaries).toEqual([]);
    expect(await readSentSummary(w.deps, w.ben, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share)).toEqual(SUMMARY_GONE);
  });

  it('answers no longer shared for Fabrikam’s review, an unknown review, and a MAP of another company or owner', async () => {
    const w = await setup();
    for (const input of [
      { mapId: w.ids.fabMap, reviewId: w.ids.fabReview }, { mapId: w.ids.litMap, reviewId: 'rev_nope000001' },
      { mapId: w.ids.litMap, reviewId: w.ids.fabReview }, { mapId: w.ids.fabMap, reviewId: w.ids.litReview }, { mapId: 'map_nope000001', reviewId: w.ids.litReview },
    ]) {
      expect(await readSentSummary(w.deps, w.ben, input, w.share), JSON.stringify(input)).toEqual(SUMMARY_GONE);
    }
    for (const row of [{ companyId: 'co_other000001' }, { ownerUserId: 'u_bert' }]) {
      const moved = await setup();
      const entry = (await moved.deps.directory.map(moved.ids.litMap))!;
      await moved.deps.directory.removeMaps([moved.ids.litMap]);
      await moved.deps.directory.addMap({ ...entry, ...row, mapId: moved.ids.litMap, startedOn: entry.startedOn ?? TODAY });
      if (row.ownerUserId) {
        await moved.deps.reviewLinks.create({
          id: 'rl_bert000000000001', ownerUserId: row.ownerUserId, mapId: moved.ids.litMap, reviewId: moved.ids.litReview, tokenHash: hashToken(newToken()), createdAt: NOW,
        });
      }
      const input = { mapId: moved.ids.litMap, reviewId: moved.ids.litReview };
      expect(await readSentSummary(moved.deps, moved.ben, input, moved.share), JSON.stringify(row)).toEqual(SUMMARY_GONE);
      expect(value(await listSentSummaries(moved.deps, moved.ben, {})).summaries).toEqual([]);
    }
  });

  it('leaves out a MAP file that is gone from Drive, as its summary link does', async () => {
    const w = await setup();
    const realRead = w.deps.maps.read.bind(w.deps.maps);
    const litFile = (await w.deps.directory.map(w.ids.litMap))!.fileId;
    vi.spyOn(w.deps.maps, 'read').mockImplementation(async (ref) => (ref.fileId === litFile
      ? { ok: false, error: 'file_not_found', message: 'Gone.' } : realRead(ref)));
    expect(value(await listSentSummaries(w.deps, w.ben, {})).summaries).toEqual([]);
    expect(value(await listSentSummaries(w.deps, w.sara, {})).summaries).toHaveLength(1);
  });

  it('a MAP file that cannot be read makes the list unavailable, never a partial list', async () => {
    const w = await setup();
    vi.spyOn(w.deps.maps, 'read').mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing.' });
    expect(await listSentSummaries(w.deps, w.ben, {})).toEqual(UNAVAILABLE);
    const refused = await setup();
    vi.spyOn(refused.deps.maps, 'read').mockResolvedValue({ ok: false, error: 'forbidden', message: 'Google says no.' });
    expect(await listSentSummaries(refused.deps, refused.ben, {})).toEqual(UNAVAILABLE);
  });
});

describe('the view’s reads, refused', () => {
  it('Fabrikam’s are never Litware’s', async () => {
    const w = await setup();
    const answers = async (actor: Actor) => {
      const c = everyCommand(w, actor);
      return JSON.stringify([
        await c.readPartnerView(), await c.readSharedDeals(), await c.listSharedCases(), await c.listSentSummaries(),
      ]);
    };
    const forBen = await answers(w.ben);
    for (const text of ['p_fab001', 'Fabrikam', 'Tailspin', 'Sara', w.ids.fabMap, w.ids.fabReview, w.ids.fabShared]) expect(forBen).not.toContain(text);
    const forSara = await answers(w.sara);
    for (const text of ['p_res001', 'p_ref001', 'Litware', 'Northwind', 'Contoso Retail', 'Wingtip', 'Fourth Coffee', 'Lena', 'Ben Kim', w.ids.litMap, w.ids.litReview, w.ids.litShared, w.ids.litNever]) {
      expect(forSara).not.toContain(text);
    }
    expect(forSara).toContain('Tailspin Toys');
    expect(forSara).toContain(w.ids.fabShared);
    expect(forSara).toContain(w.ids.fabReview);
    expect(await readSharedCase(w.deps, w.sara, { caseId: w.ids.litShared }, w.share)).toEqual(CASE_GONE);
    expect(await readSentSummary(w.deps, w.sara, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share)).toEqual(SUMMARY_GONE);
    expect(w.deps.events.events).toEqual([]);
  });

  it('needs its tick, on the link row and in the session', async () => {
    const w = await setup();
    const forLena = everyCommand(w, w.lena);
    expect((await forLena.readPartnerView()).ok).toBe(true);
    for (const name of ['readSharedDeals', 'listSharedCases', 'listSentSummaries', 'readSharedCase', 'readSentSummary'] as const) {
      expect(await forLena[name](), name).toMatchObject({ ok: false, error: 'forbidden' });
    }
    // The session claims a tick the row lacks: the row decides.
    const claims = everyCommand(w, { ...w.lena, access: [...ALL] });
    for (const name of ['readSharedDeals', 'listSharedCases', 'listSentSummaries', 'readSharedCase', 'readSentSummary'] as const) {
      expect(await claims[name](), name).toMatchObject({ ok: false, error: 'forbidden' });
    }
    // The row holds it while the session lacks it: `can` checks the session's ticks too.
    const lacks = everyCommand(w, { ...w.ben, access: ['registerDeals'] });
    for (const name of ['readSharedDeals', 'listSharedCases', 'listSentSummaries', 'readSharedCase', 'readSentSummary'] as const) {
      expect(await lacks[name](), name).toMatchObject({ ok: false, error: 'forbidden' });
    }
    expect((await lacks.readPartnerView()).ok).toBe(true);
  });

  it('each kind ends with its own tick', async () => {
    const w = await setup();
    value(await setPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01', access: ['businessCase', 'reviewSummaries'] }));
    const c = everyCommand(w, w.ben);
    expect(await c.readSharedDeals()).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await c.listSharedCases()).ok).toBe(true);
    expect((await c.listSentSummaries()).ok).toBe(true);
    expect(value(await c.readPartnerView())).toMatchObject({ kinds: ['cases', 'reviews'] });
    value(await setPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01', access: ['sharedDeals'] }));
    expect(await c.listSharedCases()).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await c.readSharedCase()).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await c.listSentSummaries()).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await c.readSentSummary()).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await c.readSharedDeals()).ok).toBe(true);
  });

  it('every kind ends with Turn off', async () => {
    const w = await setup();
    value(await turnOffPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01' }));
    await expectAllForbidden(w, w.ben);
  });

  it('every kind ends with the person’s email changed, by the company or by hand', async () => {
    const byCompany = await setup();
    value(await changePartner(byCompany.deps, owner, {
      companyId: COMPANY, change: { kind: 'update', entity: 'person', id: 'e_benk01', patch: { email: 'ben.k@example.com' } },
    }));
    await expectAllForbidden(byCompany, byCompany.ben);
    const byHand = await setup();
    await editPartners(byHand, { kind: 'update', entity: 'person', id: 'e_benk01', patch: { email: 'ben.k@example.com' } });
    expect((await byHand.deps.partnerLinks.get('pl_ben0000000000001'))!.turnedOffAt).toBeNull();
    await expectAllForbidden(byHand, byHand.ben);
  });

  it('every kind ends with the person removed from People, or moved to another company, by hand', async () => {
    const gone = await setup();
    await editPartners(gone, { kind: 'delete', entity: 'person', id: 'e_benk01' });
    expect((await gone.deps.partnerLinks.get('pl_ben0000000000001'))!.turnedOffAt).toBeNull();
    await expectAllForbidden(gone, gone.ben);
    const moved = await setup();
    await editPartners(moved, { kind: 'update', entity: 'person', id: 'e_benk01', patch: { accountId: 'a_fab001' } });
    await expectAllForbidden(moved, moved.ben);
  });

  it('a link of another person, owner or company is not the actor’s', async () => {
    const w = await setup();
    await expectAllForbidden(w, { ...w.ben, linkId: 'pl_sara000000000001' });
    await expectAllForbidden(w, { ...w.ben, linkId: 'pl_lena000000000001' });
    await expectAllForbidden(w, { ...w.ben, linkId: 'pl_nope000000000001' });
    await expectAllForbidden(w, { ...w.ben, userId: 'u_bert' });
    await expectAllForbidden(w, { ...w.ben, companyId: 'co_other000001' });
    await expectAllForbidden(w, { ...w.ben, accountId: 'a_fab001' });
    // A row with Ben's address, account and ticks, but made for Lena (her own row off, one live row a person): not Ben's link.
    await w.deps.partnerLinks.turnOffLink('pl_lena000000000001', NOW);
    await w.deps.partnerLinks.create({
      id: 'pl_odd0000000000001', ownerUserId: 'u_anna', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01',
      emailHash: emailHash('ben.kim@example.com'), access: [...ALL], createdAt: NOW, issuedAt: NOW, tokenHash: hashToken(newToken()),
    });
    await expectAllForbidden(w, { ...w.ben, linkId: 'pl_odd0000000000001' });
  });

  it('a case leaves the view when its link stops, and a summary when its link is turned off', async () => {
    const w = await setup();
    value(await unshareCase(w.deps, owner, { caseId: w.ids.litShared }));
    expect(value(await listSharedCases(w.deps, w.ben, {})).cases).toEqual([]);
    expect(await readSharedCase(w.deps, w.ben, { caseId: w.ids.litShared }, w.share)).toEqual(CASE_GONE);
    value(await revokeSummary(w.deps, owner, { mapId: w.ids.litMap, reviewId: w.ids.litReview }));
    expect(value(await listSentSummaries(w.deps, w.ben, {})).summaries).toEqual([]);
    expect(await readSentSummary(w.deps, w.ben, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share)).toEqual(SUMMARY_GONE);
  });

  it('a partner type taken out of Partners takes its deals, cases and summaries out of every answer', async () => {
    const w = await setup();
    // By hand, so its links, its MAP's and its cases' directory rows all stay: only the Partners row decides.
    await editPartners(w, { kind: 'delete', entity: 'partner', id: 'p_res001' });
    const deals = value(await readSharedDeals(w.deps, w.ben, {}));
    expect(deals.deals.map((d) => d.customer)).toEqual(['Contoso Retail']);
    expect(deals.registrations).toEqual([]);
    expect(deals.partnerTypes).toEqual([{ partnerId: 'p_ref001', partnerType: 'referral' }]);
    expect(value(await listSharedCases(w.deps, w.ben, {})).cases).toEqual([]);
    expect(value(await listSentSummaries(w.deps, w.ben, {})).summaries).toEqual([]);
    expect(await readSharedCase(w.deps, w.ben, { caseId: w.ids.litShared }, w.share)).toEqual(CASE_GONE);
    expect(await readSentSummary(w.deps, w.ben, { mapId: w.ids.litMap, reviewId: w.ids.litReview }, w.share)).toEqual(SUMMARY_GONE);
    expect(value(await readPartnerView(w.deps, w.lena, {}))).toMatchObject({ kinds: ['deals'], plans: [] });
  });

  it('every kind ends with a link unused for more than 90 days', async () => {
    const w = await setup();
    w.deps.clock = () => new Date(Date.parse(NOW) + 91 * DAY_MS).toISOString();
    await expectAllForbidden(w, w.ben);
  });

  it('a link that is off is refused before the Partners file is read, also when it cannot be read', async () => {
    const w = await setup();
    value(await turnOffPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01' }));
    const read = vi.spyOn(w.deps.partnerBooks, 'read').mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing.' });
    await expectAllForbidden(w, w.ben);
    expect(read).not.toHaveBeenCalled();
  });

  it('a Partners file the store refuses answers unavailable, never forbidden', async () => {
    const w = await setup();
    vi.spyOn(w.deps.partnerBooks, 'read').mockResolvedValue({ ok: false, error: 'forbidden', message: 'Google says no.' });
    for (const [name, run] of Object.entries(everyCommand(w, w.ben))) expect(await run(), name).toEqual(UNAVAILABLE);
  });

  it('writes nothing and records nothing, whatever it answers', async () => {
    const w = await setup();
    const before = JSON.stringify(await w.deps.dealBooks.read({ fileId: w.dealsFile.fileId }));
    for (const actor of [w.ben, w.lena, w.sara, owner, agent]) for (const run of Object.values(everyCommand(w, actor))) await run();
    expect(w.deps.events.events).toEqual([]);
    expect(JSON.stringify(await w.deps.dealBooks.read({ fileId: w.dealsFile.fileId }))).toBe(before);
  });
});

describe('“who can see it” on the company’s side tells what the view shows', () => {
  /**
   * The names the Deals section shows for each company (`sharedDealsViewers`, with the links' `opens`, as `DealsArea`
   * calls it), and whose view really shows that company's shared deals now.
   */
  async function both(w: World) {
    const read = await w.deps.partnerBooks.read({ fileId: w.partners.fileId });
    if (!read.ok) throw new Error('read');
    const people = read.snapshot.value.people;
    const named = async (accountId: string) =>
      sharedDealsViewers(people, accountId, value(await readPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId })).links);
    const shown = async (actors: ReadonlyArray<readonly [string, PartnerPersonActor]>) => {
      const names: string[] = [];
      for (const [name, actor] of actors) if ((await readSharedDeals(w.deps, actor, {})).ok) names.push(name);
      return names;
    };
    return {
      litware: { named: await named('a_lit001'), shown: await shown([['Lena Ortiz', w.lena], ['Ben Kim', w.ben]]) },
      fabrikam: { named: await named('a_fab001'), shown: await shown([['Sara Diaz', w.sara]]) },
    };
  }
  const IDLE = new Date(Date.parse(NOW) + 91 * DAY_MS).toISOString();

  it('agrees for the links as they are, and after every way a link stops opening', async () => {
    const situations: Array<[string, (w: World) => Promise<void>]> = [
      ['as set up', async () => {}],
      ['Lena ticked too', async (w) => {
        value(await setPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', access: ['registerDeals', 'sharedDeals'] }));
        // The session's ticks, as `resolvePartnerSession` builds them from the link's row on each request.
        w.lena = { ...w.lena, access: ['registerDeals', 'sharedDeals'] };
      }],
      ['Ben unticked', async (w) => {
        value(await setPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01', access: ['businessCase'] }));
      }],
      ['Ben turned off', async (w) => { value(await turnOffPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01' })); }],
      ['Ben’s address changed in the app (the sweep)', async (w) => {
        value(await changePartner(w.deps, owner, { companyId: COMPANY, change: { kind: 'update', entity: 'person', id: 'e_benk01', patch: { email: 'ben.k@example.com' } } }));
      }],
      ['Ben’s address changed by hand', async (w) => editPartners(w, { kind: 'update', entity: 'person', id: 'e_benk01', patch: { email: 'ben.k@example.com' } })],
      ['Ben moved to Fabrikam by hand', async (w) => editPartners(w, { kind: 'update', entity: 'person', id: 'e_benk01', patch: { accountId: 'a_fab001' } })],
      ['Ben removed by hand', async (w) => editPartners(w, { kind: 'delete', entity: 'person', id: 'e_benk01' })],
    ];
    const named: Record<string, string[]> = {};
    for (const [situation, change] of situations) {
      const w = await setup();
      await change(w);
      const out = await both(w);
      expect(out.litware.named, situation).toEqual(out.litware.shown);
      // Sara is another partner of the same company: she sees Fabrikam's list, and is never on Litware's line.
      expect(out.fabrikam, situation).toEqual({ named: ['Sara Diaz'], shown: ['Sara Diaz'] });
      named[situation] = out.litware.named;
    }
    expect(named).toEqual({
      'as set up': ['Ben Kim'], 'Lena ticked too': ['Lena Ortiz', 'Ben Kim'], 'Ben unticked': [], 'Ben turned off': [],
      'Ben’s address changed in the app (the sweep)': [], 'Ben’s address changed by hand': [], 'Ben moved to Fabrikam by hand': [], 'Ben removed by hand': [],
    });
  });

  it('the one difference, on purpose: an idle person is named, is refused until they ask at /p, then sees the list with the same ticks', async () => {
    const w = await setup();
    w.deps.clock = () => IDLE;
    const idle = await both(w);
    expect(idle.litware).toEqual({ named: ['Ben Kim'], shown: [] });
    expect(await readSharedDeals(w.deps, w.ben, {})).toMatchObject({ ok: false, error: 'forbidden' });
    // Ben asks for a new link at /p: the same row gets a new token, its ticks unchanged, and nobody at the company acts.
    let token = '';
    const deferred: Array<() => Promise<void>> = [];
    const relink: PartnerRelinkDeps = {
      ...w.deps, defer: (work) => { deferred.push(work); }, partnerBooksOf: async () => w.deps.partnerBooks,
      mail: { sendLink: async (_to, t) => { token = t; } },
    };
    expect((await requestNewPartnerLink(relink, { email: 'ben.kim@example.com', ip: null })).ok).toBe(true);
    for (const work of deferred) await work();
    const opened = await openPartnerLink(w.deps, token);
    if (opened.kind !== 'session') throw new Error(`expected a session, got ${opened.kind}`);
    const session = await resolvePartnerSession(w.deps, opened.sessionToken);
    if (session.kind !== 'active') throw new Error(`expected an active session, got ${session.kind}`);
    expect(session.actor).toMatchObject({ linkId: 'pl_ben0000000000001', access: [...ALL] });
    expect((await readSharedDeals(w.deps, session.actor, {})).ok).toBe(true);
    expect((await both(w)).litware.named).toEqual(['Ben Kim']);
  });
});
