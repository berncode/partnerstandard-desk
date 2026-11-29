import { changePartner, crmConnect, crmSetUp, readPartners, type Actor } from '@partner-desk/commands';
import { makeTestDeps, TEST_NOW } from '@partner-desk/commands/testing';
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

const { crmSyncAction } = await import('./crm-actions');

const anna: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const session: OwnerSession = { owner: { userId: 'u_anna', displayName: 'Anna' }, email: 'anna@example.test', storage: 'memory', personId: 'u_anna', member: null };

/** A company added in Desk with a partner type. */
async function partner(company: string): Promise<void> {
  const send = (change: unknown) => changePartner(state.deps, anna, { companyId: COMPANY, change });
  const account = await send({ kind: 'add', entity: 'account', values: { company } });
  if (!account.ok || !account.value.entityId) throw new Error('setup');
  if (!(await send({ kind: 'add', entity: 'partner', values: { accountId: account.value.entityId, partnerType: 'reseller' } })).ok) throw new Error('setup');
}

beforeEach(() => {
  state.session = session;
  state.deps = makeTestDeps({ companies: { u_anna: COMPANY } });
});

describe('crmSyncAction', () => {
  it('Read now on Settings puts a partner added in Desk into HubSpot at once, not only with the daily pass (Ruling 4)', async () => {
    await readPartners(state.deps, anna, { companyId: COMPANY });
    await partner('Kestrel Bakery');
    expect((await crmConnect(state.deps, anna, { companyId: COMPANY, kind: 'hubspot', key: 'pat-eu1-key-1234' })).ok).toBe(true);
    expect((await crmSetUp(state.deps, anna, { companyId: COMPANY, lostStage: false, field: { make: 'Partner' } })).ok).toBe(true);
    const saved = state.deps.crmConnections.rows[0]!;
    await state.deps.crmConnections.markMatched(saved.id, TEST_NOW);
    // The full pass ran just now: the daily one isn't due.
    await state.deps.crmConnections.markRead(saved.id, { cursor: null, at: TEST_NOW, full: true });
    await partner('Osprey Tools');
    expect(await crmSyncAction()).toEqual({ ok: true, changed: 0, more: false });
    const choices = await state.deps.fakeCrms.hubspot.choices!.list();
    expect(choices.ok && choices.value.map((c) => c.label)).toEqual(['Kestrel Bakery', 'Osprey Tools']);
    state.session = null;
    expect(await crmSyncAction()).toEqual({ ok: false, error: 'auth', message: COPY.SIGNED_OUT });
  });
});
