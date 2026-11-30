import type { CrmAccountField, DealBook } from '@partner-desk/core';
import { createFakeCrm } from '@partner-desk/core/crm-fake';
import { COPY } from '@partner-desk/copy';
import { describe, expect, it, vi } from 'vitest';
import type { Actor } from './actor';
import { crmConnect, crmSetUp } from './crm';
import { syncChoices } from './crm-choices';
import { connectedOf } from './crm-shared';
import { changePartner, readPartners } from './partners';
import { makeTestDeps, TEST_NOW } from './testing';

const companyId = 'co_aaaaaaaaaa';
const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const KEY = 'pat-eu1-test-key-9876';
/** The account's own dropdown labeled Partner, with a choice the account made for Fabrikam, and an old hidden one. */
const THEIRS: CrmAccountField = {
  name: 'partner', label: 'Partner', type: 'select',
  choices: [{ value: 'x3', label: 'Fabrikam', hidden: false }, { value: 'x2', label: 'Old', hidden: true }],
};

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/** A company with Northwind and Fabrikam, a reseller each, connected to a fake HubSpot. Events cleared. */
async function world(seed: Parameters<typeof createFakeCrm>[0] = {}) {
  const deps = makeTestDeps({ companies: { u1: companyId } });
  const crm = createFakeCrm({ kind: 'hubspot', ...seed });
  deps.crmFor = () => crm;
  await readPartners(deps, owner, { companyId });
  const account = async (company: string, website: string) =>
    value(await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'account', values: { company, website } } })).entityId!;
  const partner = async (accountId: string) =>
    value(await changePartner(deps, owner, { companyId, change: { kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } } })).entityId!;
  const northwind = await account('Northwind', 'northwind.example');
  const fabrikam = await account('Fabrikam', 'fabrikam.example');
  await partner(northwind);
  const fabReseller = await partner(fabrikam);
  value(await crmConnect(deps, owner, { companyId, kind: 'hubspot', key: KEY }));
  deps.events.events.length = 0;
  return { deps, crm, northwind, fabrikam, fabReseller };
}
type World = Awaited<ReturnType<typeof world>>;

const deadline = { until: Date.parse(TEST_NOW) + 40_000, now: () => Date.parse(TEST_NOW) };
async function sync(w: Pick<World, 'deps'>) {
  const connected = await connectedOf(w.deps, owner, companyId);
  if (!connected.ok) throw new Error('not connected');
  const entry = await w.deps.directory.dealBook(companyId);
  return syncChoices(w.deps, owner, companyId, entry && { fileId: entry.fileId }, connected, deadline);
}
async function bookOf(w: World): Promise<DealBook> {
  const entry = await w.deps.directory.dealBook(companyId);
  if (!entry) throw new Error('no Deals file');
  const read = await w.deps.dealBooks.read({ fileId: entry.fileId });
  if (!read.ok) throw new Error('unreadable');
  return read.snapshot.value;
}
const partnerRows = async (w: World) => (await bookOf(w)).crm.filter((r) => r.kind === 'partner').map((r) => [r.crmId, r.crmName, r.desk]);
const choicesOf = async (w: World) => value(await w.crm.choices!.list());

describe('syncChoices', () => {
  it('does nothing for a CRM whose partners are companies', async () => {
    const deps = makeTestDeps({ companies: { u1: companyId } });
    await readPartners(deps, owner, { companyId });
    value(await crmConnect(deps, owner, { companyId, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'twenty-key-1234' }));
    const requests = deps.fakeCrms.twenty.requests;
    expect(await sync({ deps })).toEqual({ ok: true, snapshot: null });
    expect(deps.fakeCrms.twenty.requests).toBe(requests);
    expect(await deps.directory.dealBook(companyId)).toBeNull();
  });

  it('puts Desk’s choices, then writes the row of each choice HubSpot has: a label the account has gets none (Ruling 8)', async () => {
    const w = await world({ accountField: THEIRS });
    value(await crmSetUp(w.deps, owner, { companyId, lostStage: false, field: { use: 'partner' } }));
    w.deps.events.events.length = 0;
    const put = vi.spyOn(w.crm.choices!, 'put');
    const out = await sync(w);
    expect(put).toHaveBeenCalledWith([
      { value: w.northwind, label: 'Northwind', hidden: false }, { value: w.fabrikam, label: 'Fabrikam', hidden: false },
    ], deadline);
    // HubSpot already has a choice Fabrikam, the account’s own: Desk’s is left out, so Fabrikam gets no row.
    expect(await choicesOf(w)).toEqual([...THEIRS.choices!, { value: w.northwind, label: 'Northwind', hidden: false }]);
    expect(await partnerRows(w)).toEqual([[w.northwind, 'Northwind', w.northwind]]);
    expect(out).toEqual({ ok: true, snapshot: expect.objectContaining({ value: await bookOf(w) }) });
    const fileId = (await w.deps.directory.dealBook(companyId))!.fileId;
    const id = w.deps.crmConnections.rows[0]!.id;
    expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'crm.sync', fileId, entityIds: [id] })]);
    expect(JSON.stringify(w.deps.events.events)).not.toMatch(/Northwind|Fabrikam/);

    // Again: nothing differs, nothing is written.
    const requests = w.crm.requests;
    expect(await sync(w)).toMatchObject({ ok: true });
    expect(w.crm.requests).toBe(requests + 1);
    expect(w.deps.events.events).toHaveLength(1);
  });

  it('renames and hides Desk’s own choices with the partner, and leaves the account’s own as they are', async () => {
    const w = await world({ accountField: { ...THEIRS, choices: [{ value: 'x1', label: 'Acme', hidden: false }, { value: 'x2', label: 'Old', hidden: true }] } });
    value(await crmSetUp(w.deps, owner, { companyId, lostStage: false, field: { use: 'partner' } }));
    expect(await sync(w)).toMatchObject({ ok: true });
    value(await changePartner(w.deps, owner, { companyId, change: { kind: 'update', entity: 'account', id: w.fabrikam, patch: { company: 'Fabrikam Group' } } }));
    value(await changePartner(w.deps, owner, { companyId, change: { kind: 'markSigned', partnerId: w.fabReseller, signedDate: '2026-10-01' } }));
    value(await changePartner(w.deps, owner, { companyId, change: { kind: 'markExited', partnerId: w.fabReseller, exitedDate: '2026-10-20', reason: 'Moved on' } }));
    expect(await sync(w)).toMatchObject({ ok: true });
    expect(await choicesOf(w)).toEqual([
      { value: 'x1', label: 'Acme', hidden: false }, { value: 'x2', label: 'Old', hidden: true },
      { value: w.northwind, label: 'Northwind', hidden: false }, { value: w.fabrikam, label: 'Fabrikam Group', hidden: true },
    ]);
    expect(await partnerRows(w)).toEqual([[w.northwind, 'Northwind', w.northwind], [w.fabrikam, 'Fabrikam Group', w.fabrikam]]);
  });

  it('takes a put HubSpot refuses, 401 or 403, as a refused key: needs_key, and nothing written (Ruling 5)', async () => {
    for (const error of ['forbidden', 'auth'] as const) {
      const w = await world();
      value(await crmSetUp(w.deps, owner, { companyId, lostStage: false, field: { make: 'Partner' } }));
      w.deps.events.events.length = 0;
      w.crm.failChoicesNext(error);
      // Marked as the refused key, so a read can tell it from another failure (Ruling 5).
      expect(await sync(w)).toEqual({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('HubSpot'), keyRefused: true });
      expect(w.deps.crmConnections.rows[0]!.status).toBe('needs_key');
      expect(await w.deps.directory.dealBook(companyId)).toBeNull();
      expect(w.deps.events.events).toEqual([]);
    }
  });

  it('answers another failure in Desk’s words and writes nothing; the key stays good', async () => {
    const w = await world();
    value(await crmSetUp(w.deps, owner, { companyId, lostStage: false, field: { make: 'Partner' } }));
    w.crm.failChoicesNext('unavailable');
    expect(await sync(w)).toEqual({ ok: false, error: 'unavailable', message: COPY.HUBSPOT_UNREACHABLE });
    expect(w.deps.crmConnections.rows[0]!.status).toBe('active');
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
  });
});
