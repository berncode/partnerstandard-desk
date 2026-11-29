// A held review's deal lines on the page of a person at the partner (the joint pipeline, part 2, decision 9): below a
// summary the company sent, for a person with See all shared deals, as the review kept them, without values. Every
// refusal is tested as hard as the read: the person's standing on every call, the MAP and the review found within their
// own company and partner types before anything is read from them, a summary still shared, both deal ticks.
import { describe, expect, it, vi } from 'vitest';
import type { MapChange, PartnerAccess } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { MapStore } from '@partner-desk/storage';
import type { Actor, PartnerPersonActor } from './actor';
import { addDeal, changeDeal } from './deals';
import { emailHash } from './map-links';
import { changeMap, startMap } from './maps';
import { setPartnerAccess, turnOffPartnerAccess } from './partner-access';
import { readReviewDealsInView } from './partner-review-deals';
import { changePartner, readPartners } from './partners';
import { revokeSummary, shareSummary, type SummaryMail } from './review-links';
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

const SUMMARY_GONE = { ok: false, error: 'not_found', message: COPY.PARTNER_SUMMARY_GONE };
const UNAVAILABLE = { ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE };

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

const personActor = (personId: string, linkId: string, accountId: string, access: readonly string[]): PartnerPersonActor => ({
  kind: 'partnerPerson', userId: 'u_anna', linkId, companyId: COMPANY, accountId, personId, access: access as PartnerPersonActor['access'], name: '',
});

/**
 * Anna's company (Contoso, Europe/Berlin): Litware Group (reseller p_res001; Lena Ortiz the seller, Ben Kim the contact)
 * and Fabrikam (reseller p_fab001; Sara Diaz), both signed, each with a MAP and its partner person. Deals: Litware's
 * Northwind (open, 12000, "Demo on Friday", Lena its partner's owner) and Fourth Coffee (won today, 5000), Fabrikam's
 * Tailspin. Each review held today with its summary sent (`sendLitware` false: Litware's is never sent). Links: Ben all
 * four ticks, Lena Register deals, Sara all four. `litwareDeals` false: Litware has no deal when its review closes.
 */
async function setup(opts: { sendLitware?: boolean; litwareDeals?: boolean } = {}) {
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
  await add('partner', { id: 'p_fab001', accountId: 'a_fab001', partnerType: 'reseller' });
  const partners = (await deps.directory.partnerBook(COMPANY))!;

  const mapChange = async (mapId: string, c: MapChange) => value(await changeMap(deps, owner, { mapId, change: c })).entityId!;
  const partnerPerson = (mapId: string, name: string, email: string) =>
    mapChange(mapId, { kind: 'add', entity: 'person', values: { side: 'partner', name, title: '', email, role: 'other' } });
  const litMap = value(await startMap(deps, owner, { companyId: COMPANY, partnerId: 'p_res001' })).mapId;
  const fabMap = value(await startMap(deps, owner, { companyId: COMPANY, partnerId: 'p_fab001' })).mapId;
  const lenaInMap = await partnerPerson(litMap, 'Lena Ortiz', 'lena.ortiz@example.com');
  const saraInMap = await partnerPerson(fabMap, 'Sara Diaz', 'sara.diaz@example.com');
  for (const partnerId of ['p_res001', 'p_fab001']) {
    value(await changePartner(deps, owner, { companyId: COMPANY, change: { kind: 'markSigned', partnerId, signedDate: '2026-10-01' } }));
  }

  const deal = async (values: Record<string, unknown>) => value(await addDeal(deps, owner, { companyId: COMPANY, values })).entityId!;
  let northwind = '';
  let fourthCoffee = '';
  if (opts.litwareDeals !== false) {
    northwind = await deal({
      partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', value: 12000, status: 'open', broughtBy: 'partner',
      ourOwner: 'Anna', partnerOwnerId: 'e_lena01', nextStep: 'Demo on Friday',
    });
    fourthCoffee = await deal({ partnerId: 'p_res001', customer: 'Fourth Coffee', value: 5000, status: 'open', broughtBy: 'us', ourOwner: 'Anna' });
    value(await changeDeal(deps, owner, { companyId: COMPANY, id: fourthCoffee, patch: { status: 'won' } }));
  }
  const tailspin = await deal({ partnerId: 'p_fab001', customer: 'Tailspin', value: 7000, status: 'open', broughtBy: 'partner', ourOwner: 'Anna' });
  const dealsFile = (await deps.directory.dealBook(COMPANY))!;

  const hold = async (mapId: string, heldOn = TODAY) => {
    const reviewId = value(await openReview(deps, owner, { mapId })).review!.id;
    value(await closeReview(deps, owner, { mapId, reviewId, heldOn }));
    return reviewId;
  };
  const send = async (mapId: string, reviewId: string, personId: string) => {
    const mail: SummaryMail = async (summary) => summary.to.map((to) => to.personId);
    value(await shareSummary(deps, owner, { mapId, reviewId, personIds: [personId], includeScorecard: false }, mail));
  };
  const litReview = await hold(litMap);
  const fabReview = await hold(fabMap);
  if (opts.sendLitware !== false) await send(litMap, litReview, lenaInMap);
  await send(fabMap, fabReview, saraInMap);

  const link = async (id: string, accountId: string, personId: string, email: string, access: readonly string[]) => {
    await deps.partnerLinks.create({
      id, ownerUserId: 'u_anna', companyId: COMPANY, accountId, personId, emailHash: emailHash(email),
      access: [...access] as PartnerAccess[], createdAt: NOW, issuedAt: NOW, tokenHash: hashToken(newToken()),
    });
  };
  await link('pl_ben0000000000001', 'a_lit001', 'e_benk01', 'ben.kim@example.com', ALL);
  await link('pl_lena000000000001', 'a_lit001', 'e_lena01', 'lena.ortiz@example.com', ['registerDeals']);
  await link('pl_sara000000000001', 'a_fab001', 'e_sara01', 'sara.diaz@example.com', ALL);
  deps.events.events.length = 0;
  return {
    deps, partners, dealsFile, hold, send,
    ben: personActor('e_benk01', 'pl_ben0000000000001', 'a_lit001', ALL),
    lena: personActor('e_lena01', 'pl_lena000000000001', 'a_lit001', ['registerDeals']),
    sara: personActor('e_sara01', 'pl_sara000000000001', 'a_fab001', ALL),
    ids: { litMap, fabMap, lenaInMap, saraInMap, litReview, fabReview, northwind, fourthCoffee, tailspin },
  };
}
type World = Awaited<ReturnType<typeof setup>>;

const lit = (w: World) => ({ mapId: w.ids.litMap, reviewId: w.ids.litReview });

/** The Partners file changed in the store, as a hand edit does: the sweep does not run. */
async function editPartners(w: World, change: Record<string, unknown>) {
  const out = await w.deps.partnerBooks.apply({ fileId: w.partners.fileId }, change as never, { now: NOW, actor: 'Hand' });
  if (!out.ok) throw new Error(`edit ${JSON.stringify(out)}`);
}

type MapRead = Awaited<ReturnType<MapStore['read']>>;

/** The MAP as the store reads it, with `edit` applied to what it answers. */
function readAs(w: World, edit: (read: Extract<MapRead, { ok: true }>) => MapRead) {
  const realRead = w.deps.maps.read.bind(w.deps.maps);
  return vi.spyOn(w.deps.maps, 'read').mockImplementation(async (ref) => {
    const read = await realRead(ref);
    return read.ok ? edit(read) : read;
  });
}

describe('readReviewDealsInView', () => {
  it('Ben sees the lines, field by field, without values', async () => {
    const w = await setup();
    const r = value(await readReviewDealsInView(w.deps, w.ben, lit(w)));
    expect(r).toStrictEqual({
      open: [{
        dealId: w.ids.northwind, customer: 'Northwind', name: '', stage: 'registered', since: TODAY, nextStep: 'Demo on Friday', ourOwner: 'Anna',
        partnerOwner: 'Lena Ortiz', change: null,
      }],
      closed: [{
        dealId: w.ids.fourthCoffee, customer: 'Fourth Coffee', name: '', stage: 'won', since: TODAY, nextStep: '', ourOwner: 'Anna', partnerOwner: '',
        change: null,
      }],
    });
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/12000|5000|value|updatedBy|updatedAt|reviewId|partnerOwnerId|e_lena01|northwind\.example|rd_/);
    expect(json).not.toContain(w.ids.litReview);
    expect(json).not.toContain(w.ids.litMap);
    expect(w.deps.events.events).toEqual([]);
  });

  it('the lines are the review’s as kept: a deal moved or won since shows as it stood that day', async () => {
    const w = await setup();
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { stage: 'negotiation', nextStep: 'Send the terms' } }));
    const r = value(await readReviewDealsInView(w.deps, w.ben, lit(w)));
    expect(r?.open.map((l) => [l.customer, l.stage, l.nextStep])).toEqual([['Northwind', 'registered', 'Demo on Friday']]);
  });

  it('the next held review’s lines carry their marks against the review before', async () => {
    const w = await setup();
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { stage: 'demo' } }));
    const wingtip = value(await addDeal(w.deps, owner, { companyId: COMPANY, values: { partnerId: 'p_res001', customer: 'Wingtip', status: 'open' } })).entityId!;
    // A month on: the second review, held and sent.
    const later = new Date(Date.parse(NOW) + 30 * DAY_MS).toISOString();
    w.deps.clock = () => later;
    const second = await w.hold(w.ids.litMap, later.slice(0, 10));
    await w.send(w.ids.litMap, second, w.ids.lenaInMap);
    const r = value(await readReviewDealsInView(w.deps, w.ben, { mapId: w.ids.litMap, reviewId: second }));
    expect(r?.open.map((l) => [l.dealId, l.stage, l.change])).toEqual([
      [wingtip, 'registered', { kind: 'new' }], [w.ids.northwind, 'demo', { kind: 'moved', from: 'registered' }],
    ]);
    // Fourth Coffee was listed as won at the first review: not again.
    expect(r?.closed).toEqual([]);
    // The first review's lines stay as they were.
    expect(value(await readReviewDealsInView(w.deps, w.ben, lit(w)))?.open.map((l) => [l.stage, l.change])).toEqual([['registered', null]]);
  });

  it('only below a summary still shared: none sent, or its link turned off, is no longer shared', async () => {
    const never = await setup({ sendLitware: false });
    expect(await readReviewDealsInView(never.deps, never.ben, lit(never))).toEqual(SUMMARY_GONE);
    const w = await setup();
    value(await revokeSummary(w.deps, owner, lit(w)));
    const reads = vi.spyOn(w.deps.maps, 'read');
    expect(await readReviewDealsInView(w.deps, w.ben, lit(w))).toEqual(SUMMARY_GONE);
    expect(reads).not.toHaveBeenCalled();
  });

  it('without See all shared deals, on the link row or the session: null, and the MAP is not read', async () => {
    const row = await setup();
    value(await setPartnerAccess(row.deps, owner, {
      companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01', access: ['registerDeals', 'businessCase', 'reviewSummaries'],
    }));
    const rowReads = vi.spyOn(row.deps.maps, 'read');
    // The session still claims the tick: the row decides.
    expect(await readReviewDealsInView(row.deps, row.ben, lit(row))).toEqual({ ok: true, value: null });
    expect(rowReads).not.toHaveBeenCalled();

    const session = await setup();
    const sessionReads = vi.spyOn(session.deps.maps, 'read');
    expect(await readReviewDealsInView(session.deps, { ...session.ben, access: ['reviewSummaries'] }, lit(session))).toEqual({ ok: true, value: null });
    expect(sessionReads).not.toHaveBeenCalled();
  });

  it('without Review summaries: forbidden, on the link row or the session', async () => {
    const row = await setup();
    value(await setPartnerAccess(row.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01', access: ['sharedDeals'] }));
    expect(await readReviewDealsInView(row.deps, row.ben, lit(row))).toMatchObject({ ok: false, error: 'forbidden' });
    const session = await setup();
    expect(await readReviewDealsInView(session.deps, { ...session.ben, access: ['sharedDeals'] }, lit(session))).toMatchObject({ ok: false, error: 'forbidden' });
    // Lena holds Register deals alone.
    expect(await readReviewDealsInView(session.deps, session.lena, lit(session))).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('another partner’s review, an unknown id, a review not held, Sara with Litware’s ids: gone', async () => {
    const w = await setup();
    for (const input of [
      { mapId: w.ids.fabMap, reviewId: w.ids.fabReview }, { mapId: w.ids.litMap, reviewId: 'rv_nope000001' },
      { mapId: w.ids.litMap, reviewId: w.ids.fabReview }, { mapId: w.ids.fabMap, reviewId: w.ids.litReview }, { mapId: 'map_nope000001', reviewId: w.ids.litReview },
    ]) {
      expect(await readReviewDealsInView(w.deps, w.ben, input), JSON.stringify(input)).toEqual(SUMMARY_GONE);
    }
    expect(await readReviewDealsInView(w.deps, w.sara, lit(w))).toEqual(SUMMARY_GONE);
    // Sara's own: Fabrikam's line, and nothing of Litware's.
    const forSara = value(await readReviewDealsInView(w.deps, w.sara, { mapId: w.ids.fabMap, reviewId: w.ids.fabReview }));
    expect(forSara?.open.map((l) => l.customer)).toEqual(['Tailspin']);
    expect(JSON.stringify(forSara)).not.toMatch(/Northwind|Fourth Coffee|Lena/);

    for (const state of [{ state: 'prep' as const, heldOn: null }, { state: 'held' as const, heldOn: null }]) {
      const notHeld = await setup();
      readAs(notHeld, (read) => ({
        ...read,
        snapshot: {
          ...read.snapshot,
          value: { ...read.snapshot.value, reviews: read.snapshot.value.reviews.map((r) => (r.id === notHeld.ids.litReview ? { ...r, ...state } : r)) },
        },
      }));
      expect(await readReviewDealsInView(notHeld.deps, notHeld.ben, lit(notHeld)), JSON.stringify(state)).toEqual(SUMMARY_GONE);
    }
  });

  it('a MAP row of another company or another owner is gone, and the MAP is not read', async () => {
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
      const reads = vi.spyOn(moved.deps.maps, 'read');
      expect(await readReviewDealsInView(moved.deps, moved.ben, lit(moved)), JSON.stringify(row)).toEqual(SUMMARY_GONE);
      expect(reads).not.toHaveBeenCalled();
    }
  });

  it('a review that kept no line: null', async () => {
    const w = await setup({ litwareDeals: false });
    expect(await readReviewDealsInView(w.deps, w.ben, lit(w))).toEqual({ ok: true, value: null });
  });

  it('a MAP the store refuses or can’t read: unavailable, never forbidden; one in the trash: gone', async () => {
    for (const error of ['forbidden', 'unavailable', 'auth'] as const) {
      const w = await setup();
      vi.spyOn(w.deps.maps, 'read').mockResolvedValue({ ok: false, error, message: 'Google says no for anna@owner.example' });
      expect(await readReviewDealsInView(w.deps, w.ben, lit(w)), error).toEqual({ ...UNAVAILABLE, error: error === 'auth' ? 'auth' : 'unavailable' });
    }
    const trashed = await setup();
    vi.spyOn(trashed.deps.maps, 'read').mockResolvedValue({ ok: false, error: 'file_not_found', message: 'Gone.' });
    expect(await readReviewDealsInView(trashed.deps, trashed.ben, lit(trashed))).toEqual(SUMMARY_GONE);
    // The review's row the store couldn't read: it can't be shown now, as its summary says.
    const unreadable = await setup();
    readAs(unreadable, (read) => ({
      ...read,
      snapshot: {
        ...read.snapshot, issues: [{ tab: 'Reviews', row: 2, message: 'x' }],
        value: { ...read.snapshot.value, reviews: read.snapshot.value.reviews.filter((r) => r.id !== unreadable.ids.litReview) },
      },
    }));
    expect(await readReviewDealsInView(unreadable.deps, unreadable.ben, lit(unreadable))).toEqual(UNAVAILABLE);
  });

  it('access gone is forbidden: Turn off, an idle link, the person gone from People or moved, an owner, an agent, a plan link holder', async () => {
    const off = await setup();
    value(await turnOffPartnerAccess(off.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_benk01' }));
    const offReads = vi.spyOn(off.deps.maps, 'read');
    expect(await readReviewDealsInView(off.deps, off.ben, lit(off))).toMatchObject({ ok: false, error: 'forbidden' });
    expect(offReads).not.toHaveBeenCalled();

    const idle = await setup();
    idle.deps.clock = () => new Date(Date.parse(NOW) + 91 * DAY_MS).toISOString();
    expect(await readReviewDealsInView(idle.deps, idle.ben, lit(idle))).toMatchObject({ ok: false, error: 'forbidden' });

    const gone = await setup();
    await editPartners(gone, { kind: 'delete', entity: 'person', id: 'e_benk01' });
    expect(await readReviewDealsInView(gone.deps, gone.ben, lit(gone))).toMatchObject({ ok: false, error: 'forbidden' });
    const moved = await setup();
    await editPartners(moved, { kind: 'update', entity: 'person', id: 'e_benk01', patch: { accountId: 'a_fab001' } });
    expect(await readReviewDealsInView(moved.deps, moved.ben, lit(moved))).toMatchObject({ ok: false, error: 'forbidden' });

    const w = await setup();
    const planLink: Actor = { kind: 'link', userId: 'u_anna', linkId: 'ml_1', mapId: w.ids.litMap, personId: w.ids.lenaInMap, side: 'partner', name: 'Lena' };
    for (const actor of [owner, agent, planLink, { ...w.ben, linkId: 'pl_sara000000000001' }, { ...w.ben, accountId: 'a_fab001' }]) {
      expect(await readReviewDealsInView(w.deps, actor, lit(w)), actor.kind).toMatchObject({ ok: false, error: 'forbidden' });
    }
  });

  it('records no event, whatever it answers; another key or a company id is invalid, before anything is read', async () => {
    const w = await setup();
    const partnerReads = vi.spyOn(w.deps.partnerBooks, 'read');
    for (const input of [
      { ...lit(w), companyId: COMPANY }, { companyId: COMPANY }, { mapId: w.ids.litMap }, { ...lit(w), reviewId: 'r'.repeat(65) }, null, 'x',
    ]) {
      expect(await readReviewDealsInView(w.deps, w.ben, input), JSON.stringify(input)).toMatchObject({ ok: false, error: 'invalid' });
    }
    expect(await readReviewDealsInView(w.deps, owner, { companyId: COMPANY })).toMatchObject({ ok: false, error: 'invalid' });
    expect(partnerReads).not.toHaveBeenCalled();
    for (const actor of [w.ben, w.lena, w.sara, owner, agent]) await readReviewDealsInView(w.deps, actor, lit(w));
    expect(w.deps.events.events).toEqual([]);
  });
});
