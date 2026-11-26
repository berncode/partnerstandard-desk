import { addDeal, changePartner, readPartners, type Actor } from '@partner-desk/commands';
import { makeTestDeps } from '@partner-desk/commands/testing';
import { COPY } from '@partner-desk/copy';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnerSession } from '@/server/runtime';

const COMPANY = 'co_aaaaaaaaaa';
const state = vi.hoisted(() => ({ session: null as OwnerSession | null, deps: null as unknown as ReturnType<typeof makeTestDeps> }));
vi.mock('@/server/runtime', () => ({
  currentOwner: async () => state.session,
  depsFor: () => state.deps,
  companyFor: async () => ({ companyId: COMPANY, name: 'Halden' }),
  actorFor: (session: OwnerSession): Actor => ({ kind: 'owner', userId: session.owner.userId, displayName: session.owner.displayName }),
}));

const { dealsRead } = await import('./deals');

const anna: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const session: OwnerSession = { owner: { userId: 'u_anna', displayName: 'Anna' }, email: 'anna@example.test', storage: 'memory', personId: 'u_anna', member: null };

async function partnerType(type: 'reseller' | 'technology'): Promise<string> {
  await readPartners(state.deps, anna, { companyId: COMPANY });
  const send = (change: unknown) => changePartner(state.deps, anna, { companyId: COMPANY, change });
  const account = await send({ kind: 'add', entity: 'account', values: { company: `Acme ${type}` } });
  if (!account.ok || !account.value.entityId) throw new Error('setup');
  const partner = await send({ kind: 'add', entity: 'partner', values: { accountId: account.value.entityId, partnerType: type } });
  if (!partner.ok || !partner.value.entityId) throw new Error('setup');
  return partner.value.entityId;
}

beforeEach(() => {
  state.session = session;
  state.deps = makeTestDeps({ companies: { u_anna: COMPANY } });
});

describe('dealsRead', () => {
  it('answers no deals before the first one, and the deals of one partner type with partnerId', async () => {
    const one = await partnerType('reseller');
    const two = await partnerType('technology');
    expect(await dealsRead({})).toEqual({ ok: true, deals: [] });
    for (const [partnerId, customer] of [[one, 'Kestrel Bakery'], [one, 'Moss Cafe'], [two, 'Ferry Co']]) {
      expect((await addDeal(state.deps, anna, { companyId: COMPANY, values: { partnerId, customer } })).ok).toBe(true);
    }
    const all = await dealsRead({});
    expect(all.ok && all.deals.map((d) => d.customer).sort()).toEqual(['Ferry Co', 'Kestrel Bakery', 'Moss Cafe']);
    const mine = await dealsRead({ partnerId: one });
    expect(mine.ok && mine.deals.map((d) => d.customer).sort()).toEqual(['Kestrel Bakery', 'Moss Cafe']);
  });

  it('refuses input it does not know, and answers auth when signed out', async () => {
    expect(await dealsRead({ companyId: COMPANY })).toMatchObject({ ok: false, error: 'invalid' });
    state.session = null;
    expect(await dealsRead({})).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });
});
