import { describe, expect, it, vi } from 'vitest';
import type { Registration } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Actor, PartnerPersonActor } from './actor';
import { addDeal, changeDeal, ensureDealBook, removeDeal } from './deals';
import { emailHash } from './map-links';
import { readMyRegistrations, REGISTRATION_LIMITS, submitRegistration, withdrawRegistration, type MyRegistration } from './partner-page';
import { changePartner, readPartners } from './partners';
import { acceptRegistration, countWaitingRegistrations, extendRegistration } from './registrations';
import { readCompanyFacts, saveCompanyFacts } from './programs';
import { hashToken, newToken } from './share-tokens';
import { makeTestDeps } from './testing';

const NOW = '2026-11-27T09:30:00.000Z';
const COMPANY = 'co_test000001';
const owner: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const agent: Actor = { kind: 'agent', userId: 'u_anna', displayName: 'Anna', agentName: 'Claude', level: 'change', via: { kind: 'app', clientId: 'c_1' } };

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/**
 * Anna's company: Litware Group (reseller p_res001 signed, referral p_ref001 not signed; Lena and Ben), Fabrikam (p_fab001
 * signed; Sara). Lena has a live link with Register deals. The Deals file exists with Ben's and Sara's registrations.
 */
async function setup() {
  const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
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
  await add('partner', { id: 'p_ref001', accountId: 'a_lit001', partnerType: 'referral' });
  await add('partner', { id: 'p_fab001', accountId: 'a_fab001', partnerType: 'reseller' });
  for (const partnerId of ['p_res001', 'p_fab001']) {
    value(await changePartner(deps, owner, { companyId: COMPANY, change: { kind: 'markSigned', partnerId, signedDate: '2026-10-01' } }));
  }
  const partners = (await deps.directory.partnerBook(COMPANY))!;
  const made = await ensureDealBook(deps, owner, COMPANY);
  if (!made.ok) throw new Error('setup');
  const deals = { fileId: made.fileId };
  const register = async (partnerId: string, registeredById: string, customer: string, website: string, at: string) => {
    const out = await deps.dealBooks.apply({ fileId: deals.fileId }, {
      kind: 'register', registeredOn: at.slice(0, 10), answerHours: 48,
      values: { partnerId, registeredById, customer, customerWebsite: website, workDone: 'Calls.' },
    }, { now: at, actor: 'Test' });
    if (!out.ok) throw new Error(`setup ${JSON.stringify(out)}`);
  };
  await register('p_res001', 'e_benk01', 'Contoso', 'contoso.example', '2026-11-20T08:00:00.000Z');
  await register('p_fab001', 'e_sara01', 'Tailspin', 'tailspin.example', '2026-11-21T08:00:00.000Z');
  const token = newToken();
  await deps.partnerLinks.create({
    id: 'pl_lena000000000001', ownerUserId: 'u_anna', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01',
    emailHash: emailHash('lena.ortiz@example.com'), access: ['registerDeals'], createdAt: NOW, issuedAt: NOW, tokenHash: hashToken(token),
  });
  const lena: PartnerPersonActor = {
    kind: 'partnerPerson', userId: 'u_anna', linkId: 'pl_lena000000000001', companyId: COMPANY, accountId: 'a_lit001',
    personId: 'e_lena01', access: ['registerDeals'], name: '',
  };
  deps.events.events.length = 0;
  const book = async () => {
    const read = await deps.dealBooks.read({ fileId: deals.fileId });
    if (!read.ok) throw new Error('book');
    return read.snapshot.value;
  };
  return { deps, lena, partners, deals, register, book };
}
type World = Awaited<ReturnType<typeof setup>>;

const NORTHWIND = {
  partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example',
  workDone: 'Two calls with their IT lead. A demo is booked.',
};
const ip = { ip: '203.0.113.9' };

/** The Partners file changed in the store, as a hand edit does: the sweep does not run. */
async function editPartners(w: World, change: Record<string, unknown>) {
  const out = await w.deps.partnerBooks.apply({ fileId: w.partners.fileId }, change as never, { now: NOW, actor: 'Hand' });
  if (!out.ok) throw new Error(`edit ${JSON.stringify(out)}`);
}

describe('readMyRegistrations', () => {
  it('shows the rules, the partner types and only their own registrations, newest first, with exactly the keys of MyRegistration', async () => {
    const w = await setup();
    await w.register('p_res001', 'e_lena01', 'Northwind', 'northwind.example', '2026-11-22T08:00:00.000Z');
    await w.register('p_res001', 'e_lena01', 'Fabrikam Foods', 'fabrikamfoods.example', '2026-11-25T08:00:00.000Z');
    const r = value(await readMyRegistrations(w.deps, w.lena, {}));
    expect(r).toMatchObject({
      personName: 'Lena Ortiz', partnerName: 'Litware Group', rules: { protect: 90, extend: 30, answer: 48 }, currency: null,
      partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: 'notSigned' }],
    });
    expect(r.registrations.map((x) => x.customer)).toEqual(['Fabrikam Foods', 'Northwind']);
    for (const row of r.registrations) {
      expect(Object.keys(row).sort()).toEqual([
        'answerBy', 'customer', 'customerWebsite', 'deal', 'extended', 'id', 'name', 'note', 'partnerId', 'protectedUntil', 'reason', 'registeredOn', 'state', 'updatedAt', 'value',
      ].sort());
    }
    // The time the company promised to answer by (registered at + the answer hours) and the zone it is shown in.
    expect(r.registrations.map((x) => x.answerBy)).toEqual(['2026-11-27T08:00:00.000Z', '2026-11-24T08:00:00.000Z']);
    expect(r.timeZone).toBe('Europe/Berlin');
    expect(r.now).toBe(NOW);
    expect(JSON.stringify(r)).not.toContain('Contoso');
    expect(JSON.stringify(r)).not.toContain('Tailspin');
    expect(JSON.stringify(r)).not.toMatch(/dealId|updatedBy|e_benk01|Test/);
    expect(w.deps.events.events).toEqual([]);
  });

  describe('an accepted registration and the deal it became', () => {
    /** Lena registers Northwind and the owner accepts it: the deal is open, at the first stage. */
    const accepted = async () => {
      const w = await setup();
      const first = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration;
      const row = (await w.book()).registrations.find((x: Registration) => x.id === first.id)!;
      const out = value(await acceptRegistration(w.deps, owner, { companyId: COMPANY, id: first.id, expectedUpdatedAt: row.updatedAt }));
      const mine = async () => value(await readMyRegistrations(w.deps, w.lena, {})).registrations.find((x) => x.id === first.id)!;
      /** The owner extends the protection once: `extended` is true while the deal is open. */
      const extend = async () => {
        const current = (await w.book()).registrations.find((x: Registration) => x.id === first.id)!;
        value(await extendRegistration(w.deps, owner, { companyId: COMPANY, id: first.id, expectedUpdatedAt: current.updatedAt }));
      };
      return { w, dealId: out.dealId, mine, extend, first };
    };

    it('answers the deal it became, as its registrant sees it: the status, the stage, the day and the next step', async () => {
      const { w, dealId, mine } = await accepted();
      value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: dealId, patch: { stage: 'demo', nextStep: 'Demo on Friday' } }));
      const row = await mine();
      // Its id, for the change (plan decision 11), and Change: Lena registered it, so she is its partner's owner.
      expect(row.deal).toStrictEqual({ id: dealId, status: 'open', stage: 'demo', closedOn: null, nextStep: 'Demo on Friday', mayChangeNextStep: true });
      expect(row.protectedUntil).not.toBeNull();
      expect(JSON.stringify(row)).not.toMatch(/updatedBy|stageSince|partnerOwnerId|ourOwner/);
    });

    it('an accepted deal starts at the first stage with no next step', async () => {
      const { dealId, mine } = await accepted();
      expect((await mine()).deal).toStrictEqual({ id: dealId, status: 'open', stage: 'registered', closedOn: null, nextStep: '', mayChangeNextStep: true });
    });

    it.each(['won', 'lost'] as const)('once %s: no protection, no next step, no stage, the day', async (status) => {
      const { w, dealId, mine, extend } = await accepted();
      value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: dealId, patch: { stage: 'demo', nextStep: 'Demo on Friday' } }));
      await extend();
      expect(await mine()).toMatchObject({ extended: true });
      value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: dealId, patch: { status, closedOn: '2026-12-10' } }));
      const row = await mine();
      expect(row.deal).toStrictEqual({ id: dealId, status, stage: null, closedOn: '2026-12-10', nextStep: null, mayChangeNextStep: false });
      expect(row.protectedUntil).toBeNull();
      expect(row.extended).toBe(false);
    });

    it('once removed: no deal and no protection', async () => {
      const { w, dealId, mine, extend } = await accepted();
      await extend();
      expect(await mine()).toMatchObject({ extended: true });
      value(await removeDeal(w.deps, owner, { companyId: COMPANY, id: dealId }));
      const row = await mine();
      expect(row.state).toBe('accepted');
      expect(row.deal).toBeNull();
      expect(row.protectedUntil).toBeNull();
      expect(row.extended).toBe(false);
    });

    it('a deal id edited by hand to point at another partner’s deal reads as no deal', async () => {
      const { w, first, dealId } = await accepted();
      const other = value(await addDeal(w.deps, owner, { companyId: COMPANY, values: { partnerId: 'p_fab001', customer: 'Tailspin Toys', status: 'open', broughtBy: 'us' } })).entityId!;
      const read = w.deps.dealBooks.read.bind(w.deps.dealBooks);
      w.deps.dealBooks.read = async (target) => {
        const out = await read(target);
        if (!out.ok) return out;
        const value = { ...out.snapshot.value, registrations: out.snapshot.value.registrations.map((r) => (r.id === first.id ? { ...r, dealId: other } : r)) };
        return { ...out, snapshot: { ...out.snapshot, value } };
      };
      const row = value(await readMyRegistrations(w.deps, w.lena, {})).registrations.find((x) => x.id === first.id)!;
      expect(other).not.toBe(dealId);
      expect(row).toMatchObject({ state: 'accepted', deal: null, protectedUntil: null, extended: false });
      expect(JSON.stringify(row)).not.toContain('Tailspin Toys');
    });

    it('a waiting and a declined row have no deal', async () => {
      const w = await setup();
      const first = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration;
      expect(first.deal).toBeNull();
      expect(value(await readMyRegistrations(w.deps, w.lena, {})).registrations[0]!.deal).toBeNull();
      const row = (await w.book()).registrations.find((x: Registration) => x.id === first.id)!;
      const declined = await w.deps.dealBooks.apply({ fileId: w.deals.fileId }, {
        kind: 'decline', id: first.id, expectedUpdatedAt: row.updatedAt, today: '2026-11-27', reason: 'known', note: '',
      }, { now: NOW, actor: 'Anna' });
      expect(declined.ok).toBe(true);
      expect(value(await readMyRegistrations(w.deps, w.lena, {})).registrations[0]).toMatchObject({ state: 'declined', deal: null });
    });
  });

  it('reads the rules and the currency from Company facts, and makes no file', async () => {
    const w = await setup();
    const facts = value(await readCompanyFacts(w.deps, owner, { companyId: COMPANY }));
    value(await saveCompanyFacts(w.deps, owner, {
      companyId: COMPANY, facts: { ...facts.value, rules: { ...facts.value.rules, protect: 60 } }, base: facts.value, expectedUpdatedAt: facts.value.updatedAt || null,
    }));
    w.deps.events.events.length = 0;
    const r = value(await readMyRegistrations(w.deps, w.lena, {}));
    expect(r.rules).toEqual({ protect: 60, extend: 30, answer: 48 });
    expect(r.currency).toBe('EUR');
    expect(w.deps.events.events).toEqual([]);
  });

  it('uses the defaults without a Company facts file, and makes none', async () => {
    const w = await setup();
    const r = value(await readMyRegistrations(w.deps, w.lena, {}));
    expect(r.rules).toEqual({ protect: 90, extend: 30, answer: 48 });
    expect(r.currency).toBeNull();
    expect(await w.deps.directory.companyFacts(COMPANY)).toBeNull();
  });

  it('answers no registrations without a Deals file, and makes none', async () => {
    const w = await setup();
    await w.deps.directory.removeDealBook({ companyId: COMPANY, fileId: w.deals.fileId });
    const r = value(await readMyRegistrations(w.deps, w.lena, {}));
    expect(r.registrations).toEqual([]);
    expect(await w.deps.directory.dealBook(COMPANY)).toBeNull();
  });

  it('refuses a person gone from People, or whose email changed there', async () => {
    const gone = await setup();
    await editPartners(gone, { kind: 'delete', entity: 'person', id: 'e_lena01' });
    expect(await readMyRegistrations(gone.deps, gone.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });

    const changed = await setup();
    await editPartners(changed, { kind: 'update', entity: 'person', id: 'e_lena01', patch: { email: 'lena.o@example.com' } });
    expect(await readMyRegistrations(changed.deps, changed.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('refuses a person moved to another company', async () => {
    const w = await setup();
    await editPartners(w, { kind: 'update', entity: 'person', id: 'e_lena01', patch: { accountId: 'a_fab001' } });
    expect(await readMyRegistrations(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('refuses a person without the tick, a link that is off, an owner, an agent, and any input', async () => {
    const w = await setup();
    expect(await readMyRegistrations(w.deps, { ...w.lena, access: [] }, {})).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await readMyRegistrations(w.deps, owner, {})).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await readMyRegistrations(w.deps, agent, {})).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await readMyRegistrations(w.deps, w.lena, { companyId: 'co_other00001' })).toMatchObject({ ok: false, error: 'invalid' });
    await w.deps.partnerLinks.turnOffLink('pl_lena000000000001', NOW);
    expect(await readMyRegistrations(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
  });
});

describe('submitRegistration', () => {
  it('writes a waiting registration into the Deals file, stamped by the People name, with one ids-only event', async () => {
    const w = await setup();
    const r = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip));
    expect(r.registration).toMatchObject({
      customer: 'Northwind', customerWebsite: 'northwind.example', partnerId: 'p_res001', state: 'waiting', registeredOn: '2026-11-27',
      value: null, protectedUntil: null, extended: false, reason: null, note: '',
    });
    expect(Object.keys(r.registration)).not.toContain('dealId');
    const row = (await w.book()).registrations.find((x: Registration) => x.id === r.registration.id)!;
    expect(row).toMatchObject({
      state: 'waiting', registeredById: 'e_lena01', registeredAt: NOW, answerBy: '2026-11-29T09:30:00.000Z',
      updatedBy: 'Lena Ortiz (by link)', workDone: NORTHWIND.workDone,
    });
    expect(w.deps.events.events).toEqual([expect.objectContaining({
      command: 'registrations.submit', entityIds: [r.registration.id], actorKind: 'partnerPerson', actorUserId: 'u_anna', fileId: w.deals.fileId,
    })]);
    expect(JSON.stringify(w.deps.events.events)).not.toContain('Northwind');
  });

  it('takes the owner’s date: 23:30 UTC is already tomorrow in Berlin', async () => {
    const w = await setup();
    w.deps.clock = () => '2026-11-27T23:30:00.000Z';
    expect(value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration.registeredOn).toBe('2026-11-28');
  });

  it('follows the answer hours of Company facts', async () => {
    const w = await setup();
    const facts = value(await readCompanyFacts(w.deps, owner, { companyId: COMPANY }));
    value(await saveCompanyFacts(w.deps, owner, {
      companyId: COMPANY, facts: { ...facts.value, rules: { ...facts.value.rules, answer: 24 } }, base: facts.value, expectedUpdatedAt: facts.value.updatedAt || null,
    }));
    const r = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip));
    const row = (await w.book()).registrations.find((x: Registration) => x.id === r.registration.id)!;
    expect(row.answerBy).toBe('2026-11-28T09:30:00.000Z');
  });

  it('refuses a partner type that is not signed, one that ended, and one of another company', async () => {
    const w = await setup();
    const refusal = async (partnerId: string) => submitRegistration(w.deps, w.lena, { ...NORTHWIND, partnerId }, ip);
    expect(await refusal('p_ref001')).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.REGISTER_NOT_SIGNED } });
    expect(await refusal('p_fab001')).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.PARTNER_GONE } });
    expect(await refusal('p_nope001')).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.PARTNER_GONE } });
    await editPartners(w, { kind: 'markExited', partnerId: 'p_res001', exitedDate: '2026-11-01', reason: 'Ended' });
    expect(await refusal('p_res001')).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.REGISTER_ENDED } });
    expect((await w.book()).registrations).toHaveLength(2);
  });

  it('refuses an unknown key and bad values', async () => {
    const w = await setup();
    expect(await submitRegistration(w.deps, w.lena, { ...NORTHWIND, dealId: 'd_1' }, ip)).toMatchObject({ ok: false, error: 'invalid' });
    expect(await submitRegistration(w.deps, w.lena, { ...NORTHWIND, registeredById: 'e_benk01' }, ip)).toMatchObject({ ok: false, error: 'invalid' });
    expect(await submitRegistration(w.deps, w.lena, { ...NORTHWIND, customerWebsite: 'not a site' }, ip)).toMatchObject({ ok: false, error: 'invalid' });
    expect((await w.book()).registrations).toHaveLength(2);
  });

  it('refuses the same customer twice while the first waits, with its date, and takes it after a decline', async () => {
    const w = await setup();
    const first = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration;
    const again = await submitRegistration(w.deps, w.lena, { ...NORTHWIND, customerWebsite: 'https://www.northwind.example/en' }, ip);
    expect(again).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { customer: 'You registered this customer on 27 Nov 2026 already.' } });
    expect((await w.book()).registrations.filter((x: Registration) => x.customer === 'Northwind')).toHaveLength(1);
    const row = (await w.book()).registrations.find((x: Registration) => x.id === first.id)!;
    const declined = await w.deps.dealBooks.apply({ fileId: w.deals.fileId }, {
      kind: 'decline', id: first.id, expectedUpdatedAt: row.updatedAt, today: '2026-11-27', reason: 'known', note: '',
    }, { now: NOW, actor: 'Anna' });
    expect(declined.ok).toBe(true);
    expect(value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration.state).toBe('waiting');
  });

  it('refuses it while the accepted one’s deal is open, also after the protection ended, and takes it once that deal is won, lost or removed', async () => {
    const answered = async () => {
      const w = await setup();
      const first = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration;
      const row = (await w.book()).registrations.find((x: Registration) => x.id === first.id)!;
      const out = value(await acceptRegistration(w.deps, owner, { companyId: COMPANY, id: first.id, expectedUpdatedAt: row.updatedAt }));
      return { w, dealId: out.dealId };
    };
    const { w, dealId } = await answered();
    w.deps.clock = () => '2027-06-01T09:30:00.000Z';
    // Lena kept using her page meanwhile: a link unused for 90 days is refused by every command.
    await w.deps.partnerLinks.touch('pl_lena000000000001', '2027-05-31T09:30:00.000Z');
    expect((await w.book()).registrations.find((x: Registration) => x.state === 'accepted' && x.customer === 'Northwind')!.protectedUntil! < '2027-06-01').toBe(true);
    const twice = await submitRegistration(w.deps, w.lena, NORTHWIND, ip);
    expect(twice).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { customer: COPY.REGISTER_TWICE_OPEN('27 Nov 2026') } });
    value(await changeDeal(w.deps, owner, { companyId: COMPANY, id: dealId, patch: { status: 'won' } }));
    expect(value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration.state).toBe('waiting');

    const lost = await answered();
    value(await changeDeal(lost.w.deps, owner, { companyId: COMPANY, id: lost.dealId, patch: { status: 'lost' } }));
    expect(value(await submitRegistration(lost.w.deps, lost.w.lena, NORTHWIND, ip)).registration.state).toBe('waiting');

    const gone = await answered();
    value(await removeDeal(gone.w.deps, owner, { companyId: COMPANY, id: gone.dealId }));
    expect(value(await submitRegistration(gone.w.deps, gone.w.lena, NORTHWIND, ip)).registration.state).toBe('waiting');
  });

  it('lets another person register what Ben registered', async () => {
    const w = await setup();
    expect(value(await submitRegistration(w.deps, w.lena, { ...NORTHWIND, customer: 'Contoso', customerWebsite: 'contoso.example' }, ip)).registration.state).toBe('waiting');
  });

  it('refuses the 11th submit of one link in an hour, and the 31st from one address, writing nothing', async () => {
    const w = await setup();
    expect(REGISTRATION_LIMITS).toEqual({ perLink: 10, perIp: 30, windowMs: 3_600_000 });
    for (let n = 1; n <= 10; n++) {
      value(await submitRegistration(w.deps, w.lena, { ...NORTHWIND, customer: `Customer ${n}`, customerWebsite: `customer${n}.example` }, ip));
    }
    const before = (await w.book()).registrations.length;
    const eleventh = await submitRegistration(w.deps, w.lena, { ...NORTHWIND, customer: 'Customer 11', customerWebsite: 'customer11.example' }, ip);
    expect(eleventh).toMatchObject({ ok: false, error: 'invalid', message: COPY.REGISTER_LIMITED });
    expect((await w.book()).registrations).toHaveLength(before);
    expect(w.deps.events.events).toHaveLength(10);
    expect(w.deps.events.events.every((e) => e.command === 'registrations.submit')).toBe(true);

    const other = await setup();
    const key = `registration:ip:${hashToken('198.51.100.7')}`;
    for (let n = 0; n < 30; n++) await other.deps.rateLimits.hit(key, 30, 3_600_000, Date.parse(NOW));
    expect(await submitRegistration(other.deps, other.lena, NORTHWIND, { ip: '198.51.100.7' }))
      .toMatchObject({ ok: false, error: 'invalid', message: COPY.REGISTER_LIMITED });
    expect((await other.book()).registrations).toHaveLength(2);
    expect(other.deps.events.events).toEqual([]);
  });

  it('counts an unknown address as one address', async () => {
    const w = await setup();
    const key = `registration:ip:${hashToken('unknown')}`;
    for (let n = 0; n < 30; n++) await w.deps.rateLimits.hit(key, 30, 3_600_000, Date.parse(NOW));
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, { ip: null })).toMatchObject({ ok: false, message: COPY.REGISTER_LIMITED });
  });

  it('says registering does not work without a Deals file, and makes none', async () => {
    const w = await setup();
    await w.deps.directory.removeDealBook({ companyId: COMPANY, fileId: w.deals.fileId });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'file_not_found', message: COPY.REGISTER_UNAVAILABLE });
    expect(await w.deps.directory.dealBook(COMPANY)).toBeNull();
  });

  it('writes nothing for a link turned off after the session check', async () => {
    const w = await setup();
    const realGet = w.deps.partnerLinks.get.bind(w.deps.partnerLinks);
    let reads = 0;
    // The first read (the page's checks) sees the link on; Turn off lands before the write's own read.
    w.deps.partnerLinks.get = async (id) => {
      reads++;
      if (reads === 2) await w.deps.partnerLinks.turnOffLink('pl_lena000000000001', NOW);
      return realGet(id);
    };
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await w.book()).registrations).toHaveLength(2);
    expect(w.deps.events.events).toEqual([]);
  });

  it('writes nothing for a link that lost its tick, a person gone, a person moved, an owner or an agent', async () => {
    const w = await setup();
    expect(await submitRegistration(w.deps, { ...w.lena, access: [] }, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await submitRegistration(w.deps, owner, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await submitRegistration(w.deps, agent, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    await editPartners(w, { kind: 'update', entity: 'person', id: 'e_lena01', patch: { accountId: 'a_fab001' } });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    await editPartners(w, { kind: 'delete', entity: 'person', id: 'e_lena01' });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await w.book()).registrations).toHaveLength(2);
    expect(w.deps.events.events).toEqual([]);
  });

  it('shows the new registration on the page, as the person sees it', async () => {
    const w = await setup();
    const sent = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration;
    const page = value(await readMyRegistrations(w.deps, w.lena, {}));
    expect(page.registrations).toEqual<MyRegistration[]>([sent]);
  });
});

describe('withdrawRegistration', () => {
  const mineOf = async (w: World) => {
    const sent = value(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).registration;
    w.deps.events.events.length = 0;
    return sent;
  };

  it('shows the stamp of a waiting row only, so the person can name the row they mean', async () => {
    const w = await setup();
    const sent = await mineOf(w);
    expect(sent.updatedAt).toBe(NOW);
    const row = (await w.book()).registrations.find((x: Registration) => x.id === sent.id)!;
    value(await acceptRegistration(w.deps, owner, { companyId: COMPANY, id: sent.id, expectedUpdatedAt: row.updatedAt }));
    const page = value(await readMyRegistrations(w.deps, w.lena, {}));
    expect(page.registrations.find((x) => x.id === sent.id)!.updatedAt).toBeNull();
  });

  it('takes the person’s waiting registration out of the file, their list and the owner’s waiting count, with one ids-only event', async () => {
    const w = await setup();
    const sent = await mineOf(w);
    const before = value(await countWaitingRegistrations(w.deps, owner)).total;
    expect(value(await withdrawRegistration(w.deps, w.lena, { id: sent.id, expectedUpdatedAt: sent.updatedAt }))).toBeNull();
    expect((await w.book()).registrations.map((x: Registration) => x.id)).not.toContain(sent.id);
    expect(value(await readMyRegistrations(w.deps, w.lena, {})).registrations).toEqual([]);
    expect(value(await countWaitingRegistrations(w.deps, owner)).total).toBe(before - 1);
    expect(w.deps.events.events).toEqual([expect.objectContaining({
      command: 'registrations.withdraw', entityIds: [sent.id], actorKind: 'partnerPerson', actorUserId: 'u_anna', fileId: w.deals.fileId,
    })]);
    expect(JSON.stringify(w.deps.events.events)).not.toContain('Northwind');
  });

  it('refuses another person’s registration, and leaves it', async () => {
    const w = await setup();
    const benk = (await w.book()).registrations.find((x: Registration) => x.registeredById === 'e_benk01')!;
    expect(await withdrawRegistration(w.deps, w.lena, { id: benk.id, expectedUpdatedAt: benk.updatedAt })).toMatchObject({ ok: false, error: 'not_found' });
    expect((await w.book()).registrations.map((x: Registration) => x.id)).toContain(benk.id);
    expect(w.deps.events.events).toEqual([]);
  });

  it('refuses an accepted one with the answered words, and one changed meanwhile', async () => {
    const w = await setup();
    const sent = await mineOf(w);
    const stale = await withdrawRegistration(w.deps, w.lena, { id: sent.id, expectedUpdatedAt: '2026-01-01T00:00:00.000Z' });
    expect(stale).toMatchObject({ ok: false, error: 'conflict' });
    const row = (await w.book()).registrations.find((x: Registration) => x.id === sent.id)!;
    value(await acceptRegistration(w.deps, owner, { companyId: COMPANY, id: sent.id, expectedUpdatedAt: row.updatedAt }));
    expect(await withdrawRegistration(w.deps, w.lena, { id: sent.id, expectedUpdatedAt: sent.updatedAt }))
      .toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    expect((await w.book()).registrations.map((x: Registration) => x.id)).toContain(sent.id);
    expect(w.deps.events.events.filter((e) => e.command === 'registrations.withdraw')).toEqual([]);
  });

  it('refuses a person without Register deals, an owner, an agent, a link that is off and any other input', async () => {
    const w = await setup();
    const sent = await mineOf(w);
    const input = { id: sent.id, expectedUpdatedAt: sent.updatedAt };
    expect(await withdrawRegistration(w.deps, { ...w.lena, access: [] }, input)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await withdrawRegistration(w.deps, owner, input)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await withdrawRegistration(w.deps, agent, input)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await withdrawRegistration(w.deps, w.lena, { ...input, registeredById: 'e_benk01' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(await withdrawRegistration(w.deps, w.lena, { id: sent.id })).toMatchObject({ ok: false, error: 'invalid' });
    await w.deps.partnerLinks.turnOffLink('pl_lena000000000001', NOW);
    expect(await withdrawRegistration(w.deps, w.lena, input)).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await w.book()).registrations.map((x: Registration) => x.id)).toContain(sent.id);
    expect(w.deps.events.events).toEqual([]);
  });
});

describe('the link row’s own tick and the Deals file of another owner', () => {
  const unticked = async (w: World) => { await w.deps.partnerLinks.setAccess('pl_lena000000000001', []); };
  const otherOwners = async (w: World) => {
    await w.deps.directory.removeDealBook({ companyId: COMPANY, fileId: w.deals.fileId });
    await w.deps.directory.addDealBook({ companyId: COMPANY, ownerUserId: 'u_other', fileId: w.deals.fileId });
  };

  it('refuses both commands when the link row lost the tick but the session still carries it', async () => {
    const w = await setup();
    await unticked(w);
    expect(await readMyRegistrations(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await w.book()).registrations).toHaveLength(2);
    expect(w.deps.events.events).toEqual([]);
  });

  it('writes nothing when the tick goes between the session check and the write', async () => {
    const w = await setup();
    const realGet = w.deps.partnerLinks.get.bind(w.deps.partnerLinks);
    let reads = 0;
    w.deps.partnerLinks.get = async (id) => {
      reads++;
      if (reads === 2) await unticked(w);
      return realGet(id);
    };
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(reads).toBe(2);
    expect((await w.book()).registrations).toHaveLength(2);
    expect(w.deps.events.events).toEqual([]);
  });

  it('answers unavailable, not forbidden, for a Deals file of another owner, in both commands', async () => {
    const w = await setup();
    await otherOwners(w);
    expect(await readMyRegistrations(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'file_not_found', message: COPY.REGISTER_UNAVAILABLE });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'file_not_found', message: COPY.REGISTER_UNAVAILABLE });
    expect(w.deps.events.events).toEqual([]);
  });
});

describe('a refused file, the link row first, and an idle link (review of part 2, Task 2)', () => {
  const DAY = 86_400_000;
  const daysLater = (n: number) => new Date(Date.parse(NOW) + n * DAY).toISOString();

  it('answers unavailable, never forbidden, for a Deals file the store refuses, in both commands', async () => {
    const w = await setup();
    vi.spyOn(w.deps.dealBooks, 'read').mockResolvedValue({ ok: false, error: 'forbidden', message: 'Google says no.' });
    vi.spyOn(w.deps.dealBooks, 'apply').mockResolvedValue({ ok: false, error: 'forbidden', message: 'Google says no.' });
    expect(await readMyRegistrations(w.deps, w.lena, {})).toEqual({ ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toEqual({ ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE });
    expect(w.deps.events.events).toEqual([]);
  });

  it('refuses a link that is off before it reads the Partners file, also when that file cannot be read', async () => {
    const w = await setup();
    await w.deps.partnerLinks.turnOffLink('pl_lena000000000001', NOW);
    const read = vi.spyOn(w.deps.partnerBooks, 'read');
    expect(await readMyRegistrations(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(read).not.toHaveBeenCalled();
    read.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing.' });
    expect(await readMyRegistrations(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('refuses a link unused for more than 90 days, and takes one used since', async () => {
    const w = await setup();
    w.deps.clock = () => daysLater(91);
    expect(await readMyRegistrations(w.deps, w.lena, {})).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await submitRegistration(w.deps, w.lena, NORTHWIND, ip)).toMatchObject({ ok: false, error: 'forbidden' });
    expect((await w.book()).registrations).toHaveLength(2);
    await w.deps.partnerLinks.touch('pl_lena000000000001', daysLater(60));
    expect((await readMyRegistrations(w.deps, w.lena, {})).ok).toBe(true);
  });
});
