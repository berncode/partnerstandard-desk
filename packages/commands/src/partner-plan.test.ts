// The plan inside the one view (partner access, part 2, decision 3): a person at a partner, signed in with their personal
// link, who holds a plan link of the MAP for the same address (not revoked, idle or not) and is in its People, reads and
// changes the plan exactly as that plan link lets them: their own side only, read only after the exit. Every refusal is
// tested as hard as every read.
import { describe, expect, it, vi } from 'vitest';
import type { MapChange, PartnerAccess } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Actor, PartnerPersonActor } from './actor';
import type { MapLink } from './directory';
import { emailHash, revokeMapLinks, shareMap } from './map-links';
import { changeMap, deleteMap, readMap, startMap } from './maps';
import { turnOffPartnerAccess, setPartnerAccess } from './partner-access';
import { changePlanInView, readPlanInView } from './partner-plan';
import { planLinksOf } from './partner-standing';
import { readPartnerView } from './partner-view';
import { changePartner, readPartners } from './partners';
import { hashToken, newToken } from './share-tokens';
import { makeTestDeps } from './testing';

const NOW = '2026-11-27T09:30:00.000Z';
const COMPANY = 'co_test000001';
const DAY_MS = 86_400_000;
const owner: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

const personActor = (personId: string, linkId: string, accountId: string, access: readonly string[]): PartnerPersonActor => ({
  kind: 'partnerPerson', userId: 'u_anna', linkId, companyId: COMPANY, accountId, personId, access: access as PartnerPersonActor['access'], name: '',
});

/**
 * Anna's company: Litware Group (reseller p_res001, referral p_ref001; Lena Ortiz the seller, Ben Kim the contact) and
 * Fabrikam (reseller p_fab001; Sara Diaz). A MAP for p_res001 and p_fab001, each with its partner person (Lena; Sara) and
 * our Ben Ito, a plan link for each, and on Litware's MAP an activity and an objective on each side. Personal links: Ben
 * all four, Lena Register deals, Sara all four.
 */
async function setup() {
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

  const mapChange = async (mapId: string, c: MapChange) => value(await changeMap(deps, owner, { mapId, change: c })).entityId!;
  const person = (mapId: string, side: 'us' | 'partner', name: string, email: string) =>
    mapChange(mapId, { kind: 'add', entity: 'person', values: { side, name, title: '', email, role: 'other' } });
  const litMap = value(await startMap(deps, owner, { companyId: COMPANY, partnerId: 'p_res001' })).mapId;
  const fabMap = value(await startMap(deps, owner, { companyId: COMPANY, partnerId: 'p_fab001' })).mapId;
  const lenaInMap = await person(litMap, 'partner', 'Lena Ortiz', 'lena.ortiz@example.com');
  const benItoInLit = await person(litMap, 'us', 'Ben Ito', 'ben.ito@example.com');
  const saraInMap = await person(fabMap, 'partner', 'Sara Diaz', 'sara.diaz@example.com');
  const benItoInFab = await person(fabMap, 'us', 'Ben Ito', 'ben.ito@example.com');
  const theirs = await mapChange(litMap, { kind: 'add', entity: 'activity', values: { title: 'Train our sellers', side: 'partner', ownerId: lenaInMap } });
  const ours = await mapChange(litMap, { kind: 'add', entity: 'activity', values: { title: 'Send the price list', side: 'us', ownerId: benItoInLit } });
  const ourGoal = await mapChange(litMap, { kind: 'add', entity: 'objective', values: { side: 'us', statement: 'Close three deals', successMeasure: '' } });
  const links: Record<string, string> = {};
  for (const [key, mapId, personId] of [
    ['lena', litMap, lenaInMap], ['benItoLit', litMap, benItoInLit], ['sara', fabMap, saraInMap], ['benItoFab', fabMap, benItoInFab],
  ] as const) {
    links[key] = value(await shareMap(deps, owner, { mapId, personId })).linkId;
  }

  const link = async (id: string, accountId: string, personId: string, email: string, access: readonly string[]) => {
    await deps.partnerLinks.create({
      id, ownerUserId: 'u_anna', companyId: COMPANY, accountId, personId, emailHash: emailHash(email),
      access: [...access] as PartnerAccess[], createdAt: NOW, issuedAt: NOW, tokenHash: hashToken(newToken()),
    });
  };
  const ALL = ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'];
  await link('pl_ben0000000000001', 'a_lit001', 'e_benk01', 'ben.kim@example.com', ALL);
  await link('pl_lena000000000001', 'a_lit001', 'e_lena01', 'lena.ortiz@example.com', ['registerDeals']);
  await link('pl_sara000000000001', 'a_fab001', 'e_sara01', 'sara.diaz@example.com', ALL);
  const ben = personActor('e_benk01', 'pl_ben0000000000001', 'a_lit001', ALL);
  const lena = personActor('e_lena01', 'pl_lena000000000001', 'a_lit001', ['registerDeals']);
  const sara = personActor('e_sara01', 'pl_sara000000000001', 'a_fab001', ALL);
  deps.events.events.length = 0;
  return { deps, ben, lena, sara, links, ids: { litMap, fabMap, lenaInMap, benItoInLit, saraInMap, theirs, ours, ourGoal } };
}
type World = Awaited<ReturnType<typeof setup>>;

/** Lena's plan link as the plan link page's session makes it: the actor `readMap` and `changeMap` take. */
const lenasLink = (w: World): Actor => ({
  kind: 'link', userId: 'u_anna', linkId: w.links.lena!, mapId: w.ids.litMap, personId: w.ids.lenaInMap, side: 'partner', name: '',
});

/** The MAP file as the store holds it now. */
async function stored(w: World, mapId = w.ids.litMap) {
  const entry = (await w.deps.directory.map(mapId))!;
  const read = await w.deps.maps.read({ fileId: entry.fileId });
  if (!read.ok) throw new Error('read');
  return read.snapshot.value;
}

const statusOf = (w: World, id: string, status: string) => ({
  mapId: w.ids.litMap, change: { kind: 'update', entity: 'activity', id, patch: { status } },
});
const PLAN_GONE = { ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE };

describe('readPlanInView', () => {
  it('Lena reads her plan in the view', async () => {
    const w = await setup();
    const out = value(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap }));
    const asLink = value(await readMap(w.deps, lenasLink(w), { mapId: w.ids.litMap }));
    expect(out.personId).toBe(w.ids.lenaInMap);
    expect(out.name).toBe('Lena Ortiz');
    expect(out.readAt).toBe(NOW);
    expect(out.read.value).toStrictEqual(asLink.value);
    expect(out.read.record).toStrictEqual(asLink.record);
    expect(out.read.value.reviews).toEqual([]);
    expect(out.read.fileUrl).toBe('');
    expect(w.deps.events.events).toEqual([]);
  });

  it('an idle plan link still shows the plan (owner, 2026-11-27)', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    await w.deps.mapLinks.create({
      id: 'ml_idle000000000001', mapId: w.ids.litMap, ownerUserId: 'u_anna', personId: w.ids.lenaInMap, side: 'partner',
      emailHash: emailHash('lena.ortiz@example.com'), createdAt: new Date(Date.parse(NOW) - 91 * DAY_MS).toISOString(), tokenHash: hashToken(newToken()),
    });
    expect(value(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).personId).toBe(w.ids.lenaInMap);
  });

  it('refuses any other input', async () => {
    const w = await setup();
    for (const input of [{}, { mapId: 'map_1' }, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }, null]) {
      expect(await readPlanInView(w.deps, w.lena, input)).toMatchObject({ ok: false, error: 'invalid' });
    }
  });
});

describe('changePlanInView: the plan link’s rules hold', () => {
  it('changes her own side, recorded as her plan link’s change', async () => {
    const w = await setup();
    const out = value(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'in_progress')));
    expect(out.snapshot.value.reviews).toEqual([]);
    const activity = (await stored(w)).activities.find((a) => a.id === w.ids.theirs)!;
    expect(activity).toMatchObject({ status: 'in_progress', updatedBy: 'Lena Ortiz (by link)' });
    expect(w.deps.events.events.map((e) => [e.command, e.actorKind, e.entityIds])).toEqual([
      ['maps.change', 'link', [w.ids.litMap, w.ids.theirs, w.links.lena]],
    ]);
    // The company's partner alerts see the same as for a change by the plan link.
    expect(w.deps.mapEvents.rows).toMatchObject([
      { mapId: w.ids.litMap, entityType: 'activity', entityId: w.ids.theirs, action: 'status_changed', actorRef: w.links.lena },
    ]);
  });

  it('refuses our side with the plan’s own reason, as invalid, writing nothing', async () => {
    const w = await setup();
    const before = await stored(w);
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.ours, 'done')))
      .toEqual({ ok: false, error: 'invalid', message: 'This activity belongs to the other side' });
    expect(await changePlanInView(w.deps, w.lena, {
      mapId: w.ids.litMap, change: { kind: 'update', entity: 'objective', id: w.ids.ourGoal, patch: { statement: 'Changed' } },
    })).toEqual({ ok: false, error: 'invalid', message: 'This objective belongs to the other side' });
    expect(await changePlanInView(w.deps, w.lena, { mapId: w.ids.litMap, change: { kind: 'updateInfo', patch: { horizonDays: 30 } } }))
      .toMatchObject({ ok: false, error: 'invalid' });
    expect(await stored(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('after the partner type’s exit, the plan is read only', async () => {
    const w = await setup();
    value(await changePartner(w.deps, owner, { companyId: COMPANY, change: { kind: 'markSigned', partnerId: 'p_res001', signedDate: '2026-10-01' } }));
    value(await changePartner(w.deps, owner, { companyId: COMPANY, change: { kind: 'markExited', partnerId: 'p_res001', exitedDate: '2026-11-27', reason: 'Moved on' } }));
    w.deps.events.events.length = 0;
    const before = await stored(w);
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done')))
      .toEqual({ ok: false, error: 'invalid', message: COPY.MAP_READ_ONLY_AFTER_EXIT });
    expect(await stored(w)).toEqual(before);
    expect(value(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).read.record.stage).toBe('exit');
  });

  it('her Undo with her save’s token puts back the date it replaced and her row’s stamp, in her own plan (issue 16)', async () => {
    const w = await setup();
    const before = (await stored(w)).activities.find((a) => a.id === w.ids.theirs)!;
    w.deps.clock = () => '2026-11-27T10:00:00.000Z';
    const done = value(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done')));
    expect(done).toMatchObject({ lastProgressAt: '2026-11-27T10:00:00.000Z', undoToken: expect.any(String) });
    w.deps.clock = () => '2026-11-27T10:01:00.000Z';
    const back = value(await changePlanInView(w.deps, w.lena, {
      mapId: w.ids.litMap,
      change: { kind: 'update', entity: 'activity', id: w.ids.theirs, patch: { status: before.status }, expectedUpdatedAt: done.lastProgressAt },
      undo: { token: done.undoToken, row: { updatedAt: before.updatedAt, updatedBy: before.updatedBy } },
    }));
    expect(back.lastProgressAt).toBe(NOW);
    expect((await w.deps.directory.map(w.ids.litMap))!.lastChangeAt).toBe(NOW);
    expect((await stored(w)).activities.find((a) => a.id === w.ids.theirs)).toEqual(before);
  });

  it('her Undo with a token that isn’t her last save’s puts nothing back: it counts as a save now', async () => {
    const w = await setup();
    w.deps.clock = () => '2026-11-27T10:00:00.000Z';
    const done = value(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done')));
    // Another save since hers: her token no longer names the plan's last save.
    w.deps.clock = () => '2026-11-27T10:01:00.000Z';
    value(await changePlanInView(w.deps, w.lena, { mapId: w.ids.litMap, change: { kind: 'update', entity: 'activity', id: w.ids.theirs, patch: { note: 'Booked' } } }));
    w.deps.clock = () => '2026-11-27T10:02:00.000Z';
    const back = value(await changePlanInView(w.deps, w.lena, { ...statusOf(w, w.ids.theirs, 'not_started'), undo: { token: done.undoToken } }));
    expect(back.lastProgressAt).toBe('2026-11-27T10:02:00.000Z');
    expect((await w.deps.directory.map(w.ids.litMap))!.lastChangeAt).toBe('2026-11-27T10:02:00.000Z');
    expect(await changePlanInView(w.deps, w.lena, { ...statusOf(w, w.ids.theirs, 'done'), undo: { wrote: NOW, restore: NOW } }))
      .toMatchObject({ ok: false, error: 'invalid' });
  });

  it('never takes the person or the side from the input', async () => {
    const w = await setup();
    expect(await changePlanInView(w.deps, w.lena, { ...statusOf(w, w.ids.ours, 'done'), side: 'us' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await changePlanInView(w.deps, w.lena, { ...statusOf(w, w.ids.ours, 'done'), personId: w.ids.benItoInLit }))
      .toMatchObject({ ok: false, error: 'invalid' });
    expect(w.deps.events.events).toEqual([]);
  });
});

describe('the plan leaves the view', () => {
  const both = async (w: World) => [
    await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap }),
    await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done')),
  ];

  it('when her plan link is revoked', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    expect(await both(w)).toEqual([PLAN_GONE, PLAN_GONE]);
  });

  it('when her row in the MAP’s People is removed', async () => {
    const w = await setup();
    value(await changeMap(w.deps, owner, { mapId: w.ids.litMap, change: { kind: 'delete', entity: 'person', id: w.ids.lenaInMap } }));
    w.deps.events.events.length = 0;
    expect(await both(w)).toEqual([PLAN_GONE, PLAN_GONE]);
    expect(w.deps.events.events).toEqual([]);
  });

  it('when her address in the MAP’s People is changed', async () => {
    const w = await setup();
    value(await changeMap(w.deps, owner, {
      mapId: w.ids.litMap, change: { kind: 'update', entity: 'person', id: w.ids.lenaInMap, patch: { email: 'lena@litware.example' } },
    }));
    w.deps.events.events.length = 0;
    const before = await stored(w);
    expect(await both(w)).toEqual([PLAN_GONE, PLAN_GONE]);
    expect(await stored(w)).toEqual(before);
  });

  it('when the MAP is deleted', async () => {
    const w = await setup();
    value(await deleteMap(w.deps, owner, { mapId: w.ids.litMap }));
    expect(await both(w)).toEqual([PLAN_GONE, PLAN_GONE]);
  });

  it('not when her personal link has no tick left: the plan is not a tick', async () => {
    const w = await setup();
    value(await setPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', access: [] }));
    const noTick = { ...w.lena, access: [] };
    expect((await readPlanInView(w.deps, noTick, { mapId: w.ids.litMap })).ok).toBe(true);
    expect((await changePlanInView(w.deps, noTick, statusOf(w, w.ids.theirs, 'done'))).ok).toBe(true);
  });
});

describe('a link gone between the check and the write', () => {
  it('her plan link revoked after the check: no longer shared, nothing written', async () => {
    const w = await setup();
    const list = w.deps.mapLinks.listForMap.bind(w.deps.mapLinks);
    // The owner revokes it the moment after the check read the links.
    vi.spyOn(w.deps.mapLinks, 'listForMap').mockImplementation(async (mapId: string): Promise<MapLink[]> => {
      const links = await list(mapId);
      await w.deps.mapLinks.revokePerson(w.ids.litMap, w.ids.lenaInMap, NOW);
      return links;
    });
    const before = await stored(w);
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done'))).toEqual(PLAN_GONE);
    expect(await stored(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
    expect(w.deps.mapEvents.rows).toEqual([]);
  });

  it('her personal link turned off after the check: forbidden, nothing written', async () => {
    const w = await setup();
    const get = w.deps.partnerLinks.get.bind(w.deps.partnerLinks);
    let calls = 0;
    vi.spyOn(w.deps.partnerLinks, 'get').mockImplementation(async (id: string) => {
      const link = await get(id);
      calls += 1;
      return calls >= 2 && link ? { ...link, turnedOffAt: NOW } : link;
    });
    const before = await stored(w);
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done'))).toMatchObject({ ok: false, error: 'forbidden' });
    expect(calls).toBe(2);
    expect(await stored(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
    expect(w.deps.mapEvents.rows).toEqual([]);
  });
});

describe('her access gone', () => {
  it('after Turn off', async () => {
    const w = await setup();
    value(await turnOffPartnerAccess(w.deps, owner, { companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01' }));
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done'))).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('after her address in Partners’ People is changed', async () => {
    const w = await setup();
    value(await changePartner(w.deps, owner, {
      companyId: COMPANY, change: { kind: 'update', entity: 'person', id: 'e_lena01', patch: { email: 'lena@litware.example' } },
    }));
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done'))).toMatchObject({ ok: false, error: 'forbidden' });
  });
});

describe('another company’s plan', () => {
  it('Sara’s MAP is never Lena’s, nor Lena’s Sara’s', async () => {
    const w = await setup();
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.fabMap })).toEqual(PLAN_GONE);
    expect(await changePlanInView(w.deps, w.lena, { mapId: w.ids.fabMap, change: { kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } } }))
      .toEqual(PLAN_GONE);
    expect(await readPlanInView(w.deps, w.sara, { mapId: w.ids.litMap })).toEqual(PLAN_GONE);
    expect((await readPlanInView(w.deps, w.sara, { mapId: w.ids.fabMap })).ok).toBe(true);
  });

  it('a person of Litware without a plan link of their own does not get Lena’s', async () => {
    const w = await setup();
    expect(await readPlanInView(w.deps, w.ben, { mapId: w.ids.litMap })).toEqual(PLAN_GONE);
  });

  it('an our-side plan link with Lena’s address is never used', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    value(await changeMap(w.deps, owner, {
      mapId: w.ids.litMap, change: { kind: 'update', entity: 'person', id: w.ids.benItoInLit, patch: { email: 'lena.ortiz@example.com' } },
    }));
    expect(value(await shareMap(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.benItoInLit })).side).toBe('us');
    w.deps.events.events.length = 0;
    const before = await stored(w);
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).toEqual(PLAN_GONE);
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.ours, 'done'))).toEqual(PLAN_GONE);
    expect(await stored(w)).toEqual(before);
  });

  it('a MAP of another owner, even with a plan link for her address', async () => {
    const w = await setup();
    await w.deps.directory.addMap({
      mapId: 'map_bert000001', fileId: 'f_bert', ownerUserId: 'u_bert', companyId: COMPANY, partnerId: 'p_ref001', partnerType: 'referral',
      displayName: 'Litware Group as referral', createdAt: NOW, startedOn: '2026-11-27',
    });
    await w.deps.mapLinks.create({
      id: 'ml_bert00000000001', mapId: 'map_bert000001', ownerUserId: 'u_bert', personId: w.ids.lenaInMap, side: 'partner',
      emailHash: emailHash('lena.ortiz@example.com'), createdAt: NOW, tokenHash: hashToken(newToken()),
    });
    expect(await readPlanInView(w.deps, w.lena, { mapId: 'map_bert000001' })).toEqual(PLAN_GONE);
    expect(await readPlanInView(w.deps, w.lena, { mapId: 'map_none000001' })).toEqual(PLAN_GONE);
  });

  it('a plan link of another owner on her own MAP is not hers', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    await w.deps.mapLinks.create({
      id: 'ml_bert00000000002', mapId: w.ids.litMap, ownerUserId: 'u_bert', personId: w.ids.lenaInMap, side: 'partner',
      emailHash: emailHash('lena.ortiz@example.com'), createdAt: NOW, tokenHash: hashToken(newToken()),
    });
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).toEqual(PLAN_GONE);
  });
});

describe('two plan links for her address', () => {
  /** A newer plan link for Lena's address whose person is no longer in the MAP's People (a row added again, then gone). */
  const newerOfAGoneRow = async (w: World) => w.deps.mapLinks.create({
    id: 'ml_gone00000000001', mapId: w.ids.litMap, ownerUserId: 'u_anna', personId: 'mp_gone000001', side: 'partner',
    emailHash: emailHash('lena.ortiz@example.com'), createdAt: '2026-11-27T10:00:00.000Z', tokenHash: hashToken(newToken()),
  });

  it('the newest link whose person is still in People is hers, not the newest of all', async () => {
    const w = await setup();
    await newerOfAGoneRow(w);
    const out = value(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap }));
    expect(out.personId).toBe(w.ids.lenaInMap);
    value(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'in_progress')));
    expect(w.deps.events.events.map((e) => e.entityIds)).toEqual([[w.ids.litMap, w.ids.theirs, w.links.lena]]);
  });

  it('the menu offers the plan the page opens', async () => {
    const w = await setup();
    await newerOfAGoneRow(w);
    expect(value(await readPartnerView(w.deps, w.lena, {})).plans.map((p) => p.mapId)).toEqual([w.ids.litMap]);
    expect((await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).ok).toBe(true);
  });

  it('with no link whose person is in People, the plan is no longer shared', async () => {
    const w = await setup();
    value(await revokeMapLinks(w.deps, owner, { mapId: w.ids.litMap, personId: w.ids.lenaInMap }));
    await newerOfAGoneRow(w);
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap })).toEqual(PLAN_GONE);
  });
});

describe('planLinksOf: one rule for who holds a plan', () => {
  it('this MAP’s, this owner’s, partner side, not revoked, the address hash given; newest first', () => {
    const base = { mapId: 'map_a', ownerUserId: 'u_anna', personId: 'mp_1', side: 'partner' as const, emailHash: 'h', lastUsedAt: null, revokedAt: null };
    const links: MapLink[] = [
      { ...base, id: 'old', createdAt: '2026-11-01T00:00:00.000Z' },
      { ...base, id: 'new', createdAt: '2026-11-20T00:00:00.000Z' },
      { ...base, id: 'revoked', createdAt: '2026-11-21T00:00:00.000Z', revokedAt: '2026-11-22T00:00:00.000Z' },
      { ...base, id: 'ours', createdAt: '2026-11-21T00:00:00.000Z', side: 'us' },
      { ...base, id: 'other-hash', createdAt: '2026-11-21T00:00:00.000Z', emailHash: 'x' },
      { ...base, id: 'other-owner', createdAt: '2026-11-21T00:00:00.000Z', ownerUserId: 'u_bert' },
      { ...base, id: 'other-map', createdAt: '2026-11-21T00:00:00.000Z', mapId: 'map_b' },
    ];
    expect(planLinksOf(links, { mapId: 'map_a', ownerUserId: 'u_anna', emailHash: 'h' }).map((l) => l.id)).toEqual(['new', 'old']);
  });
});

describe('a store that refuses the save', () => {
  it('a store’s forbidden is unavailable, never forbidden or invalid', async () => {
    const w = await setup();
    vi.spyOn(w.deps.maps, 'apply').mockResolvedValue({ ok: false, error: 'forbidden', message: 'Google refused anna@owner.example' });
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done')))
      .toEqual({ ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE });
    expect(w.deps.events.events).toEqual([]);
  });

  it('the plan’s own refusals keep their words', async () => {
    const w = await setup();
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.ours, 'done')))
      .toEqual({ ok: false, error: 'invalid', message: 'This activity belongs to the other side' });
  });

  it('a Partners store’s forbidden inside the save is unavailable too, never invalid with the store’s words', async () => {
    const w = await setup();
    const read = w.deps.partnerBooks.read.bind(w.deps.partnerBooks);
    let calls = 0;
    // The person's own check reads Partners first and passes; the save's own read of the partner record is refused.
    vi.spyOn(w.deps.partnerBooks, 'read').mockImplementation(async (ref) => (++calls === 1 ? read(ref) : { ok: false, error: 'forbidden', message: 'Google refused anna@owner.example' }));
    const before = await stored(w);
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done')))
      .toEqual({ ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE });
    expect(calls).toBeGreaterThan(1);
    expect(await stored(w)).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });
});

describe('the owner’s Google access broken (`auth`)', () => {
  const AUTH = { ok: false as const, error: 'auth' as const, message: 'Reconnect Google for anna@owner.example' };

  it('a broken Partners read answers unavailable, never `auth`, and names no plan to pause, whatever plan id is sent', async () => {
    const w = await setup();
    vi.spyOn(w.deps.partnerBooks, 'read').mockResolvedValue(AUTH);
    const UNAVAILABLE = { ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE };
    // Sara's plan, another company's, and Lena's own: the person's standing fails before any plan is shown to be hers.
    for (const mapId of [w.ids.fabMap, w.ids.litMap]) {
      expect(await readPlanInView(w.deps, w.lena, { mapId })).toEqual(UNAVAILABLE);
      expect(await changePlanInView(w.deps, w.lena, { ...statusOf(w, w.ids.theirs, 'done'), mapId })).toEqual(UNAVAILABLE);
    }
    expect(w.deps.events.events).toEqual([]);
    expect(w.deps.mapEvents.rows).toEqual([]);
  });

  it('her own plan’s file answering `auth` keeps the code and names that plan to pause', async () => {
    const w = await setup();
    const read = w.deps.maps.read.bind(w.deps.maps);
    vi.spyOn(w.deps.maps, 'read').mockResolvedValueOnce(AUTH);
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.litMap }))
      .toEqual({ ok: false, error: 'auth', message: COPY.PARTNER_VIEW_UNAVAILABLE, pauseMapId: w.ids.litMap });
    vi.spyOn(w.deps.maps, 'read').mockImplementation(read);
    vi.spyOn(w.deps.maps, 'apply').mockResolvedValue(AUTH);
    expect(await changePlanInView(w.deps, w.lena, statusOf(w, w.ids.theirs, 'done')))
      .toEqual({ ok: false, error: 'auth', message: COPY.PARTNER_VIEW_UNAVAILABLE, pauseMapId: w.ids.litMap });
    expect(w.deps.events.events).toEqual([]);
  });

  it('another company’s plan whose file would answer `auth` is no longer shared: it is never read', async () => {
    const w = await setup();
    const read = vi.spyOn(w.deps.maps, 'read').mockResolvedValue(AUTH);
    expect(await readPlanInView(w.deps, w.lena, { mapId: w.ids.fabMap })).toEqual(PLAN_GONE);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('nobody else', () => {
  it('an owner, an agent or a plan link holder runs neither', async () => {
    const w = await setup();
    const agent: Actor = { kind: 'agent', userId: 'u_anna', displayName: 'Anna', agentName: 'Claude', level: 'propose', via: { kind: 'app', clientId: 'c_1' } };
    for (const actor of [owner, agent, lenasLink(w)]) {
      expect(await readPlanInView(w.deps, actor, { mapId: w.ids.litMap })).toMatchObject({ ok: false, error: 'forbidden' });
      expect(await changePlanInView(w.deps, actor, statusOf(w, w.ids.theirs, 'done'))).toMatchObject({ ok: false, error: 'forbidden' });
    }
    expect(w.deps.events.events).toEqual([]);
  });
});
