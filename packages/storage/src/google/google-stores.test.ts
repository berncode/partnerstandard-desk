// Plan 1's storage contract against fake Google, hand-edit cases included. Store-specific cases are in
// workbook-store.test.ts, and the Deals file's tab order and dropdowns are at the end of this file.
import { describe, expect, it } from 'vitest';
import { NOW } from '@partner-desk/core/test-builders';
import { runCaseStoreContract } from '../case-store.contract';
import { runCompanyFactsStoreContract } from '../company-facts-store.contract';
import { runDealBookStoreContract } from '../deal-book-store.contract';
import { runMapStoreContract } from '../map-store.contract';
import { runMarketStoreContract } from '../market-store.contract';
import { runProgramStoreContract } from '../program-store.contract';
import { runPartnerBookStoreContract } from '../partner-book-store.contract';
import { cacheReads, createReadCache } from '../read-cache';
import { MemoryFileLock, serializeApplies } from '../serialize';
import { DEALS_LAYOUT, MARKET_LAYOUT, PARTNERS_LAYOUT } from '../sheet-codec/layouts';
import { MAP_LAYOUT } from '../sheet-codec/map-layout';
import { asDealsVersion2, asDealsVersion3 } from '../sheet-codec/test-fixtures';
import { MemoryWriteMarks } from '../write-marks';
import { FakeGoogle, fakeClient } from './fake-google';
import { MemoryFolderStore } from './folders';
import { createGoogleDealBookStore } from './deal-book-store';
import { createGoogleMapStore } from './map-store';
import { createGoogleMarketStore } from './market-store';
import { createSheetMetaCache } from './meta-cache';
import { createGoogleCaseStore } from './case-store';
import { createGooglePartnerBookStore } from './partner-book-store';
import { createGoogleCompanyFactsStore, createGoogleProgramStore } from './program-store';
import { googleRawAccess, googleSettingsRawAccess } from './raw-access';
import type { RawAccess, SettingsRawAccess } from '../types';

const owner = { userId: 'u_contract', displayName: 'Anna Keller' };

function plain() {
  const fake = new FakeGoogle();
  return { fake, options: { client: fakeClient(fake), folders: new MemoryFolderStore() } };
}

const READ_TTL = 60_000;
const HAND_EDITS = [
  'breakRow', 'removeTab', 'renameTab', 'breakField', 'typeCell', 'deleteRow', 'editSubField', 'addUserNotes', 'typeRowWithoutId', 'copyRow',
  'setSchemaVersion', 'addTab', 'removeColumn',
] as const;

/**
 * As the app wires it: a shared layout cache, applies one at a time per file, reads cached per owner. A hand edit
 * shows up in the app once the cached copy expires, so each one moves the clock past the read cache's 60 seconds.
 */
function wrapped() {
  const { fake, options } = plain();
  let now = 0;
  const clock = () => now;
  const metaCache = createSheetMetaCache({ ttlMs: 600_000, clock });
  const cache = createReadCache({ ttlMs: READ_TTL, clock });
  const raw = (layout: Parameters<typeof googleRawAccess>[1]): RawAccess => {
    const inner = googleRawAccess(fake, layout);
    const out = { ...inner } as Record<string, unknown>;
    for (const name of HAND_EDITS) {
      out[name] = async (...args: unknown[]) => {
        const result = await (inner[name] as (...a: unknown[]) => Promise<unknown>)(...args);
        now += READ_TTL + 1;
        return result;
      };
    }
    return out as unknown as RawAccess;
  };
  return { options: { ...options, metaCache }, raw, wrap: { lock: new MemoryFileLock(), cache, marks: new MemoryWriteMarks() } };
}

runPartnerBookStoreContract('google (fake)', () => {
  const { fake, options } = plain();
  return { store: createGooglePartnerBookStore(options), owner, raw: googleRawAccess(fake, PARTNERS_LAYOUT) };
});

runPartnerBookStoreContract('google (fake), serialized and cached', () => {
  const { options, raw, wrap } = wrapped();
  const store = cacheReads(serializeApplies(createGooglePartnerBookStore(options), wrap.lock), wrap.cache, wrap.marks, { keyPrefix: owner.userId });
  return { store, owner, raw: raw(PARTNERS_LAYOUT) };
});

runMarketStoreContract('google (fake)', () => {
  const { fake, options } = plain();
  return { store: createGoogleMarketStore(options), owner, raw: googleRawAccess(fake, MARKET_LAYOUT) };
});

runMarketStoreContract('google (fake), serialized and cached', () => {
  const { options, raw, wrap } = wrapped();
  const store = cacheReads(serializeApplies(createGoogleMarketStore(options), wrap.lock), wrap.cache, wrap.marks, { keyPrefix: owner.userId });
  return { store, owner, raw: raw(MARKET_LAYOUT) };
});

runMapStoreContract('google (fake)', () => {
  const { fake, options } = plain();
  return { store: createGoogleMapStore(options), owner, raw: googleRawAccess(fake, MAP_LAYOUT) };
});

runMapStoreContract('google (fake), serialized and cached', () => {
  const { options, raw, wrap } = wrapped();
  const store = cacheReads(serializeApplies(createGoogleMapStore(options), wrap.lock), wrap.cache, wrap.marks, { keyPrefix: owner.userId });
  return { store, owner, raw: raw(MAP_LAYOUT) };
});

runDealBookStoreContract('google (fake)', () => {
  const { fake, options } = plain();
  return { store: createGoogleDealBookStore(options), owner, raw: googleRawAccess(fake, DEALS_LAYOUT) };
});

runDealBookStoreContract('google (fake), serialized and cached', () => {
  const { options, raw, wrap } = wrapped();
  const store = cacheReads(serializeApplies(createGoogleDealBookStore(options), wrap.lock), wrap.cache, wrap.marks, { keyPrefix: owner.userId });
  return { store, owner, raw: raw(DEALS_LAYOUT) };
});

/** Hand edits on a Company facts or program file, each moving the clock past the read cache's 60 seconds. */
function settingsRaw(fake: FakeGoogle, tick: () => void): SettingsRawAccess {
  const inner = googleSettingsRawAccess(fake);
  const edits = ['typeRow', 'typeCell', 'typeSetting', 'renameTab'] as const;
  const out = { ...inner };
  for (const name of edits) {
    out[name] = (async (...args: unknown[]) => {
      await (inner[name] as (...a: unknown[]) => Promise<void>)(...args);
      tick();
    }) as never;
  }
  return out;
}

runProgramStoreContract('google (fake)', () => {
  const { fake, options } = plain();
  return { store: createGoogleProgramStore(options), owner, raw: googleSettingsRawAccess(fake) };
});

runProgramStoreContract('google (fake), serialized and cached', () => {
  const { fake, options, wrap, tick } = wrappedSettings();
  const store = cacheReads(serializeApplies(createGoogleProgramStore(options), wrap.lock), wrap.cache, wrap.marks, { keyPrefix: owner.userId });
  return { store, owner, raw: settingsRaw(fake, tick) };
});

runCompanyFactsStoreContract('google (fake)', () => {
  const { fake, options } = plain();
  return { store: createGoogleCompanyFactsStore(options), owner, raw: googleSettingsRawAccess(fake) };
});

runCompanyFactsStoreContract('google (fake), serialized and cached', () => {
  const { fake, options, wrap, tick } = wrappedSettings();
  const store = cacheReads(serializeApplies(createGoogleCompanyFactsStore(options), wrap.lock), wrap.cache, wrap.marks, { keyPrefix: owner.userId });
  return { store, owner, raw: settingsRaw(fake, tick) };
});

runCaseStoreContract('google (fake)', () => {
  const { fake, options } = plain();
  return { store: createGoogleCaseStore(options), owner, raw: googleSettingsRawAccess(fake) };
});

runCaseStoreContract('google (fake), serialized and cached', () => {
  const { fake, options, wrap, tick } = wrappedSettings();
  const store = cacheReads(serializeApplies(createGoogleCaseStore(options), wrap.lock), wrap.cache, wrap.marks, { keyPrefix: owner.userId });
  return { store, owner, raw: settingsRaw(fake, tick) };
});

/** As `wrapped`, for the settings files: the clock moves with each hand edit. */
function wrappedSettings() {
  const { fake, options } = plain();
  let now = 0;
  const clock = () => now;
  const metaCache = createSheetMetaCache({ ttlMs: 600_000, clock });
  const cache = createReadCache({ ttlMs: READ_TTL, clock });
  return {
    fake, options: { ...options, metaCache }, tick: () => { now += READ_TTL + 1; },
    wrap: { lock: new MemoryFileLock(), cache, marks: new MemoryWriteMarks() },
  };
}

describe('the Deals file on Google (Deals format version 4)', () => {
  type Validation = { range: { sheetId: number; startColumnIndex: number }; rule: { condition: { values: Array<{ userEnteredValue: string }> } } };
  const LEADS = 'We lead|Partner leads|Together';
  const listsOn = (validations: unknown[], sheetId: number) => (validations as Validation[]).filter((v) => v.range.sheetId === sheetId)
    .map((v) => [v.range.startColumnIndex, v.rule.condition.values.map((c) => c.userEnteredValue).join('|')]);

  it('a new file has Deal flow and CRM before _meta, their headers frozen and a dropdown on each stage, and Who leads its dropdown', async () => {
    const { fake, options } = plain();
    const { fileId } = await createGoogleDealBookStore(options).create(owner, 'co_abcdefghij');
    const sheet = fake.spreadsheet(fileId)!;
    const tabs = [...sheet.sheets].sort((a, b) => a.index - b.index);
    expect(tabs.map((t) => t.title)).toEqual(['Start here', 'Deals', 'Registrations', 'Deal flow', 'CRM', '_meta']);
    const flow = tabs.find((t) => t.title === 'Deal flow')!;
    expect(flow.frozenRows).toBe(1);
    expect(tabs.find((t) => t.title === 'CRM')!.frozenRows).toBe(1);
    expect(listsOn(sheet.validations, flow.sheetId)).toEqual([[2, LEADS], [3, LEADS], [4, LEADS], [5, LEADS]]);
    const deals = tabs.find((t) => t.title === 'Deals')!;
    const lead = DEALS_LAYOUT.columns.deal.findIndex((c) => c.key === 'lead');
    expect(listsOn(sheet.validations, deals.sheetId)).toContainEqual([lead, LEADS]);
  });

  it('a version 2 file’s next save makes the Deal flow tab after Registrations and before _meta, with its dropdowns', async () => {
    const { fake, options } = plain();
    const store = createGoogleDealBookStore(options);
    const { fileId } = await store.create(owner, 'co_abcdefghij');
    const added = await store.apply({ fileId }, { kind: 'add', values: { partnerId: 'p_res001', customer: 'Northwind' } }, { now: NOW, actor: 'Ruth' });
    if (!added.ok) throw new Error(added.message);
    // The file as a version 2 build left it, with a tab of the person's own at the end.
    const old = asDealsVersion2(fake.getWorkbook(fileId));
    old['My notes'] = [['Note'], ['Ask Northwind about the second site']];
    fake.setWorkbook(fileId, old);
    expect(await store.read({ fileId })).toMatchObject({ ok: true, snapshot: { value: { dealFlows: [] }, issues: [] } });
    expect(fake.getWorkbook(fileId)).toEqual(old);

    const set = await store.apply({ fileId }, {
      kind: 'setFlow', partnerId: 'p_res001', leads: { registered: 'partner', first_call: null, demo: 'together', negotiation: null }, expectedUpdatedAt: null,
    }, { now: NOW, actor: 'Ruth' });
    expect(set.ok).toBe(true);
    const sheet = fake.spreadsheet(fileId)!;
    const tabs = [...sheet.sheets].sort((a, b) => a.index - b.index).map((t) => t.title);
    expect(tabs).toEqual(['Start here', 'Deals', 'Registrations', 'Deal flow', 'CRM', '_meta', 'My notes']);
    const flow = sheet.sheets.find((t) => t.title === 'Deal flow')!;
    expect(flow.frozenRows).toBe(1);
    expect(listsOn(sheet.validations, flow.sheetId)).toEqual([[2, LEADS], [3, LEADS], [4, LEADS], [5, LEADS]]);
    const wb = fake.getWorkbook(fileId);
    expect(wb['Deal flow']![0]).toEqual(DEALS_LAYOUT.columns.dealFlow.map((c) => c.header));
    expect(wb['Deal flow']![1]!.slice(1, 6)).toEqual(['p_res001', 'Partner leads', '', 'Together', '']);
    expect(wb['_meta']!.find((row) => row[0] === 'schemaVersion')).toEqual(['schemaVersion', 4]);
    expect(wb['My notes']).toEqual(old['My notes']);
  });

  it('a version 3 file’s next save adds CRM ID after the person’s own columns and the CRM tab after Deal flow and before _meta', async () => {
    const { fake, options } = plain();
    const store = createGoogleDealBookStore(options);
    const { fileId } = await store.create(owner, 'co_abcdefghij');
    const added = await store.apply({ fileId }, { kind: 'add', values: { partnerId: 'p_res001', customer: 'Northwind' } }, { now: NOW, actor: 'Ruth' });
    if (!added.ok) throw new Error(added.message);
    const old = asDealsVersion3(fake.getWorkbook(fileId));
    old['My notes'] = [['Note'], ['Ask Northwind about the second site']];
    fake.setWorkbook(fileId, old);
    expect(await store.read({ fileId })).toMatchObject({ ok: true, snapshot: { value: { crm: [] }, issues: [] } });
    expect(fake.getWorkbook(fileId)).toEqual(old);

    const set = await store.apply({ fileId }, { kind: 'crmPut', row: { id: 'cr_stg001', kind: 'stage', crmId: 'stage-a', crmName: 'Qualified', desk: 'demo' } }, { now: NOW, actor: 'Ruth' });
    expect(set.ok).toBe(true);
    const sheet = fake.spreadsheet(fileId)!;
    expect([...sheet.sheets].sort((a, b) => a.index - b.index).map((t) => t.title))
      .toEqual(['Start here', 'Deals', 'Registrations', 'Deal flow', 'CRM', '_meta', 'My notes']);
    expect(sheet.sheets.find((t) => t.title === 'CRM')!.frozenRows).toBe(1);
    const wb = fake.getWorkbook(fileId);
    expect(wb['CRM']![0]).toEqual(DEALS_LAYOUT.columns.crmRow.map((c) => c.header));
    expect(wb['CRM']![1]).toEqual(['cr_stg001', 'stage', 'stage-a', 'Qualified', 'demo', NOW, 'Ruth']);
    expect(wb['Deals']![0]!.slice(-1)).toEqual(['CRM ID']);
    expect(wb['_meta']!.find((row) => row[0] === 'schemaVersion')).toEqual(['schemaVersion', 4]);
    expect(wb['My notes']).toEqual(old['My notes']);
  });
});
