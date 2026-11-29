import { addDeal, changePartner, readPartners, type Actor } from '@partner-desk/commands';
import { makeTestDeps } from '@partner-desk/commands/testing';
import { COPY } from '@partner-desk/copy';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnerSession } from '@/server/runtime';

const COMPANY = 'co_aaaaaaaaaa';
const NOW = '2026-11-27T09:30:00.000Z';
const state = vi.hoisted(() => ({
  session: null as OwnerSession | null,
  deps: null as unknown as ReturnType<typeof import('@partner-desk/commands/testing').makeTestDeps>,
  after: [] as Array<() => unknown>,
  sent: vi.fn(),
  logged: [] as unknown[],
}));
vi.mock('next/server', () => ({ after: (work: () => unknown) => { state.after.push(work); } }));
vi.mock('@/server/runtime', () => ({
  currentOwner: async () => state.session,
  depsFor: () => ({ ...state.deps, log: (type: string, ids: unknown) => { state.logged.push([type, ids]); } }),
  companyFor: async () => ({ companyId: COMPANY, name: 'Halden' }),
  actorFor: (session: OwnerSession): Actor => ({ kind: 'owner', userId: session.owner.userId, displayName: session.owner.displayName }),
  sendRegistrationAnswer: state.sent,
}));

const { registrationAccept, registrationDecline, registrationExtend } = await import('./registrations');

const anna: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const session: OwnerSession = { owner: { userId: 'u_anna', displayName: 'Anna' }, email: 'anna@example.test', storage: 'memory', personId: 'u_anna', member: null };

/** A waiting registration of Northwind by Lena Ortiz at Litware's reseller type. */
async function setup() {
  const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
  deps.clock = () => NOW;
  state.deps = deps;
  await readPartners(deps, anna, { companyId: COMPANY });
  const add = async (entity: string, values: Record<string, unknown>) => {
    const out = await changePartner(deps, anna, { companyId: COMPANY, change: { kind: 'add', entity, values } as never });
    if (!out.ok) throw new Error('setup');
  };
  await add('account', { id: 'a_lit001', company: 'Litware Group' });
  await add('person', { id: 'e_lena01', accountId: 'a_lit001', name: 'Lena Ortiz', role: 'seller', email: 'lena.ortiz@example.com' });
  await add('partner', { id: 'p_res001', accountId: 'a_lit001', partnerType: 'reseller' });
  // The first deal makes the Deals file; the registration goes into the same file.
  const made = await addDeal(deps, anna, { companyId: COMPANY, values: { partnerId: 'p_res001', customer: 'Contoso' } });
  const entry = await deps.directory.dealBook(COMPANY);
  if (!made.ok || !entry) throw new Error('setup');
  const fileId = entry.fileId;
  const out = await deps.dealBooks.apply({ fileId }, {
    kind: 'register', registeredOn: '2026-11-27', answerHours: 48,
    values: { partnerId: 'p_res001', registeredById: 'e_lena01', customer: 'Northwind', customerWebsite: 'northwind.example', workDone: 'Calls.' },
  }, { now: NOW, actor: 'Test' });
  if (!out.ok || !out.entityId) throw new Error('setup');
  const read = await deps.dealBooks.read({ fileId });
  if (!read.ok) throw new Error('setup');
  return { id: out.entityId, stamp: read.snapshot.value.registrations[0]!.updatedAt };
}

let world: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  state.session = session;
  state.after = [];
  state.logged = [];
  state.sent.mockReset();
  state.sent.mockResolvedValue(true);
  world = await setup();
});

describe('registrationAccept', () => {
  it('accepts, makes one deal, and schedules one answer email with the session’s sender after the answer', async () => {
    const out = await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp });
    expect(out).toMatchObject({ ok: true, dealId: expect.stringMatching(/^d_/) });
    // Contoso was there already: Northwind makes exactly one more.
    expect(out.ok && out.snapshot.value.deals.map((d) => d.customer).sort()).toEqual(['Contoso', 'Northwind']);
    expect(state.sent).not.toHaveBeenCalled();
    expect(state.after).toHaveLength(1);
    await state.after[0]!();
    expect(state.sent).toHaveBeenCalledTimes(1);
    expect(state.sent).toHaveBeenCalledWith(
      { ownerUserId: 'u_anna', companyId: COMPANY, registrationId: world.id },
      { actor: expect.objectContaining({ kind: 'owner', userId: 'u_anna' }), name: 'Anna', email: 'anna@example.test' },
    );
  });

  it('a second accept is a conflict, writes no second deal and schedules no second email', async () => {
    await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp });
    const again = await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp });
    expect(again).toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    expect(state.after).toHaveLength(1);
  });

  it('a refused accept (an id that is not there) schedules no email', async () => {
    const out = await registrationAccept({ id: 'dr_zzzzzz', expectedUpdatedAt: null });
    expect(out.ok).toBe(false);
    expect(state.after).toEqual([]);
  });

  it('a send that throws never fails the answer: it logs ids only', async () => {
    state.sent.mockRejectedValue(new Error('Lena Ortiz lena.ortiz@example.com Northwind'));
    expect(await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp })).toMatchObject({ ok: true });
    await expect(Promise.resolve(state.after[0]!())).resolves.not.toThrow();
    expect(state.logged).toEqual([['registration_answer_mail_failed', { registrationId: world.id }]]);
  });

  it('takes the company from the session: a body with one is refused, and signed out answers auth', async () => {
    expect(await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp, companyId: 'co_other' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(state.after).toEqual([]);
    state.session = null;
    expect(await registrationAccept({ id: world.id, expectedUpdatedAt: null })).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });

  describe('with Twenty connected', () => {
    /** Twenty connected and matched: its first stage stands for Registered. */
    async function connect() {
      const saved = await state.deps.crmConnections.save({ userId: 'u_anna', companyId: COMPANY, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
      await state.deps.crmConnections.markMatched(saved.id, NOW);
      const fileId = (await state.deps.directory.dealBook(COMPANY))!.fileId;
      await state.deps.dealBooks.apply({ fileId }, { kind: 'crmPut', row: { id: 'cr_stage1', kind: 'stage', crmId: 'NEW', crmName: 'New', desk: 'registered' } },
        { now: NOW, actor: 'Anna' });
    }

    it('passes the way picked: Create makes the deal in Twenty, and the deal here shows it', async () => {
      await connect();
      const out = await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp, crm: { mode: 'create' } });
      expect(out).toMatchObject({ ok: true });
      expect(out.ok && out.snapshot.value.deals.find((d) => d.id === out.dealId)?.crmId).toEqual(expect.any(String));
      expect(state.after).toHaveLength(1);
    });

    it('refuses an accept without the way while connected, and one with a way while not', async () => {
      expect(await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp, crm: { mode: 'create' } })).toMatchObject({ ok: false, error: 'invalid' });
      await connect();
      expect(await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp })).toMatchObject({ ok: false, error: 'invalid' });
      expect(state.after).toEqual([]);
    });
  });

  it('Extend takes no way into a CRM', async () => {
    expect(await registrationExtend({ id: world.id, expectedUpdatedAt: world.stamp, crm: { mode: 'create' } })).toMatchObject({ ok: false, error: 'invalid' });
  });
});

describe('registrationDecline', () => {
  it('declines with a reason and a line, and schedules one answer email', async () => {
    const out = await registrationDecline({ id: world.id, expectedUpdatedAt: world.stamp, reason: 'known', note: 'Seen in May.' });
    expect(out).toMatchObject({ ok: true });
    expect(out.ok && out.snapshot.value.registrations[0]).toMatchObject({ state: 'declined', reason: 'known', note: 'Seen in May.' });
    expect(state.after).toHaveLength(1);
    await state.after[0]!();
    expect(state.sent).toHaveBeenCalledWith(
      { ownerUserId: 'u_anna', companyId: COMPANY, registrationId: world.id },
      expect.objectContaining({ name: 'Anna', email: 'anna@example.test' }),
    );
  });

  it('refuses a reason that is not one of the three and schedules nothing', async () => {
    const out = await registrationDecline({ id: world.id, expectedUpdatedAt: world.stamp, reason: 'maybe' });
    expect(out.ok).toBe(false);
    expect(state.after).toEqual([]);
  });

  it('a decline after an accept is a conflict', async () => {
    await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp });
    expect(await registrationDecline({ id: world.id, expectedUpdatedAt: world.stamp, reason: 'known' }))
      .toMatchObject({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    expect(state.after).toHaveLength(1);
  });
});

describe('registrationExtend', () => {
  it('extends once and sends no email', async () => {
    const accepted = await registrationAccept({ id: world.id, expectedUpdatedAt: world.stamp });
    if (!accepted.ok) throw new Error('setup');
    state.after = [];
    const stamp = accepted.snapshot.value.registrations[0]!.updatedAt;
    expect(await registrationExtend({ id: world.id, expectedUpdatedAt: stamp })).toMatchObject({ ok: true });
    expect(state.after).toEqual([]);
  });
});
