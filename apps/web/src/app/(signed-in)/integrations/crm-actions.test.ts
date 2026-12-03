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

const { crmConnectAction, crmSyncAction } = await import('./crm-actions');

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

describe('crmConnectAction', () => {
  it('answers where a HubSpot account opens, which no one typed, for the summary; Twenty’s answer is as before', async () => {
    await readPartners(state.deps, anna, { companyId: COMPANY });
    expect(await crmConnectAction({ kind: 'hubspot', key: 'pat-eu1-key-1234' })).toEqual({
      ok: true, setup: expect.objectContaining({ partnerLink: 'missing' }), matched: false, home: 'https://app.hubspot.com/contacts/1234567',
    });
    state.deps = makeTestDeps({ companies: { u_anna: COMPANY } });
    await readPartners(state.deps, anna, { companyId: COMPANY });
    expect(await crmConnectAction({ kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'twenty-key-1234' })).toEqual({
      ok: true, setup: expect.objectContaining({ partnerLink: 'missing' }), matched: false,
    });
    // A refused key answers as the command does, with nothing more.
    expect(await crmConnectAction({ kind: 'hubspot', key: ' ' })).toEqual({
      ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('HubSpot'), fieldErrors: { key: COPY.CRM_KEY_REFUSED('HubSpot') },
    });
  });

  it('takes the home from the connect itself: no second read that could turn a saved connection into a failure (fix wave F8)', async () => {
    await readPartners(state.deps, anna, { companyId: COMPANY });
    // Our records answer the connect's own look, then fail: a read after the connect would throw.
    const forCompany = state.deps.crmConnections.forCompany.bind(state.deps.crmConnections);
    let reads = 0;
    state.deps.crmConnections.forCompany = async (company) => {
      reads += 1;
      if (reads > 1) throw new Error('the store failed');
      return forCompany(company);
    };
    expect(await crmConnectAction({ kind: 'hubspot', key: 'pat-eu1-key-1234' })).toEqual({
      ok: true, setup: expect.objectContaining({ partnerLink: 'missing' }), matched: false, home: 'https://app.hubspot.com/contacts/1234567',
    });
    expect(reads).toBe(1);
    expect(state.deps.crmConnections.rows).toEqual([expect.objectContaining({ kind: 'hubspot', baseUrl: 'https://app.hubspot.com/contacts/1234567' })]);
  });
});

describe('crmSyncAction', () => {
  it('Read now on Integrations puts a partner added in Desk into HubSpot at once, not only with the daily pass (Ruling 4)', async () => {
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

  it('Read now on Integrations reads the CRM’s totals too, for the Overview (Ruling E)', async () => {
    await readPartners(state.deps, anna, { companyId: COMPANY });
    await partner('Kestrel Bakery');
    expect((await crmConnect(state.deps, anna, { companyId: COMPANY, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'twenty-key-1234' })).ok).toBe(true);
    const saved = state.deps.crmConnections.rows[0]!;
    await state.deps.crmConnections.markMatched(saved.id, TEST_NOW);
    await state.deps.crmConnections.markRead(saved.id, { cursor: null, at: TEST_NOW, full: true });
    // A Deals file, as a match makes it.
    const made = await state.deps.dealBooks.create({ userId: 'u_anna', displayName: 'Anna' }, COMPANY);
    await state.deps.directory.addDealBook({ companyId: COMPANY, ownerUserId: 'u_anna', fileId: made.fileId });
    const totals = vi.spyOn(state.deps.fakeCrms.twenty, 'totals');
    expect(await crmSyncAction()).toEqual({ ok: true, changed: 0, more: false });
    expect(totals).toHaveBeenCalledTimes(1);
    const read = await state.deps.dealBooks.read({ fileId: made.fileId });
    expect(read.ok && read.snapshot.value.crm.filter((r) => r.kind === 'totals')).toHaveLength(5);
  });
});
