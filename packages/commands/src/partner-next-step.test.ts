// The partner's owner of a deal changes its next step from their own page (plan decision 12): the one write from outside
// the company in the joint pipeline. Every refusal is tested as hard as the write: another person's deal, another
// company's, another partner type's, a closed one, a removed one, a partnership that ended, a link turned off or a person
// removed between the check and the write, a next step changed since. Each writes nothing and records no event.
import { describe, expect, it, vi } from 'vitest';
import type { Deal, PartnerAccess, Registration } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Actor, PartnerPersonActor } from './actor';
import { addDeal, changeDeal, removeDeal } from './deals';
import { emailHash } from './map-links';
import { changeNextStepInView, mayChangeNextStep, NEXT_STEP_LIMITS } from './partner-next-step';
import { readMyRegistrations, submitRegistration } from './partner-page';
import { readSharedDeals } from './partner-view';
import { changePartner, readPartners } from './partners';
import { acceptRegistration } from './registrations';
import { hashToken, newToken } from './share-tokens';
import { makeTestDeps } from './testing';

const NOW = '2026-11-27T09:30:00.000Z';
/** When the change is made: the deals were added at NOW. */
const LATER = '2026-11-27T10:15:00.000Z';
const COMPANY = 'co_test000001';
const owner: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const ALL = ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'] as const;
const DAY_MS = 86_400_000;
const ip = { ip: '203.0.113.9' };

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

const personActor = (personId: string, linkId: string, accountId: string, access: readonly string[]): PartnerPersonActor => ({
  kind: 'partnerPerson', userId: 'u_anna', linkId, companyId: COMPANY, accountId, personId, access: access as PartnerPersonActor['access'], name: '',
});

/**
 * Anna's company: Litware Group (reseller p_res001 signed, referral p_ref001 not; Lena Ortiz the seller, Ben Kim the
 * contact) and Fabrikam (reseller p_fab001 signed; Sara Diaz). Deals: Northwind (p_res001, open, Lena the partner's owner,
 * "Demo on Friday"), Contoso Retail (p_ref001, won), Tailspin (p_fab001, open, Sara the partner's owner). Links: Ben all
 * four ticks, Lena Register deals, Sara all four.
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
  for (const partnerId of ['p_res001', 'p_fab001']) {
    value(await changePartner(deps, owner, { companyId: COMPANY, change: { kind: 'markSigned', partnerId, signedDate: '2026-10-01' } }));
  }
  const partners = (await deps.directory.partnerBook(COMPANY))!;
  const deal = async (values: Record<string, unknown>) => value(await addDeal(deps, owner, { companyId: COMPANY, values })).entityId!;
  const northwind = await deal({
    partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', value: 12000, status: 'open', broughtBy: 'partner',
    ourOwner: 'Anna', partnerOwnerId: 'e_lena01', nextStep: 'Demo on Friday',
  });
  const contosoRetail = await deal({ partnerId: 'p_ref001', customer: 'Contoso Retail', status: 'won', closedOn: '2026-11-10', broughtBy: 'us' });
  const tailspin = await deal({ partnerId: 'p_fab001', customer: 'Tailspin', status: 'open', broughtBy: 'partner', partnerOwnerId: 'e_sara01', nextStep: 'Send the terms' });
  const dealsFile = (await deps.directory.dealBook(COMPANY))!;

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

  deps.clock = () => LATER;
  deps.events.events.length = 0;
  const book = async () => {
    const read = await deps.dealBooks.read({ fileId: dealsFile.fileId });
    if (!read.ok) throw new Error('book');
    return read.snapshot.value;
  };
  const dealOf = async (id: string): Promise<Deal | undefined> => (await book()).deals.find((d) => d.id === id);
  /** Lena's link and session tick `access`. */
  const tickLena = async (access: readonly PartnerAccess[]) => {
    await deps.partnerLinks.setAccess('pl_lena000000000001', access);
    return personActor('e_lena01', 'pl_lena000000000001', 'a_lit001', access);
  };
  return { deps, ben, lena, sara, partners, dealsFile, book, dealOf, tickLena, ids: { northwind, contosoRetail, tailspin } };
}
type World = Awaited<ReturnType<typeof setup>>;

/** Northwind's next step from "Demo on Friday" to `nextStep`. */
const northwindTo = (w: World, nextStep = 'Call on Monday', over: Record<string, unknown> = {}) => ({
  dealId: w.ids.northwind, nextStep, expectedNextStep: 'Demo on Friday', ...over,
});

/** The Partners file changed in the store, as a hand edit does: the sweep does not run. */
async function editPartners(w: World, change: Record<string, unknown>) {
  const out = await w.deps.partnerBooks.apply({ fileId: w.partners.fileId }, change as never, { now: NOW, actor: 'Hand' });
  if (!out.ok) throw new Error(`edit ${JSON.stringify(out)}`);
}

/** `run` is refused as `expected`, and the Deals file and the events stay as they were. */
async function refusedWritingNothing(w: World, run: () => Promise<unknown>, expected: Record<string, unknown>, name = '') {
  const before = await w.book();
  const events = w.deps.events.events.length;
  expect(await run(), name).toEqual(expected);
  expect(await w.book(), name).toEqual(before);
  expect(w.deps.events.events, name).toHaveLength(events);
}

const GONE = { ok: false, error: 'not_found', message: COPY.PARTNER_DEAL_GONE };
const NOT_YOURS = { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_YOURS };
const CLOSED = { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_CLOSED };
const NOT_RUNNING = { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_RUNNING };
const CHANGED = { ok: false, error: 'conflict', message: COPY.PARTNER_NEXT_STEP_CHANGED };
const UNAVAILABLE = { ok: false, error: 'unavailable', message: COPY.PARTNER_NEXT_STEP_UNAVAILABLE };
const FORBIDDEN = { ok: false, error: 'forbidden', message: COPY.FORBIDDEN };

describe('changeNextStepInView', () => {
  it('Lena changes Northwind’s next step: stored, signed with her name, one ids-only event', async () => {
    const w = await setup();
    const before = (await w.dealOf(w.ids.northwind))!;
    expect(value(await changeNextStepInView(w.deps, w.lena, northwindTo(w, '  Call on Monday  '), ip))).toEqual({ nextStep: 'Call on Monday' });
    const after = (await w.dealOf(w.ids.northwind))!;
    expect(after).toEqual({ ...before, nextStep: 'Call on Monday', updatedAt: LATER, updatedBy: 'Lena Ortiz (by link)' });
    // The company's row says who: "Last updated by Lena Ortiz (by link)."
    expect(COPY.DEAL_LAST_UPDATED_BY(after.updatedBy)).toBe('Last updated by Lena Ortiz (by link).');
    expect(w.deps.events.events).toEqual([expect.objectContaining({
      command: 'partnerView.nextStep', entityIds: [w.ids.northwind], actorKind: 'partnerPerson', actorUserId: 'u_anna', fileId: w.dealsFile.fileId,
    })]);
    expect(JSON.stringify(w.deps.events.events)).not.toMatch(/Call on Monday|Demo on Friday|Northwind|Lena/);
  });

  it('either deal tick, no other', async () => {
    const shared = await setup();
    expect(value(await changeNextStepInView(shared.deps, await shared.tickLena(['sharedDeals']), northwindTo(shared), ip))).toEqual({ nextStep: 'Call on Monday' });
    for (const access of [['businessCase', 'reviewSummaries'], []] as const) {
      const w = await setup();
      const lena = await w.tickLena(access);
      await refusedWritingNothing(w, () => changeNextStepInView(w.deps, lena, northwindTo(w), ip), FORBIDDEN, access.join());
    }
  });

  it('only the deal’s partner’s owner', async () => {
    const w = await setup();
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.ben, northwindTo(w), ip), NOT_YOURS);
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { partnerOwnerId: 'e_benk01' } }));
    w.deps.events.events.length = 0;
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, northwindTo(w), ip), NOT_YOURS);
    expect(value(await changeNextStepInView(w.deps, w.ben, northwindTo(w), ip))).toEqual({ nextStep: 'Call on Monday' });
    expect((await w.dealOf(w.ids.northwind))!.updatedBy).toBe('Ben Kim (by link)');
  });

  it('only an open deal of a running partner type of their own company', async () => {
    const won = await setup();
    value(await changeDeal(won.deps, owner, { companyId: COMPANY, id: won.ids.northwind, patch: { status: 'won' } }));
    await refusedWritingNothing(won, () => changeNextStepInView(won.deps, won.lena, northwindTo(won), ip), CLOSED);

    // Contoso Retail: a partner type not signed (and the deal won), with Lena named its owner by a store write.
    const unsigned = await setup();
    const named = await unsigned.deps.dealBooks.apply({ fileId: unsigned.dealsFile.fileId }, {
      kind: 'update', id: unsigned.ids.contosoRetail, patch: { partnerOwnerId: 'e_lena01', nextStep: 'Renewal call' },
    }, { now: NOW, actor: 'Hand' });
    expect(named.ok).toBe(true);
    await refusedWritingNothing(unsigned, () => changeNextStepInView(unsigned.deps, unsigned.lena, {
      dealId: unsigned.ids.contosoRetail, nextStep: 'x', expectedNextStep: 'Renewal call',
    }, ip), NOT_RUNNING);

    const exited = await setup();
    await editPartners(exited, { kind: 'markExited', partnerId: 'p_res001', exitedDate: '2026-11-20', reason: 'Ended' });
    await refusedWritingNothing(exited, () => changeNextStepInView(exited.deps, exited.lena, northwindTo(exited), ip), NOT_RUNNING);

    // Tailspin is Fabrikam's: not found for Lena, even with Sara's next step known and Lena all four ticks.
    const other = await setup();
    const lena = await other.tickLena(ALL);
    await refusedWritingNothing(other, () => changeNextStepInView(other.deps, lena, {
      dealId: other.ids.tailspin, nextStep: 'x', expectedNextStep: 'Send the terms',
    }, ip), GONE, 'Tailspin');
    await refusedWritingNothing(other, () => changeNextStepInView(other.deps, lena, northwindTo(other, 'x', { dealId: 'd_zzzzzz' }), ip), GONE, 'unknown');
    value(await removeDeal(other.deps, owner, { companyId: COMPANY, id: other.ids.northwind }));
    other.deps.events.events.length = 0;
    await refusedWritingNothing(other, () => changeNextStepInView(other.deps, lena, northwindTo(other), ip), GONE, 'removed');
  });

  it('a partner type taken out of Partners takes its deals out of reach', async () => {
    const w = await setup();
    await editPartners(w, { kind: 'delete', entity: 'partner', id: 'p_res001' });
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, northwindTo(w), ip), GONE);
  });

  it('a next step changed since is a conflict, judged on the file as the write reads it', async () => {
    const w = await setup();
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, northwindTo(w, 'x', { expectedNextStep: 'Old' }), ip), CHANGED);

    // The company changes it between the command's read and its write.
    const race = await setup();
    const apply = race.deps.dealBooks.apply.bind(race.deps.dealBooks);
    vi.spyOn(race.deps.dealBooks, 'apply').mockImplementationOnce(async (ref, change, at) => {
      value(await changeDeal(race.deps, owner, { companyId: COMPANY, id: race.ids.northwind, patch: { nextStep: 'Demo moved to Monday' } }));
      return apply(ref, change, at);
    });
    expect(await changeNextStepInView(race.deps, race.lena, northwindTo(race), ip)).toEqual(CHANGED);
    expect((await race.dealOf(race.ids.northwind))).toMatchObject({ nextStep: 'Demo moved to Monday', updatedBy: 'Anna' });
    expect(race.deps.events.events.map((e) => e.command)).toEqual(['deals.change']);
  });

  it('a stage moved meanwhile is no conflict, and the stage stays as moved', async () => {
    const w = await setup();
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { stage: 'negotiation' } }));
    expect(value(await changeNextStepInView(w.deps, w.lena, northwindTo(w), ip))).toEqual({ nextStep: 'Call on Monday' });
    expect(await w.dealOf(w.ids.northwind)).toMatchObject({ stage: 'negotiation', nextStep: 'Call on Monday' });
  });

  it('a next step over 300 characters is refused at its field', async () => {
    const w = await setup();
    const before = await w.book();
    expect(await changeNextStepInView(w.deps, w.lena, northwindTo(w, 'x'.repeat(301)), ip)).toMatchObject({
      ok: false, error: 'invalid', fieldErrors: { nextStep: COPY.DEAL_TOO_LONG(300) },
    });
    expect(await w.book()).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('a next step too long even for the body (over 1000 characters) is refused at its field too, in the same words', async () => {
    const w = await setup();
    for (const nextStep of ['x'.repeat(1001), 'x'.repeat(5000)]) {
      await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, northwindTo(w, nextStep), ip), {
        ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { nextStep: COPY.DEAL_TOO_LONG(300) },
      }, `${nextStep.length}`);
    }
    // With anything else wrong in the body as well, it is the body that is refused, with no field named.
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, { ...northwindTo(w, 'x'.repeat(1001)), companyId: COMPANY }, ip), {
      ok: false, error: 'invalid', message: COPY.FIX_FIELDS,
    });
  });

  it('a link turned off between the check and the write writes nothing', async () => {
    const w = await setup();
    const get = w.deps.partnerLinks.get.bind(w.deps.partnerLinks);
    let calls = 0;
    vi.spyOn(w.deps.partnerLinks, 'get').mockImplementation(async (id: string) => {
      const link = await get(id);
      calls += 1;
      return calls >= 2 && link ? { ...link, turnedOffAt: LATER } : link;
    });
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, northwindTo(w), ip), FORBIDDEN);
    expect(calls).toBe(2);
  });

  it('both deal ticks gone between the check and the write writes nothing; one left is enough', async () => {
    const w = await setup();
    const lena = await w.tickLena(['registerDeals', 'sharedDeals']);
    const get = w.deps.partnerLinks.get.bind(w.deps.partnerLinks);
    let calls = 0;
    vi.spyOn(w.deps.partnerLinks, 'get').mockImplementation(async (id: string) => {
      const link = await get(id);
      calls += 1;
      return calls >= 2 && link ? { ...link, access: ['businessCase'] } : link;
    });
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, lena, northwindTo(w), ip), FORBIDDEN);

    const one = await setup();
    const both = await one.tickLena(['registerDeals', 'sharedDeals']);
    const oneGet = one.deps.partnerLinks.get.bind(one.deps.partnerLinks);
    let oneCalls = 0;
    vi.spyOn(one.deps.partnerLinks, 'get').mockImplementation(async (id: string) => {
      const link = await oneGet(id);
      oneCalls += 1;
      return oneCalls >= 2 && link ? { ...link, access: ['sharedDeals'] } : link;
    });
    expect((await changeNextStepInView(one.deps, both, northwindTo(one), ip)).ok).toBe(true);
  });

  it('a person the company removes from People between the check and the write writes nothing', async () => {
    const w = await setup();
    // The command reads the Deals file after the person's checks; the company takes Lena out of People just then, and
    // its write of Partners turns her link off (the sweep).
    const before = await w.book();
    const read = w.deps.dealBooks.read.bind(w.deps.dealBooks);
    vi.spyOn(w.deps.dealBooks, 'read').mockImplementationOnce(async (ref) => {
      value(await changePartner(w.deps, owner, { companyId: COMPANY, change: { kind: 'delete', entity: 'person', id: 'e_lena01' } }));
      w.deps.events.events.length = 0;
      return read(ref);
    });
    expect(await changeNextStepInView(w.deps, w.lena, northwindTo(w), ip)).toEqual(FORBIDDEN);
    expect((await w.deps.partnerLinks.get('pl_lena000000000001'))!.turnedOffAt).not.toBeNull();
    expect(await w.book()).toEqual(before);
    expect(w.deps.events.events).toEqual([]);
  });

  it('access gone is forbidden; a file that can’t be used is not', async () => {
    const gone = await setup();
    await editPartners(gone, { kind: 'delete', entity: 'person', id: 'e_lena01' });
    await refusedWritingNothing(gone, () => changeNextStepInView(gone.deps, gone.lena, northwindTo(gone), ip), FORBIDDEN, 'gone');

    const moved = await setup();
    await editPartners(moved, { kind: 'update', entity: 'person', id: 'e_lena01', patch: { email: 'lena.o@example.com' } });
    await refusedWritingNothing(moved, () => changeNextStepInView(moved.deps, moved.lena, northwindTo(moved), ip), FORBIDDEN, 'email');

    const idle = await setup();
    idle.deps.clock = () => new Date(Date.parse(NOW) + 91 * DAY_MS).toISOString();
    await refusedWritingNothing(idle, () => changeNextStepInView(idle.deps, idle.lena, northwindTo(idle), ip), FORBIDDEN, 'idle');

    const off = await setup();
    await off.deps.partnerLinks.turnOffLink('pl_lena000000000001', LATER);
    await refusedWritingNothing(off, () => changeNextStepInView(off.deps, off.lena, northwindTo(off), ip), FORBIDDEN, 'off');

    const others = await setup();
    const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
      kind: 'agent', userId: 'u_anna', displayName: 'Anna', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_1' },
    });
    const planLink: Actor = { kind: 'link', userId: 'u_anna', linkId: 'ml_1', mapId: 'map_aaaaaaaaaa', personId: 'e_lena01', side: 'partner', name: 'Lena' };
    for (const actor of [owner, agent('read'), agent('change'), agent('propose'), planLink]) {
      await refusedWritingNothing(others, () => changeNextStepInView(others.deps, actor, northwindTo(others), ip), FORBIDDEN, actor.kind);
    }

    const otherOwner = await setup();
    await otherOwner.deps.directory.removeDealBook({ companyId: COMPANY, fileId: otherOwner.dealsFile.fileId });
    await otherOwner.deps.directory.addDealBook({ companyId: COMPANY, ownerUserId: 'u_other', fileId: otherOwner.dealsFile.fileId });
    await refusedWritingNothing(otherOwner, () => changeNextStepInView(otherOwner.deps, otherOwner.lena, northwindTo(otherOwner), ip), {
      ok: false, error: 'file_not_found', message: COPY.PARTNER_NEXT_STEP_UNAVAILABLE,
    }, 'another owner');

    const none = await setup();
    await none.deps.directory.removeDealBook({ companyId: COMPANY, fileId: none.dealsFile.fileId });
    expect(await changeNextStepInView(none.deps, none.lena, northwindTo(none), ip)).toEqual({
      ok: false, error: 'file_not_found', message: COPY.PARTNER_NEXT_STEP_UNAVAILABLE,
    });
    expect(await none.deps.directory.dealBook(COMPANY)).toBeNull();

    for (const error of ['forbidden', 'unavailable', 'auth'] as const) {
      const refusedRead = await setup();
      vi.spyOn(refusedRead.deps.dealBooks, 'read').mockResolvedValue({ ok: false, error, message: 'Google says no to anna@contoso.example.' });
      const answer = await changeNextStepInView(refusedRead.deps, refusedRead.lena, northwindTo(refusedRead), ip);
      expect(answer, `read ${error}`).toEqual({ ...UNAVAILABLE, error: error === 'forbidden' ? 'unavailable' : error });
      expect(refusedRead.deps.events.events).toEqual([]);

      // A Partners file the store refuses while the person's standing is checked: the save's words too.
      const refusedPartners = await setup();
      vi.spyOn(refusedPartners.deps.partnerBooks, 'read').mockResolvedValue({ ok: false, error, message: 'Google says no to anna@contoso.example.' });
      await refusedWritingNothing(refusedPartners, () => changeNextStepInView(refusedPartners.deps, refusedPartners.lena, northwindTo(refusedPartners), ip), {
        ...UNAVAILABLE, error: error === 'forbidden' ? 'unavailable' : error,
      }, `partners ${error}`);

      const refusedWrite = await setup();
      vi.spyOn(refusedWrite.deps.dealBooks, 'apply').mockResolvedValue({ ok: false, error, message: 'Google says no to anna@contoso.example.' });
      await refusedWritingNothing(refusedWrite, () => changeNextStepInView(refusedWrite.deps, refusedWrite.lena, northwindTo(refusedWrite), ip), {
        ...UNAVAILABLE, error: error === 'forbidden' ? 'unavailable' : error,
      }, `apply ${error}`);
    }

    // The store's not_found and conflict speak to the person in the view's words, never the company's.
    const storeGone = await setup();
    vi.spyOn(storeGone.deps.dealBooks, 'apply').mockResolvedValue({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(await changeNextStepInView(storeGone.deps, storeGone.lena, northwindTo(storeGone), ip)).toEqual(GONE);
    vi.spyOn(storeGone.deps.dealBooks, 'apply').mockResolvedValue({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(await changeNextStepInView(storeGone.deps, storeGone.lena, northwindTo(storeGone), ip)).toEqual(CHANGED);
    expect(storeGone.deps.events.events).toEqual([]);
  });

  it('the 31st change of one link in an hour and the 61st from one address are refused, writing nothing', async () => {
    const w = await setup();
    expect(NEXT_STEP_LIMITS).toEqual({ perLink: 30, perIp: 60, windowMs: 3_600_000 });
    let last = 'Demo on Friday';
    for (let n = 1; n <= 30; n++) {
      value(await changeNextStepInView(w.deps, w.lena, northwindTo(w, `Call ${n}`, { expectedNextStep: last }), ip));
      last = `Call ${n}`;
    }
    await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, northwindTo(w, 'Call 31', { expectedNextStep: last }), ip), {
      ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_LIMITED,
    });
    expect(w.deps.events.events).toHaveLength(30);
    expect(w.deps.events.events.every((e) => e.command === 'partnerView.nextStep')).toBe(true);

    const other = await setup();
    const key = `nextStep:ip:${hashToken('198.51.100.7')}`;
    for (let n = 0; n < 60; n++) await other.deps.rateLimits.hit(key, 60, 3_600_000, Date.parse(LATER));
    await refusedWritingNothing(other, () => changeNextStepInView(other.deps, other.lena, northwindTo(other), { ip: '198.51.100.7' }), {
      ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_LIMITED,
    });
    // An unknown address counts as one address.
    const unknown = await setup();
    for (let n = 0; n < 60; n++) await unknown.deps.rateLimits.hit(`nextStep:ip:${hashToken('unknown')}`, 60, 3_600_000, Date.parse(LATER));
    expect(await changeNextStepInView(unknown.deps, unknown.lena, northwindTo(unknown), { ip: null })).toMatchObject({ message: COPY.PARTNER_NEXT_STEP_LIMITED });
  });

  it('any other key, or a company id, is invalid', async () => {
    const w = await setup();
    const bad: unknown[] = [
      { ...northwindTo(w), companyId: COMPANY }, { ...northwindTo(w), stage: 'demo' }, { ...northwindTo(w), partnerOwnerId: 'e_benk01' },
      { ...northwindTo(w), partnerId: 'p_res001' }, { ...northwindTo(w), status: 'won' }, { dealId: w.ids.northwind, nextStep: 'x' },
      { ...northwindTo(w), dealId: '' }, { ...northwindTo(w), expectedNextStep: 'x'.repeat(1001) }, { ...northwindTo(w), nextStep: 42 }, null, 'Call on Monday',
    ];
    for (const input of bad) {
      await refusedWritingNothing(w, () => changeNextStepInView(w.deps, w.lena, input, ip), { ok: false, error: 'invalid', message: COPY.FIX_FIELDS }, JSON.stringify(input));
    }
  });
});

describe('the one rule for the button and the write', () => {
  it('readSharedDeals: Change for the deal’s partner’s owner only, while it is open and the partnership runs', async () => {
    const w = await setup();
    const lena = await w.tickLena(['sharedDeals']);
    const northwindFor = async (actor: Actor) => value(await readSharedDeals(w.deps, actor, {})).deals.find((d) => d.id === w.ids.northwind)!;
    expect((await northwindFor(lena)).mayChangeNextStep).toBe(true);
    expect((await northwindFor(w.ben)).mayChangeNextStep).toBe(false);
    expect(value(await readSharedDeals(w.deps, lena, {})).deals.find((d) => d.id === w.ids.contosoRetail)!.mayChangeNextStep).toBe(false);
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { status: 'won' } }));
    expect((await northwindFor(lena)).mayChangeNextStep).toBe(false);

    const exited = await setup();
    const lenaThere = await exited.tickLena(['sharedDeals']);
    await editPartners(exited, { kind: 'markExited', partnerId: 'p_res001', exitedDate: '2026-11-20', reason: 'Ended' });
    expect(value(await readSharedDeals(exited.deps, lenaThere, {})).deals.find((d) => d.id === exited.ids.northwind)!.mayChangeNextStep).toBe(false);
  });

  it('readMyRegistrations: an accepted registration’s deal id, and Change while its registrant is the partner’s owner', async () => {
    const w = await setup();
    const sent = value(await submitRegistration(w.deps, w.lena, {
      partnerId: 'p_res001', customer: 'Fourth Coffee', customerWebsite: 'fourthcoffee.example', workDone: 'Two calls with their IT lead.',
    }, ip)).registration;
    const row = (await w.book()).registrations.find((r: Registration) => r.id === sent.id)!;
    const dealId = value(await acceptRegistration(w.deps, owner, { companyId: COMPANY, id: sent.id, expectedUpdatedAt: row.updatedAt })).dealId;
    const mine = async () => value(await readMyRegistrations(w.deps, w.lena, {})).registrations.find((r) => r.id === sent.id)!.deal!;
    expect(await mine()).toStrictEqual({ id: dealId, status: 'open', stage: 'registered', closedOn: null, nextStep: '', mayChangeNextStep: true });
    // One input shape for both lists: the id from the registration changes the deal's next step.
    expect(value(await changeNextStepInView(w.deps, w.lena, { dealId, nextStep: 'Call on Monday', expectedNextStep: '' }, ip))).toEqual({ nextStep: 'Call on Monday' });
    expect((await mine()).nextStep).toBe('Call on Monday');
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: dealId, patch: { partnerOwnerId: 'e_benk01' } }));
    expect(await mine()).toMatchObject({ id: dealId, mayChangeNextStep: false });
  });

  it('the button and the write agree, deal by deal and person by person', async () => {
    const w = await setup();
    const lena = await w.tickLena(['registerDeals', 'sharedDeals']);
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: w.ids.northwind, patch: { stage: 'demo' } }));
    const named = await w.deps.dealBooks.apply({ fileId: w.dealsFile.fileId }, {
      kind: 'update', id: w.ids.contosoRetail, patch: { partnerOwnerId: 'e_lena01' },
    }, { now: NOW, actor: 'Hand' });
    expect(named.ok).toBe(true);
    for (const actor of [lena, w.ben]) {
      for (const shared of value(await readSharedDeals(w.deps, actor, {})).deals) {
        const out = await changeNextStepInView(w.deps, actor, { dealId: shared.id, nextStep: `${shared.nextStep} again`, expectedNextStep: shared.nextStep }, ip);
        expect(out.ok, `${actor.kind === 'partnerPerson' ? actor.personId : ''} ${shared.customer}`).toBe(shared.mayChangeNextStep);
      }
    }
    const types = (await w.deps.partnerBooks.read({ fileId: w.partners.fileId }));
    if (!types.ok) throw new Error('partners');
    const resellerType = types.snapshot.value.partners.find((p) => p.id === 'p_res001')!;
    const northwind = (await w.dealOf(w.ids.northwind))!;
    expect(mayChangeNextStep(northwind, 'e_lena01', resellerType)).toBe(true);
    expect(mayChangeNextStep(northwind, 'e_benk01', resellerType)).toBe(false);
    expect(mayChangeNextStep({ ...northwind, status: 'lost' }, 'e_lena01', resellerType)).toBe(false);
    expect(mayChangeNextStep(northwind, 'e_lena01', { ...resellerType, closed: { date: '2026-11-20', reason: 'Ended' } } as never)).toBe(false);
  });
});
