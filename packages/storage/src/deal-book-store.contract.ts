// The Deals file cases, hand edits behind `raw`.
import { describe, expect, it, type TestContext } from 'vitest';
import type { ChangeStamp, Deal, DealBookChange, DealChange, DealFlowLeads, Registration } from '@partner-desk/core';
import { SHEET_COPY } from '@partner-desk/copy';
import { expectOk, NOW, snapshotOf, STALE } from './contract-helpers';
import type { Workbook } from './sheet-codec/grid';
import { DEALS_LAYOUT } from './sheet-codec/layouts';
import { CURRENT_SCHEMA_VERSIONS } from './sheet-codec/version';
import type { ContractHarness, DealBookStore, FileRef } from './types';

const COMPANY_ID = 'co_contract01';
/** Rows of the Partners file: a deal names them by id, and this file never holds them. */
const PARTNER_ID = 'p_contract1';
const PERSON_ID = 'e_contract1';
const SEEDED_AT = '2026-10-01T09:00:00.000Z';
/** What an add starts every deal at: the first stage, since the stamp's day, as agreed. */
const SEEDED_STAGE = { stage: 'registered', stageSince: SEEDED_AT.slice(0, 10), lead: null, crmId: null } as const;

/** Every field a deal has, as an add gives it. */
const OPEN_DEAL: Record<string, unknown> = {
  partnerId: PARTNER_ID, customer: 'Omega GmbH', customerWebsite: 'https://omega.example', name: 'Invoice suite', value: 24000,
  status: 'open', closedOn: null, broughtBy: 'partner', ourOwner: 'Ruth', partnerOwnerId: PERSON_ID, nextStep: 'Send the offer',
};
const WON_DEAL: Record<string, unknown> = {
  partnerId: PARTNER_ID, customer: 'Sigma AG', customerWebsite: '', name: '', value: null, status: 'won', closedOn: '2026-09-30',
  broughtBy: 'us', ourOwner: '', partnerOwnerId: null, nextStep: '',
};
/** Every field but the partner, which stays with the deal, and the day of its stage, which the app sets. */
const EVERY_FIELD: Record<string, unknown> = {
  customer: 'Omega Holding', customerWebsite: 'omega-holding.example', name: 'Invoice suite, phase 2', value: 12500.5, status: 'lost',
  stage: 'demo', closedOn: '2026-10-15', broughtBy: 'us', ourOwner: 'Sam', partnerOwnerId: 'e_contract2', nextStep: 'Ask again in spring',
};

/** What a person at the partner types when registering a deal: every field the form has. */
const REGISTERED: Record<string, unknown> = {
  partnerId: PARTNER_ID, registeredById: PERSON_ID, customer: 'Northwind GmbH', customerWebsite: 'https://northwind.example',
  name: 'Warehouse rollout', value: 18000.5, workDone: 'Two calls with their IT lead; a demo is booked.',
};
const OTHER_REGISTERED: Record<string, unknown> = {
  partnerId: PARTNER_ID, registeredById: PERSON_ID, customer: 'Litware', customerWebsite: 'litware.example', name: '', value: null,
  workDone: 'First call done.',
};
/** The owner's date when the registrations came in, and the answer hours of Company facts. */
const REGISTERED_ON = '2026-10-28';
const REGISTER = (values: Record<string, unknown>): DealBookChange => ({ kind: 'register', values, registeredOn: REGISTERED_ON, answerHours: 48 });

/** No stage set: what an agreement's four leads start at. */
const NO_LEADS: DealFlowLeads = { registered: null, first_call: null, demo: null, negotiation: null };
/** The deal-flow agreement of the partner `PARTNER_ID`, set from a read at `expectedUpdatedAt` (null: it has none). */
const SET_FLOW = (leads: Partial<DealFlowLeads>, expectedUpdatedAt: string | null, partnerId = PARTNER_ID): DealBookChange => ({
  kind: 'setFlow', partnerId, leads: { ...NO_LEADS, ...leads }, expectedUpdatedAt,
});
/** The Deal flow tab's header row, as a new file has it. */
const FLOW_HEADER = ['ID', 'Partner', 'Registered', 'First call', 'Demo', 'Negotiation', 'Updated', 'Updated by'];

/** The CRM tab's header row, as a new file has it. */
const CRM_HEADER = ['ID', 'Kind', 'CRM ID', 'CRM name', 'Desk', 'Updated', 'Updated by'];
/** A CRM deal as the sync sets it: every value the CRM holds, and the partner type it goes under. */
const CRM_DEAL = {
  partnerId: PARTNER_ID, crmId: 'crm-opp-1', customer: 'Contoso', customerWebsite: 'contoso.example', name: 'Renewal', value: 9000, status: 'open',
  stage: 'demo', stageSince: '2026-10-20', closedOn: null, ourOwner: 'Sam',
} as const;
const CRM_STAGE_ROW = { id: 'cr_stg001', kind: 'stage', crmId: 'stage-a', crmName: 'Qualified', desk: 'first_call' } as const;
const CRM_PARTNER_ROW = { id: 'cr_prt001', kind: 'partner', crmId: 'company-a', crmName: 'Contoso', desk: 'a_contoso1' } as const;

/** Every DealBookStore implementation must pass this suite. */
export function runDealBookStoreContract(name: string, make: () => ContractHarness<DealBookStore>): void {
  describe(`DealBookStore contract: ${name}`, () => {
    const stamp: ChangeStamp = { now: NOW, actor: 'Ruth' };

    /** A new book holding an open and a won deal, made in one applyMany. */
    async function seeded() {
      const harness = make();
      const file = await harness.store.create(harness.owner, COMPANY_ID);
      const ref: FileRef = { fileId: file.fileId };
      const result = expectOk(await harness.store.applyMany(ref, [
        { kind: 'add', values: OPEN_DEAL }, { kind: 'add', values: WON_DEAL },
      ], { ...stamp, now: SEEDED_AT }));
      const [open, won] = result.snapshot.value.deals as [Deal, Deal];
      return { ...harness, ref, file, book: result.snapshot.value, open, won };
    }

    async function apply(store: DealBookStore, ref: FileRef, change: DealBookChange, at: ChangeStamp = stamp) {
      return expectOk(await store.apply(ref, change, at));
    }

    it('links to the file it created', async () => {
      const { store, ref, file } = await seeded();
      expect(store.urlFor(ref)).toBe(file.fileUrl);
    });

    it('reads a new file as an empty book of its company', async () => {
      const { store, owner, raw } = make();
      const file = await store.create(owner, COMPANY_ID);
      expect(snapshotOf(await store.read({ fileId: file.fileId }))).toEqual({
        value: { companyId: COMPANY_ID, deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [],
      });
      // The file's tabs, in order, where the adapter keeps a workbook.
      if (raw) {
        const { workbook } = await raw.dump(file.fileId) as { workbook: Workbook };
        expect(Object.keys(workbook)).toEqual(['Start here', 'Deals', 'Registrations', 'Deal flow', 'CRM', '_meta']);
        expect(workbook['Deal flow']).toEqual([FLOW_HEADER]);
        expect(workbook['CRM']).toEqual([CRM_HEADER]);
      }
    });

    it('adds a deal with every field and reads it back as it was given', async () => {
      const { store, ref, book } = await seeded();
      const result = await apply(store, ref, { kind: 'add', values: OPEN_DEAL });
      expect(result.entityId).toMatch(/^d_[0-9a-z]{6}$/);
      const after = snapshotOf(await store.read(ref));
      expect(result.snapshot).toEqual(after);
      expect(after.value).toEqual({
        companyId: COMPANY_ID,
        deals: [...book.deals, { ...OPEN_DEAL, id: result.entityId, stage: 'registered', stageSince: NOW.slice(0, 10), lead: null, crmId: null, updatedAt: NOW, updatedBy: 'Ruth' }],
        registrations: [],
        dealFlows: [], crm: [],
      });
      expect(after.issues).toEqual([]);
    });

    it('reads the seeded deals back with every field, the other file’s ids included', async () => {
      const { store, ref, open, won } = await seeded();
      const after = snapshotOf(await store.read(ref));
      expect(after.value.deals).toEqual([
        { ...OPEN_DEAL, ...SEEDED_STAGE, id: open.id, updatedAt: SEEDED_AT, updatedBy: 'Ruth' },
        { ...WON_DEAL, ...SEEDED_STAGE, id: won.id, updatedAt: SEEDED_AT, updatedBy: 'Ruth' },
      ]);
      // A Partners id and a People id are not rows of this file: nothing to report.
      expect(after.issues).toEqual([]);
    });

    it('updates every field with the current Updated value and leaves the other deal alone', async () => {
      const { store, ref, open, won } = await seeded();
      await apply(store, ref, { kind: 'update', id: open.id, patch: EVERY_FIELD, expectedUpdatedAt: open.updatedAt });
      const after = snapshotOf(await store.read(ref));
      // Closed as lost at Demo: the day of its stage does not move.
      expect(after.value.deals).toEqual([{ ...open, ...EVERY_FIELD, stage: 'demo', stageSince: '2026-10-01', updatedAt: NOW, updatedBy: 'Ruth' }, won]);
      expect(after.issues).toEqual([]);
    });

    it('clears the fields that can be empty', async () => {
      const { store, ref, open } = await seeded();
      const cleared = { customerWebsite: '', name: '', value: null, ourOwner: '', partnerOwnerId: null, nextStep: '' };
      await apply(store, ref, { kind: 'update', id: open.id, patch: cleared });
      expect(snapshotOf(await store.read(ref)).value.deals[0]).toEqual({ ...open, ...cleared, updatedAt: NOW, updatedBy: 'Ruth' });
    });

    it('deletes a deal and leaves the other alone', async () => {
      const { store, ref, open, won } = await seeded();
      const result = await apply(store, ref, { kind: 'delete', id: open.id });
      const after = snapshotOf(await store.read(ref));
      expect(result.snapshot).toEqual(after);
      expect(after.value.deals).toEqual([won]);
      expect(after.issues).toEqual([]);
    });

    it('rejects a stale update as a conflict and writes nothing', async () => {
      const { store, ref, raw, open } = await seeded();
      const dumpBefore = raw && (await raw.dump(ref.fileId));
      const before = snapshotOf(await store.read(ref));
      expect(await store.apply(ref, { kind: 'update', id: open.id, patch: { nextStep: 'x' }, expectedUpdatedAt: STALE }, stamp))
        .toMatchObject({ ok: false, error: 'conflict' });
      expect(snapshotOf(await store.read(ref))).toEqual(before);
      if (raw) expect(await raw.dump(ref.fileId)).toEqual(dumpBefore);
    });

    it('returns field errors for an invalid change and writes nothing', async () => {
      const { store, ref, raw } = await seeded();
      const dumpBefore = raw && (await raw.dump(ref.fileId));
      const before = snapshotOf(await store.read(ref));
      expect(await store.apply(ref, { kind: 'add', values: { partnerId: PARTNER_ID, customer: ' ' } }, stamp))
        .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { customer: expect.any(String) } });
      expect(snapshotOf(await store.read(ref))).toEqual(before);
      if (raw) expect(await raw.dump(ref.fileId)).toEqual(dumpBefore);
    });

    it('reports not_found for a missing id and writes nothing', async () => {
      const { store, ref } = await seeded();
      const before = snapshotOf(await store.read(ref));
      expect(await store.apply(ref, { kind: 'update', id: 'd_missing', patch: { nextStep: 'x' } }, stamp)).toMatchObject({ ok: false, error: 'not_found' });
      expect(await store.apply(ref, { kind: 'delete', id: 'd_missing' }, stamp)).toMatchObject({ ok: false, error: 'not_found' });
      expect(snapshotOf(await store.read(ref))).toEqual(before);
    });

    describe('the deal-flow agreement and a deal’s lead', () => {
      it('sets an agreement and reads it back; a second set from the same read is a conflict and writes nothing', async () => {
        const { store, ref, raw, book } = await seeded();
        const set = await apply(store, ref, SET_FLOW({ registered: 'partner', demo: 'together', negotiation: 'us' }, null));
        expect(set.entityId).toMatch(/^df_[0-9a-z]{6}$/);
        const read = snapshotOf(await store.read(ref));
        expect(set.snapshot).toEqual(read);
        const agreement = {
          id: set.entityId, partnerId: PARTNER_ID, registered: 'partner', first_call: null, demo: 'together', negotiation: 'us', updatedAt: NOW, updatedBy: 'Ruth',
        };
        expect(read.value).toEqual({ ...book, dealFlows: [agreement] });
        expect(read.issues).toEqual([]);

        // The same read again: the partner has an agreement now. Nothing is written.
        const dumpBefore = raw && (await raw.dump(ref.fileId));
        expect(await store.apply(ref, SET_FLOW({ demo: 'us' }, null), stamp)).toMatchObject({ ok: false, error: 'conflict' });
        expect(await store.apply(ref, SET_FLOW({ demo: 'us' }, STALE), stamp)).toMatchObject({ ok: false, error: 'conflict' });
        expect(snapshotOf(await store.read(ref))).toEqual(read);
        if (raw) expect(await raw.dump(ref.fileId)).toEqual(dumpBefore);

        // From its own time: changed in place, the same row. Clearing every stage keeps the row.
        const later: ChangeStamp = { now: '2026-10-29T08:00:00.000Z', actor: 'Desk Agent for Ruth' };
        await apply(store, ref, SET_FLOW({ first_call: 'us' }, NOW), later);
        const cleared = await apply(store, ref, SET_FLOW({}, later.now));
        expect(cleared.entityId).toBe(set.entityId);
        expect(snapshotOf(await store.read(ref)).value.dealFlows).toEqual([{ ...agreement, ...NO_LEADS, updatedAt: NOW, updatedBy: 'Ruth' }]);
        if (raw) expect(await raw.rowIds(ref.fileId, 'dealFlow')).toEqual([set.entityId]);
        // Another partner type gets a row of its own.
        const other = await apply(store, ref, SET_FLOW({ demo: 'partner' }, null, 'p_contract2'));
        expect(snapshotOf(await store.read(ref)).value.dealFlows.map((f) => [f.id, f.partnerId, f.demo])).toEqual([
          [set.entityId, PARTNER_ID, null], [other.entityId, 'p_contract2', 'partner'],
        ]);
      });

      it('Who leads round-trips, and a stage picked clears it in the file', async () => {
        const { store, ref, raw, open, won } = await seeded();
        await apply(store, ref, { kind: 'update', id: open.id, patch: { lead: 'together' }, expectedUpdatedAt: open.updatedAt });
        expect(snapshotOf(await store.read(ref)).value.deals[0]).toEqual({ ...open, lead: 'together', updatedAt: NOW, updatedBy: 'Ruth' });
        if (raw) expect(await raw.fieldOf(ref.fileId, 'deal', open.id, 'lead')).toBe('Together');
        // Another field keeps it.
        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Book the demo' } });
        expect(snapshotOf(await store.read(ref)).value.deals[0]).toMatchObject({ lead: 'together', nextStep: 'Book the demo' });

        // A stage picked: the deal follows the agreement again, and the cell is empty.
        await apply(store, ref, { kind: 'update', id: open.id, patch: { stage: 'demo' } });
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals[0]).toMatchObject({ stage: 'demo', lead: null });
        expect(read.issues).toEqual([]);
        if (raw) expect(await raw.fieldOf(ref.fileId, 'deal', open.id, 'lead')).toBe('');

        // A won deal takes none, and nothing is written.
        const dumpBefore = raw && (await raw.dump(ref.fileId));
        expect(await store.apply(ref, { kind: 'update', id: won.id, patch: { lead: 'us' } }, stamp))
          .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { lead: expect.any(String) } });
        if (raw) expect(await raw.dump(ref.fileId)).toEqual(dumpBefore);
      });
    });

    describe('the CRM', () => {
      it('keeps CRM rows: put, replace by id, drop', async () => {
        const { store, ref, raw } = await seeded();
        const put = await apply(store, ref, { kind: 'crmPut', row: CRM_STAGE_ROW });
        expect(put.entityId).toBe('cr_stg001');
        expect(put.snapshot).toEqual(snapshotOf(await store.read(ref)));
        await apply(store, ref, { kind: 'crmPut', row: CRM_PARTNER_ROW });
        const read = snapshotOf(await store.read(ref));
        expect(read.value.crm).toEqual([
          { ...CRM_STAGE_ROW, updatedAt: NOW, updatedBy: 'Ruth' }, { ...CRM_PARTNER_ROW, updatedAt: NOW, updatedBy: 'Ruth' },
        ]);
        expect(read.issues).toEqual([]);
        if (raw) expect(await raw.rowIds(ref.fileId, 'crmRow')).toEqual(['cr_stg001', 'cr_prt001']);

        // Put again with the same id: replaced in place, the same row.
        const later: ChangeStamp = { now: '2026-10-29T08:00:00.000Z', actor: 'Desk Agent for Ruth' };
        await apply(store, ref, { kind: 'crmPut', row: { ...CRM_STAGE_ROW, desk: 'demo' } }, later);
        expect(snapshotOf(await store.read(ref)).value.crm).toEqual([
          { ...CRM_STAGE_ROW, desk: 'demo', updatedAt: later.now, updatedBy: later.actor }, { ...CRM_PARTNER_ROW, updatedAt: NOW, updatedBy: 'Ruth' },
        ]);
        if (raw) expect(await raw.rowIds(ref.fileId, 'crmRow')).toEqual(['cr_stg001', 'cr_prt001']);

        await apply(store, ref, { kind: 'crmDrop', id: 'cr_stg001' });
        expect(snapshotOf(await store.read(ref)).value.crm).toEqual([{ ...CRM_PARTNER_ROW, updatedAt: NOW, updatedBy: 'Ruth' }]);
        if (raw) expect(await raw.rowIds(ref.fileId, 'crmRow')).toEqual(['cr_prt001']);
        // Dropping a row that is not there is gone, and writes nothing.
        expect(await store.apply(ref, { kind: 'crmDrop', id: 'cr_stg001' }, stamp)).toMatchObject({ ok: false, error: 'not_found' });
      });

      it('keeps a CRM deal Desk made, with the registration it came from or none', async () => {
        const { store, ref, raw } = await seeded();
        const made = { id: 'cr_mad001', kind: 'made', crmId: 'crm-opp-1', crmName: 'Renewal', desk: 'dr_contract1' } as const;
        const earlier = { ...made, id: 'cr_mad002', crmId: 'crm-opp-2', desk: '' } as const;
        await apply(store, ref, { kind: 'crmPut', row: made });
        await apply(store, ref, { kind: 'crmPut', row: earlier });
        const read = snapshotOf(await store.read(ref));
        expect(read.value.crm).toEqual([{ ...made, updatedAt: NOW, updatedBy: 'Ruth' }, { ...earlier, updatedAt: NOW, updatedBy: 'Ruth' }]);
        expect(read.issues).toEqual([]);
        if (raw) expect(await raw.rowIds(ref.fileId, 'crmRow')).toEqual(['cr_mad001', 'cr_mad002']);
      });

      it('applies a crmSet that adds a deal and a crmPut in one batch', async () => {
        const { store, ref, book, raw } = await seeded();
        const result = expectOk(await store.applyMany(ref, [{ kind: 'crmSet', values: CRM_DEAL }, { kind: 'crmPut', row: CRM_STAGE_ROW }], stamp));
        const read = snapshotOf(await store.read(ref));
        expect(result.snapshot).toEqual(read);
        expect(read.value.deals).toEqual([
          ...book.deals,
          {
            ...CRM_DEAL, id: expect.stringMatching(/^d_[0-9a-z]{6}$/), broughtBy: 'unset', nextStep: '', lead: null, partnerOwnerId: null,
            updatedAt: NOW, updatedBy: 'Ruth',
          },
        ]);
        expect(read.value.crm).toEqual([{ ...CRM_STAGE_ROW, updatedAt: NOW, updatedBy: 'Ruth' }]);
        expect(read.issues).toEqual([]);
        if (raw) expect(await raw.fieldOf(ref.fileId, 'deal', read.value.deals[2]!.id, 'crmId')).toBe('crm-opp-1');
      });
    });

    describe('applyMany', () => {
      it('adds a batch in one go, each deal with an id of its own', async () => {
        const { store, ref, book } = await seeded();
        const result = expectOk(await store.applyMany(ref, [
          { kind: 'add', values: { partnerId: PARTNER_ID, customer: 'Kappa SE' } },
          { kind: 'add', values: { partnerId: PARTNER_ID, customer: 'Lambda KG', status: 'won' } },
        ], stamp));
        const [kappa, lambda] = result.entityIds;
        expect(kappa).toMatch(/^d_[0-9a-z]{6}$/);
        expect(lambda).not.toBe(kappa);
        const after = snapshotOf(await store.read(ref));
        expect(result.snapshot).toEqual(after);
        expect(after.value.deals.slice(0, 2)).toEqual(book.deals);
        expect(after.value.deals.slice(2).map((d) => [d.id, d.customer, d.status, d.closedOn])).toEqual([
          [kappa, 'Kappa SE', 'open', null], [lambda, 'Lambda KG', 'won', NOW.slice(0, 10)],
        ]);
      });

      it('writes nothing when one change is refused, and says how many came before it', async () => {
        const { store, ref, raw } = await seeded();
        const dumpBefore = raw && (await raw.dump(ref.fileId));
        const before = snapshotOf(await store.read(ref));
        const changes: DealChange[] = [
          { kind: 'add', values: { partnerId: PARTNER_ID, customer: 'Kappa SE' } },
          { kind: 'add', values: { partnerId: PARTNER_ID, customer: ' ' } },
        ];
        expect(await store.applyMany(ref, changes, stamp)).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { customer: expect.any(String) }, valid: 1 });
        expect(snapshotOf(await store.read(ref))).toEqual(before);
        if (raw) expect(await raw.dump(ref.fileId)).toEqual(dumpBefore);
      });

      it('reports unknown files', async () => {
        const { store } = make();
        expect(await store.applyMany({ fileId: 'does-not-exist' }, [{ kind: 'add', values: OPEN_DEAL }], stamp)).toMatchObject({ ok: false, error: 'file_not_found' });
      });
    });

    it('keeps two files apart', async () => {
      const { store, owner, ref, book } = await seeded();
      const other = await store.create(owner, 'co_contract02');
      await apply(store, { fileId: other.fileId }, { kind: 'add', values: { partnerId: 'p_other01', customer: 'Only in the other' } });
      expect(snapshotOf(await store.read(ref)).value).toEqual(book);
      const read = snapshotOf(await store.read({ fileId: other.fileId })).value;
      expect(read.companyId).toBe('co_contract02');
      expect(read.deals.map((d) => d.customer)).toEqual(['Only in the other']);
    });

    describe('hand edits', () => {
      /** A seeded file with its raw access; the case is skipped when the adapter gives none. */
      async function edited(ctx: TestContext) {
        const harness = await seeded();
        if (!harness.raw) ctx.skip();
        return { ...harness, raw: harness.raw! };
      }

      it('leaves out a row whose status or value it cannot read, reports it, and keeps it through a save of another row', async (ctx) => {
        const { store, ref, raw, open, won } = await edited(ctx);
        await raw.typeCell(ref.fileId, 'deal', open.id, 'status', 'Maybe');
        await raw.typeCell(ref.fileId, 'deal', won.id, 'value', 'abc');
        const maybe = await raw.rowOf(ref.fileId, 'deal', open.id);
        const abc = await raw.rowOf(ref.fileId, 'deal', won.id);
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals).toEqual([]);
        expect(read.issues).toHaveLength(2);
        expect(read.issues.every((i) => i.tab === 'Deals' && i.row > 0)).toBe(true);

        const added = await apply(store, ref, { kind: 'add', values: { partnerId: PARTNER_ID, customer: 'Kappa SE' } });
        await apply(store, ref, { kind: 'update', id: added.entityId!, patch: { nextStep: 'Call on Monday' } });

        expect(await raw.rowIds(ref.fileId, 'deal')).toEqual([open.id, won.id, added.entityId]);
        expect(await raw.rowOf(ref.fileId, 'deal', open.id)).toEqual(maybe);
        expect(await raw.rowOf(ref.fileId, 'deal', won.id)).toEqual(abc);
        const after = snapshotOf(await store.read(ref));
        expect(after.value.deals.map((d) => d.id)).toEqual([added.entityId]);
        expect(after.issues).toEqual(read.issues);
      });

      it('keeps a won deal whose Closed on it cannot read, with no date and an issue, and a save of its next step leaves the typed cell', async (ctx) => {
        const { store, ref, raw, won } = await edited(ctx);
        await raw.typeCell(ref.fileId, 'deal', won.id, 'closedOn', 'end of September');
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals.find((d) => d.id === won.id)).toEqual({ ...won, closedOn: null });
        expect(read.issues).toHaveLength(1);
        expect(read.issues[0]).toMatchObject({ tab: 'Deals', row: expect.any(Number) });

        await apply(store, ref, { kind: 'update', id: won.id, patch: { nextStep: 'Ask for a reference' } });
        const typed = (await raw.rowOf(ref.fileId, 'deal', won.id)) as unknown[];
        expect(typed).toContain('end of September');
        const after = snapshotOf(await store.read(ref));
        expect(after.value.deals.find((d) => d.id === won.id)).toMatchObject({ status: 'won', closedOn: null, nextStep: 'Ask for a reference' });
        expect(after.issues).toEqual(read.issues);
      });

      it('keeps a tab of the person’s own through a save', async (ctx) => {
        const { store, ref, raw, open } = await edited(ctx);
        await raw.addTab(ref.fileId, 'My notes', [['Note', 'When'], ['Ask Omega about the second site', '2026-11-10'], ['=1+1', 42]]);
        const notes = await raw.tabRows(ref.fileId, 'My notes');
        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        await apply(store, ref, { kind: 'add', values: { partnerId: PARTNER_ID, customer: 'Kappa SE' } });
        expect(await raw.tabRows(ref.fileId, 'My notes')).toEqual(notes);
        expect(snapshotOf(await store.read(ref)).issues).toEqual([]);
      });

      it('does not read a file of a newer format version, and an apply writes nothing', async (ctx) => {
        const { store, ref, raw, open } = await edited(ctx);
        await raw.setSchemaVersion(ref.fileId, CURRENT_SCHEMA_VERSIONS.deals + 1);
        expect(await store.read(ref)).toMatchObject({ ok: false, error: 'structure' });
        const before = await raw.dump(ref.fileId);
        expect(await store.apply(ref, { kind: 'update', id: open.id, patch: { nextStep: 'x' } }, stamp)).toMatchObject({ ok: false, error: 'structure' });
        expect(await raw.dump(ref.fileId)).toEqual(before);
      });

      /**
       * The seeded file as a version 1 build left it: no Stage, In this stage since, Who leads and CRM ID columns, no Deal
       * flow and CRM tabs, version 1, and a column of the person's own on the Deals tab. Answers the person's notes.
       */
      async function asVersion1({ raw, ref, open }: Awaited<ReturnType<typeof edited>>) {
        await raw.removeColumn(ref.fileId, 'deal', 'Stage');
        await raw.removeColumn(ref.fileId, 'deal', 'In this stage since');
        await raw.removeColumn(ref.fileId, 'deal', 'Who leads');
        await raw.removeColumn(ref.fileId, 'deal', 'CRM ID');
        await raw.removeTab(ref.fileId, 'dealFlow');
        await raw.removeTab(ref.fileId, 'crmRow');
        await raw.setSchemaVersion(ref.fileId, 1);
        await raw.addUserNotes(ref.fileId, 'deal', 'My notes', { [open.id]: 'keep me' }, 'Call Omega back in May');
        return raw.userNotes(ref.fileId, 'deal', 'My notes');
      }

      /**
       * The seeded file as a version 2 build left it: no Who leads and CRM ID columns, no Deal flow and CRM tabs, version 2, and a column of
       * the person's own on the Deals tab. Answers the person's notes.
       */
      async function asVersion2({ raw, ref, open }: Awaited<ReturnType<typeof edited>>) {
        await raw.removeColumn(ref.fileId, 'deal', 'Who leads');
        await raw.removeColumn(ref.fileId, 'deal', 'CRM ID');
        await raw.removeTab(ref.fileId, 'dealFlow');
        await raw.removeTab(ref.fileId, 'crmRow');
        await raw.setSchemaVersion(ref.fileId, 2);
        await raw.addUserNotes(ref.fileId, 'deal', 'My notes', { [open.id]: 'keep me' }, 'Call Omega back in May');
        return raw.userNotes(ref.fileId, 'deal', 'My notes');
      }

      const schemaVersionOf = async (raw: NonNullable<ContractHarness<DealBookStore>['raw']>, ref: FileRef) =>
        (await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.meta))?.find((row) => row[0] === 'schemaVersion');

      it('a version 2 file reads with every deal as agreed; its next save adds Who leads after the person’s own columns, the Deal flow tab, and version 3', async (ctx) => {
        const harness = await edited(ctx);
        const { store, ref, raw, open, won } = harness;
        const notes = await asVersion2(harness);
        const unread = await raw.dump(ref.fileId);
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals).toEqual([open, won]);
        expect(read.value.dealFlows).toEqual([]);
        expect(read.issues).toEqual([]);
        // Reading writes nothing.
        expect(await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.dealFlow)).toBeNull();
        expect(await raw.dump(ref.fileId)).toEqual(unread);

        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        const header = (await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.deal))![0]!;
        expect(header.slice(-3)).toEqual(['My notes', 'Who leads', 'CRM ID']);
        expect(await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.crmRow)).toEqual([CRM_HEADER]);
        expect(await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.dealFlow)).toEqual([FLOW_HEADER]);
        expect(await schemaVersionOf(raw, ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
        expect(await raw.userNotes(ref.fileId, 'deal', 'My notes')).toEqual(notes);
        const after = snapshotOf(await store.read(ref));
        expect(after.value.deals).toEqual([{ ...open, nextStep: 'Call on Monday', updatedAt: NOW, updatedBy: 'Ruth' }, won]);
        expect(after.issues).toEqual([]);

        // A lead and an agreement set now go into the new column and the new tab.
        await apply(store, ref, { kind: 'update', id: open.id, patch: { lead: 'partner' } });
        const flow = await apply(store, ref, SET_FLOW({ registered: 'together' }, null));
        const now = snapshotOf(await store.read(ref));
        expect(now.value.deals[0]).toMatchObject({ lead: 'partner' });
        expect(now.value.dealFlows.map((f) => [f.id, f.registered])).toEqual([[flow.entityId, 'together']]);
        expect(now.issues).toEqual([]);
        expect(await raw.userNotes(ref.fileId, 'deal', 'My notes')).toEqual(notes);

        // Another version 2 file whose first save sets the agreement: the tab, its row and the column in one save.
        const other = await edited(ctx);
        await asVersion2(other);
        const first = await apply(other.store, other.ref, SET_FLOW({ demo: 'us' }, null));
        expect(await other.raw.rowIds(other.ref.fileId, 'dealFlow')).toEqual([first.entityId]);
        expect((await other.raw.tabRows(other.ref.fileId, DEALS_LAYOUT.tabs.deal))![0]!.slice(-3)).toEqual(['My notes', 'Who leads', 'CRM ID']);
        expect(await schemaVersionOf(other.raw, other.ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
        expect(snapshotOf(await other.store.read(other.ref)).issues).toEqual([]);
      });

      it('reads a version 1 file made before the stages with every deal at no stage, and its next save adds the three columns after the person’s own, the Deal flow tab, and version 3', async (ctx) => {
        const harness = await edited(ctx);
        const { store, ref, raw, open, won } = harness;
        const notes = await asVersion1(harness);
        const unread = await raw.dump(ref.fileId);
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals).toEqual([{ ...open, stage: null, stageSince: null }, { ...won, stage: null, stageSince: null }]);
        expect(read.value.dealFlows).toEqual([]);
        expect(read.issues).toEqual([]);
        // Reading writes nothing.
        expect(await raw.dump(ref.fileId)).toEqual(unread);

        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        const header = (await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.deal))![0]!;
        expect(header.slice(-5)).toEqual(['My notes', 'Stage', 'In this stage since', 'Who leads', 'CRM ID']);
        expect(await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.crmRow)).toEqual([CRM_HEADER]);
        expect(await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.dealFlow)).toEqual([FLOW_HEADER]);
        expect(await schemaVersionOf(raw, ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
        expect(await raw.userNotes(ref.fileId, 'deal', 'My notes')).toEqual(notes);
        const after = snapshotOf(await store.read(ref));
        expect(after.value.deals).toEqual([
          { ...open, stage: null, stageSince: null, nextStep: 'Call on Monday', updatedAt: NOW, updatedBy: 'Ruth' }, { ...won, stage: null, stageSince: null },
        ]);
        expect(after.issues).toEqual([]);

        // A stage picked now is written in the new column, since the stamp's day.
        await apply(store, ref, { kind: 'update', id: open.id, patch: { stage: 'demo' } });
        expect(snapshotOf(await store.read(ref)).value.deals[0]).toMatchObject({ stage: 'demo', stageSince: NOW.slice(0, 10) });
        expect(await raw.userNotes(ref.fileId, 'deal', 'My notes')).toEqual(notes);

        // Another old file whose first save is an add: the new deal goes under the new Stage header, at Registered.
        const other = await edited(ctx);
        const otherNotes = await asVersion1(other);
        const added = await apply(other.store, other.ref, { kind: 'add', values: { partnerId: PARTNER_ID, customer: 'Kappa SE' } });
        const head = (await other.raw.tabRows(other.ref.fileId, DEALS_LAYOUT.tabs.deal))![0]!;
        expect(head.slice(-5)).toEqual(['My notes', 'Stage', 'In this stage since', 'Who leads', 'CRM ID']);
        const row = (await other.raw.rowOf(other.ref.fileId, 'deal', added.entityId!)) as unknown[];
        expect([row[head.indexOf('Stage')], row[head.indexOf('In this stage since')], row[head.indexOf('Who leads')]]).toEqual(['Registered', NOW.slice(0, 10), '']);
        expect(row[head.indexOf('CRM ID')]).toBe('');
        expect(await schemaVersionOf(other.raw, other.ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
        const read2 = snapshotOf(await other.store.read(other.ref));
        expect(read2.value.deals).toEqual([
          { ...other.open, stage: null, stageSince: null }, { ...other.won, stage: null, stageSince: null },
          { partnerId: PARTNER_ID, customer: 'Kappa SE', customerWebsite: '', name: '', value: null, status: 'open', stage: 'registered',
            stageSince: NOW.slice(0, 10), closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null, crmId: null,
            id: added.entityId, updatedAt: NOW, updatedBy: 'Ruth' },
        ]);
        expect(read2.issues).toEqual([]);
        expect((await other.raw.userNotes(other.ref.fileId, 'deal', 'My notes')).filter((n) => n.id !== added.entityId)).toEqual(otherNotes);
      });

      /**
       * The seeded file as a version 3 build left it: no CRM ID column, no CRM tab, version 3, and a column of the person's
       * own on the Deals tab. Answers the person's notes.
       */
      async function asVersion3({ raw, ref, open, won }: Awaited<ReturnType<typeof edited>>) {
        await raw.removeColumn(ref.fileId, 'deal', 'CRM ID');
        await raw.removeTab(ref.fileId, 'crmRow');
        await raw.setSchemaVersion(ref.fileId, 3);
        await raw.addUserNotes(ref.fileId, 'deal', 'Notes', { [open.id]: 'keep me', [won.id]: 'and me' }, 'Call Omega back in May');
        return raw.userNotes(ref.fileId, 'deal', 'Notes');
      }

      it('upgrades a version 3 file: every row kept, an empty CRM ID column, then version 4 on the next save', async (ctx) => {
        const harness = await edited(ctx);
        const { store, ref, raw, open, won } = harness;
        const notes = await asVersion3(harness);
        const unread = await raw.dump(ref.fileId);
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals).toEqual([open, won]);
        expect(read.value.deals.map((d) => d.crmId)).toEqual([null, null]);
        expect(read.value.crm).toEqual([]);
        expect(read.issues).toEqual([]);
        // Reading writes nothing.
        expect(await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.crmRow)).toBeNull();
        expect(await raw.dump(ref.fileId)).toEqual(unread);

        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        const header = (await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.deal))![0]!;
        expect(header.slice(-2)).toEqual(['Notes', 'CRM ID']);
        expect(await raw.tabRows(ref.fileId, DEALS_LAYOUT.tabs.crmRow)).toEqual([CRM_HEADER]);
        expect(await schemaVersionOf(raw, ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
        expect(CURRENT_SCHEMA_VERSIONS.deals).toBe(4);
        expect(await raw.userNotes(ref.fileId, 'deal', 'Notes')).toEqual(notes);
        const after = snapshotOf(await store.read(ref));
        expect(after.value.deals).toEqual([{ ...open, nextStep: 'Call on Monday', updatedAt: NOW, updatedBy: 'Ruth' }, won]);
        expect(after.issues).toEqual([]);

        // A CRM deal and a CRM row set now go into the new column and the new tab.
        const set = await apply(store, ref, { kind: 'crmSet', values: CRM_DEAL });
        await apply(store, ref, { kind: 'crmPut', row: CRM_STAGE_ROW });
        const now = snapshotOf(await store.read(ref));
        expect(now.value.deals.find((d) => d.id === set.entityId)).toMatchObject({ crmId: 'crm-opp-1', customer: 'Contoso' });
        expect(now.value.crm.map((r) => r.id)).toEqual(['cr_stg001']);
        expect(now.issues).toEqual([]);
        expect((await raw.userNotes(ref.fileId, 'deal', 'Notes')).filter((n) => n.id !== set.entityId)).toEqual(notes);
      });

      it('reads a file without a CRM tab as no CRM rows, and its empty tab (no header) the same; the next save writes the header at the same version', async (ctx) => {
        const { store, ref, raw, book, open } = await edited(ctx);
        const { tab } = await raw.removeTab(ref.fileId, 'crmRow');
        expect(tab).toBe('CRM');
        expect(snapshotOf(await store.read(ref))).toEqual({ value: book, issues: [] });
        expect(book.crm).toEqual([]);
        // A save that made the tab and stopped before its header.
        await raw.addTab(ref.fileId, tab, []);
        expect(snapshotOf(await store.read(ref))).toEqual({ value: book, issues: [] });
        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        expect(await raw.tabRows(ref.fileId, tab)).toEqual([CRM_HEADER]);
        expect(await schemaVersionOf(raw, ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
        expect(snapshotOf(await store.read(ref)).issues).toEqual([]);
      });

      it('leaves out a CRM row of a kind it does not know, lists it, and keeps it through a save of another row', async (ctx) => {
        const { store, ref, raw } = await edited(ctx);
        await apply(store, ref, { kind: 'crmPut', row: CRM_STAGE_ROW });
        await apply(store, ref, { kind: 'crmPut', row: CRM_PARTNER_ROW });
        await raw.typeCell(ref.fileId, 'crmRow', CRM_STAGE_ROW.id, 'kind', 'colour');
        const kept = await raw.rowOf(ref.fileId, 'crmRow', CRM_STAGE_ROW.id);
        const read = snapshotOf(await store.read(ref));
        expect(read.value.crm.map((r) => r.id)).toEqual(['cr_prt001']);
        expect(read.issues).toHaveLength(1);
        expect(read.issues[0]).toMatchObject({ tab: 'CRM', row: 2 });

        await apply(store, ref, { kind: 'crmPut', row: { ...CRM_PARTNER_ROW, crmName: 'Contoso GmbH' } });
        expect(await raw.rowOf(ref.fileId, 'crmRow', CRM_STAGE_ROW.id)).toEqual(kept);
        const after = snapshotOf(await store.read(ref));
        expect(after.value.crm.map((r) => [r.id, r.crmName])).toEqual([['cr_prt001', 'Contoso GmbH']]);
        expect(after.issues).toEqual(read.issues);
      });

      it('an unreadable Who leads, or Deal flow lead, reads with an issue, survives other saves, and only setting it writes it', async (ctx) => {
        const { store, ref, raw, open } = await edited(ctx);
        const flow = await apply(store, ref, SET_FLOW({ registered: 'partner', demo: 'together' }, null));
        await raw.typeCell(ref.fileId, 'deal', open.id, 'lead', 'Ben');
        await raw.typeCell(ref.fileId, 'dealFlow', flow.entityId!, 'demo', 'Maybe');
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals[0]).toEqual({ ...open, lead: null });
        expect(read.value.dealFlows).toEqual([{
          id: flow.entityId, partnerId: PARTNER_ID, registered: 'partner', first_call: null, demo: null, negotiation: null, updatedAt: NOW, updatedBy: 'Ruth',
        }]);
        expect(read.issues).toHaveLength(2);
        expect(read.issues[0]).toMatchObject({ tab: 'Deals', row: expect.any(Number) });
        expect(read.issues[1]).toMatchObject({ tab: 'Deal flow', row: 2 });

        // Saves of other fields and other stages: the typed cells stay.
        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        await apply(store, ref, SET_FLOW({ registered: 'us' }, NOW));
        expect(await raw.fieldOf(ref.fileId, 'deal', open.id, 'lead')).toBe('Ben');
        expect(await raw.fieldOf(ref.fileId, 'dealFlow', flow.entityId!, 'demo')).toBe('Maybe');
        const kept = snapshotOf(await store.read(ref));
        expect(kept.value.deals[0]).toMatchObject({ lead: null, nextStep: 'Call on Monday' });
        expect(kept.value.dealFlows[0]).toMatchObject({ registered: 'us', demo: null });
        expect(kept.issues).toEqual(read.issues);

        // Setting them writes over the typed cells.
        await apply(store, ref, { kind: 'update', id: open.id, patch: { lead: 'partner' } });
        await apply(store, ref, SET_FLOW({ registered: 'us', demo: 'us' }, NOW));
        expect(await raw.fieldOf(ref.fileId, 'deal', open.id, 'lead')).toBe('Partner leads');
        expect(await raw.fieldOf(ref.fileId, 'dealFlow', flow.entityId!, 'demo')).toBe('We lead');
        const set = snapshotOf(await store.read(ref));
        expect(set.value.deals[0]).toMatchObject({ lead: 'partner' });
        expect(set.value.dealFlows[0]).toMatchObject({ registered: 'us', demo: 'us' });
        expect(set.issues).toEqual([]);
      });

      it('two Deal flow rows for a partner: the first read and set, the second never written', async (ctx) => {
        const { store, ref, raw } = await edited(ctx);
        const tab = DEALS_LAYOUT.tabs.dealFlow;
        const second = ['df_second', PARTNER_ID, 'We lead', '', 'We lead', '', '2026-10-02T09:00:00.000Z', 'Sam'];
        await raw.removeTab(ref.fileId, 'dealFlow');
        await raw.addTab(ref.fileId, tab, [
          FLOW_HEADER, ['df_first1', PARTNER_ID, 'Partner leads', '', 'Together', '', SEEDED_AT, 'Ruth'], second,
        ]);
        const read = snapshotOf(await store.read(ref));
        expect(read.value.dealFlows.map((f) => [f.id, f.registered, f.demo])).toEqual([['df_first1', 'partner', 'together'], ['df_second', 'us', 'us']]);
        expect(read.issues).toEqual([]);
        const typed = await raw.rowOf(ref.fileId, 'dealFlow', 'df_second');

        // The second row's time is not the agreement's: a conflict, and nothing is written.
        const dumpBefore = await raw.dump(ref.fileId);
        expect(await store.apply(ref, SET_FLOW({ demo: 'us' }, '2026-10-02T09:00:00.000Z'), stamp)).toMatchObject({ ok: false, error: 'conflict' });
        expect(await raw.dump(ref.fileId)).toEqual(dumpBefore);
        // The first row's time: the first row changes, the second stays as it was typed.
        const set = await apply(store, ref, SET_FLOW({ demo: 'us' }, SEEDED_AT));
        expect(set.entityId).toBe('df_first1');
        expect(await raw.rowOf(ref.fileId, 'dealFlow', 'df_second')).toEqual(typed);
        expect(snapshotOf(await store.read(ref)).value.dealFlows.map((f) => [f.id, f.registered, f.demo, f.updatedAt])).toEqual([
          ['df_first1', null, 'us', NOW], ['df_second', 'us', 'us', '2026-10-02T09:00:00.000Z'],
        ]);
      });

      it('a person’s own Deal flow tab without an ID column: the rename message, nothing written', async (ctx) => {
        const { store, ref, raw, open } = await edited(ctx);
        const { tab } = await raw.removeTab(ref.fileId, 'dealFlow');
        expect(tab).toBe('Deal flow');
        await raw.addTab(ref.fileId, tab, [['Idea', 'Who'], ['Ask Contoso who runs the demo', 'Ben Kim']]);
        const theirs = await raw.tabRows(ref.fileId, tab);
        const message = SHEET_COPY.ISSUES.TAB_NAME_TAKEN(tab, tab);
        expect(await store.read(ref)).toMatchObject({ ok: false, error: 'structure', tab, message });
        const before = await raw.dump(ref.fileId);
        expect(await store.apply(ref, { kind: 'update', id: open.id, patch: { nextStep: 'x' } }, stamp)).toMatchObject({ ok: false, error: 'structure', tab, message });
        expect(await store.apply(ref, SET_FLOW({ demo: 'us' }, null), stamp)).toMatchObject({ ok: false, error: 'structure', tab, message });
        expect(await raw.dump(ref.fileId)).toEqual(before);
        expect(await raw.tabRows(ref.fileId, tab)).toEqual(theirs);
      });

      it('an empty Deal flow tab reads as none; its next save writes the header', async (ctx) => {
        const { store, ref, raw, book, open } = await edited(ctx);
        // A save that made the tab and stopped before its header.
        const { tab } = await raw.removeTab(ref.fileId, 'dealFlow');
        await raw.addTab(ref.fileId, tab, []);
        expect(snapshotOf(await store.read(ref))).toEqual({ value: book, issues: [] });
        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        expect(await raw.tabRows(ref.fileId, tab)).toEqual([FLOW_HEADER]);
        expect(await schemaVersionOf(raw, ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
        expect(snapshotOf(await store.read(ref)).issues).toEqual([]);
      });

      it('keeps a deal whose Stage it can’t read, at the first stage with an issue, and a save of its next step leaves the typed cell; picking a stage writes over it', async (ctx) => {
        const { store, ref, raw, open } = await edited(ctx);
        await raw.typeCell(ref.fileId, 'deal', open.id, 'stage', 'Maybe later');
        const read = snapshotOf(await store.read(ref));
        expect(read.value.deals[0]).toEqual({ ...open, stage: null });
        expect(read.issues).toHaveLength(1);
        expect(read.issues[0]).toMatchObject({ tab: 'Deals', row: expect.any(Number) });

        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        expect((await raw.rowOf(ref.fileId, 'deal', open.id)) as unknown[]).toContain('Maybe later');
        const kept = snapshotOf(await store.read(ref));
        expect(kept.value.deals[0]).toMatchObject({ stage: null, stageSince: open.stageSince, nextStep: 'Call on Monday' });
        expect(kept.issues).toEqual(read.issues);

        await apply(store, ref, { kind: 'update', id: open.id, patch: { stage: 'demo' } });
        const row = (await raw.rowOf(ref.fileId, 'deal', open.id)) as unknown[];
        expect(row).toContain('Demo');
        expect(row).not.toContain('Maybe later');
        const picked = snapshotOf(await store.read(ref));
        expect(picked.value.deals[0]).toMatchObject({ stage: 'demo', stageSince: NOW.slice(0, 10) });
        expect(picked.issues).toEqual([]);
      });

      it('gives a row typed without an id a real id on the next apply', async (ctx) => {
        const { store, ref, raw, open } = await edited(ctx);
        await raw.typeRowWithoutId(ref.fileId, 'deal', { partnerId: PARTNER_ID, customer: 'Typed GmbH', status: 'open', broughtBy: 'us' });
        expect(snapshotOf(await store.read(ref)).value.deals.find((d) => d.customer === 'Typed GmbH')?.id).toEqual(expect.any(String));
        await apply(store, ref, { kind: 'update', id: open.id, patch: { nextStep: 'Call on Monday' } });
        const after = snapshotOf(await store.read(ref));
        expect(after.value.deals.find((d) => d.customer === 'Typed GmbH')?.id).toMatch(/^d_[0-9a-z]{6}$/);
        expect(after.issues).toEqual([]);
      });

      it('reports a missing tab as a structure error naming it, and an apply writes nothing', async (ctx) => {
        const { store, ref, raw, open } = await edited(ctx);
        const { tab } = await raw.removeTab(ref.fileId, 'deal');
        expect(await store.read(ref)).toMatchObject({ ok: false, error: 'structure', tab });
        const before = await raw.dump(ref.fileId);
        expect(await store.apply(ref, { kind: 'update', id: open.id, patch: { nextStep: 'x' } }, stamp)).toMatchObject({ ok: false, error: 'structure', tab });
        expect(await raw.dump(ref.fileId)).toEqual(before);
      });
    });

    describe('registrations', () => {
      /** The answers come a day later than the registrations. */
      const LATER = '2026-10-29T08:00:00.000Z';
      const later: ChangeStamp = { now: LATER, actor: 'Lena Ortiz' };

      /** A new file with one waiting registration, as the person at the partner sent it. */
      async function registered() {
        const harness = make();
        const file = await harness.store.create(harness.owner, COMPANY_ID);
        const ref: FileRef = { fileId: file.fileId };
        const result = await apply(harness.store, ref, REGISTER(REGISTERED));
        const waiting = result.snapshot.value.registrations[0]!;
        return { ...harness, ref, result, waiting };
      }

      const accept = (r: Registration): DealBookChange => ({
        kind: 'accept', id: r.id, expectedUpdatedAt: r.updatedAt, today: '2026-10-29', protectDays: 90, partnerOwnerId: PERSON_ID,
      });

      it('registers a deal and reads every field back as it was given', async () => {
        const { store, ref, result } = await registered();
        expect(result.entityId).toMatch(/^dr_[0-9a-z]{6}$/);
        const read = snapshotOf(await store.read(ref));
        expect(result.snapshot).toEqual(read);
        expect(read.value).toEqual({
          companyId: COMPANY_ID, deals: [], dealFlows: [], crm: [],
          registrations: [{
            ...REGISTERED, id: result.entityId, registeredAt: NOW, registeredOn: REGISTERED_ON, answerBy: '2026-10-30T10:00:00.000Z',
            state: 'waiting', answeredOn: null, reason: null, note: '', protectedUntil: null, extendedOn: null, dealId: null,
            updatedAt: NOW, updatedBy: 'Ruth',
          }],
        });
        expect(read.issues).toEqual([]);
      });

      it('accepts in one save: the deal row, and the registration’s State, Answered on, Protected until and Deal ID', async () => {
        const { store, ref, waiting } = await registered();
        const accepted = await apply(store, ref, accept(waiting), later);
        expect(accepted.entityId).toMatch(/^d_[0-9a-z]{6}$/);
        const read = snapshotOf(await store.read(ref));
        expect(accepted.snapshot).toEqual(read);
        expect(read.value.registrations).toEqual([{
          ...waiting, state: 'accepted', answeredOn: '2026-10-29', protectedUntil: '2027-01-26', dealId: accepted.entityId,
          updatedAt: LATER, updatedBy: 'Lena Ortiz',
        }]);
        expect(read.value.deals).toEqual([{
          id: accepted.entityId, partnerId: PARTNER_ID, customer: 'Northwind GmbH', customerWebsite: 'https://northwind.example',
          name: 'Warehouse rollout', value: 18000.5, status: 'open', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: PERSON_ID,
          nextStep: '', stage: 'registered', stageSince: '2026-10-29', lead: null, crmId: null, updatedAt: LATER, updatedBy: 'Lena Ortiz',
        }]);
        expect(read.issues).toEqual([]);

        // The one extension, and a decline with its reason and line: every field of a registration reads back.
        const extended = read.value.registrations[0]!;
        await apply(store, ref, { kind: 'extend', id: extended.id, expectedUpdatedAt: extended.updatedAt, today: '2026-11-02', extendDays: 30 });
        const other = await apply(store, ref, REGISTER(OTHER_REGISTERED));
        await apply(store, ref, {
          kind: 'decline', id: other.entityId!, expectedUpdatedAt: NOW, today: '2026-11-02', reason: 'further', note: 'Fabrikam is further along.',
        });
        const after = snapshotOf(await store.read(ref));
        expect(after.value.registrations).toEqual([
          { ...extended, protectedUntil: '2027-02-25', extendedOn: '2026-11-02', updatedAt: NOW, updatedBy: 'Ruth' },
          {
            ...OTHER_REGISTERED, id: other.entityId, registeredAt: NOW, registeredOn: REGISTERED_ON, answerBy: '2026-10-30T10:00:00.000Z',
            state: 'declined', answeredOn: '2026-11-02', reason: 'further', note: 'Fabrikam is further along.', protectedUntil: null,
            extendedOn: null, dealId: null, updatedAt: NOW, updatedBy: 'Ruth',
          },
        ]);
        expect(after.value.deals).toEqual(read.value.deals);
        expect(after.issues).toEqual([]);
      });

      it('takes the second of two accepts sent from the same read as a conflict, and the file holds one deal', async () => {
        const { store, ref, raw, waiting } = await registered();
        const first = await apply(store, ref, accept(waiting), later);
        const dumpBefore = raw && (await raw.dump(ref.fileId));
        const before = snapshotOf(await store.read(ref));
        expect(await store.apply(ref, accept(waiting), stamp)).toMatchObject({ ok: false, error: 'conflict' });
        // Nor does a decline sent from that read go through.
        expect(await store.apply(ref, {
          kind: 'decline', id: waiting.id, expectedUpdatedAt: waiting.updatedAt, today: '2026-10-29', reason: 'known', note: '',
        }, stamp)).toMatchObject({ ok: false, error: 'conflict' });
        const after = snapshotOf(await store.read(ref));
        expect(after).toEqual(before);
        expect(after.value.deals.map((d) => d.id)).toEqual([first.entityId]);
        expect(after.value.registrations.map((r) => [r.id, r.dealId])).toEqual([[waiting.id, first.entityId]]);
        if (raw) expect(await raw.dump(ref.fileId)).toEqual(dumpBefore);
      });

      describe('hand edits', () => {
        /** A file with one deal, and its raw access; the case is skipped when the adapter gives none. */
        async function withDeal(ctx: TestContext) {
          const harness = make();
          if (!harness.raw) ctx.skip();
          const file = await harness.store.create(harness.owner, COMPANY_ID);
          const ref: FileRef = { fileId: file.fileId };
          const added = await apply(harness.store, ref, { kind: 'add', values: OPEN_DEAL }, { ...stamp, now: SEEDED_AT });
          return { ...harness, raw: harness.raw!, ref, deal: added.snapshot.value.deals[0]! };
        }
        /** The tab's header row, as a new file has it. */
        const header = () => DEALS_LAYOUT.columns.registration.map((col) => col.header);
        const schemaVersionOf = async (raw: NonNullable<ContractHarness<DealBookStore>['raw']>, ref: FileRef) =>
          (await raw.tabRows(ref.fileId, '_meta'))?.find((row) => row[0] === 'schemaVersion');

        it('reads a file made before the Registrations tab with its deals and none, and its next save adds the tab at the same version', async (ctx) => {
          const { store, ref, raw, deal } = await withDeal(ctx);
          // The file without its Registrations tab, and with a tab of the person's own: the tab comes without a new version.
          const { tab } = await raw.removeTab(ref.fileId, 'registration');
          expect(tab).toBe('Registrations');
          await raw.addTab(ref.fileId, 'My notes', [['Note', 'When'], ['Ask Northwind about the second site', '2026-11-10']]);
          const notes = await raw.tabRows(ref.fileId, 'My notes');
          const unread = await raw.dump(ref.fileId);
          expect(snapshotOf(await store.read(ref))).toEqual({ value: { companyId: COMPANY_ID, deals: [deal], registrations: [], dealFlows: [], crm: [] }, issues: [] });
          // Reading writes nothing.
          expect(await raw.tabRows(ref.fileId, tab)).toBeNull();
          expect(await raw.dump(ref.fileId)).toEqual(unread);

          await apply(store, ref, { kind: 'update', id: deal.id, patch: { nextStep: 'Call on Monday' }, expectedUpdatedAt: deal.updatedAt });
          expect(await raw.tabRows(ref.fileId, tab)).toEqual([header()]);
          expect(await schemaVersionOf(raw, ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
          expect(await raw.tabRows(ref.fileId, 'My notes')).toEqual(notes);
          const after = snapshotOf(await store.read(ref));
          expect(after.value).toEqual({
            companyId: COMPANY_ID, deals: [{ ...deal, nextStep: 'Call on Monday', updatedAt: NOW, updatedBy: 'Ruth' }], registrations: [], dealFlows: [], crm: [],
          });
          expect(after.issues).toEqual([]);

          // The first registration goes into the new tab.
          const added = await apply(store, ref, REGISTER(REGISTERED));
          expect(await raw.rowIds(ref.fileId, 'registration')).toEqual([added.entityId]);
          expect(await raw.tabRows(ref.fileId, 'My notes')).toEqual(notes);
        });

        it('reads an empty Registrations tab (no header) as none, and its next save writes the header at the same version', async (ctx) => {
          const { store, ref, raw, deal } = await withDeal(ctx);
          // A save that made the tab and stopped before its header.
          const { tab } = await raw.removeTab(ref.fileId, 'registration');
          await raw.addTab(ref.fileId, tab, []);
          expect(snapshotOf(await store.read(ref))).toEqual({ value: { companyId: COMPANY_ID, deals: [deal], registrations: [], dealFlows: [], crm: [] }, issues: [] });
          await apply(store, ref, { kind: 'update', id: deal.id, patch: { nextStep: 'Call on Monday' } });
          expect(await raw.tabRows(ref.fileId, tab)).toEqual([header()]);
          expect(await schemaVersionOf(raw, ref)).toEqual(['schemaVersion', CURRENT_SCHEMA_VERSIONS.deals]);
          expect(snapshotOf(await store.read(ref)).issues).toEqual([]);
        });

        it('leaves out a registration whose State or Value it cannot read, lists it, and keeps it through a save of another row', async (ctx) => {
          const { store, ref, raw } = await withDeal(ctx);
          const maybe = await apply(store, ref, REGISTER(REGISTERED));
          const abc = await apply(store, ref, REGISTER(OTHER_REGISTERED));
          await raw.typeCell(ref.fileId, 'registration', maybe.entityId!, 'state', 'Maybe');
          await raw.typeCell(ref.fileId, 'registration', abc.entityId!, 'value', 'abc');
          const maybeRow = await raw.rowOf(ref.fileId, 'registration', maybe.entityId!);
          const abcRow = await raw.rowOf(ref.fileId, 'registration', abc.entityId!);
          const read = snapshotOf(await store.read(ref));
          expect(read.value.registrations).toEqual([]);
          expect(read.issues).toHaveLength(2);
          expect(read.issues.every((i) => i.tab === 'Registrations' && i.row > 0)).toBe(true);

          // A save of another row: a new registration, accepted, which also adds a deal.
          const third = await apply(store, ref, REGISTER({ ...REGISTERED, customer: 'Fabrikam', customerWebsite: 'fabrikam.example' }));
          await apply(store, ref, accept(third.snapshot.value.registrations[0]!), later);

          expect(await raw.rowIds(ref.fileId, 'registration')).toEqual([maybe.entityId, abc.entityId, third.entityId]);
          expect(await raw.rowOf(ref.fileId, 'registration', maybe.entityId!)).toEqual(maybeRow);
          expect(await raw.rowOf(ref.fileId, 'registration', abc.entityId!)).toEqual(abcRow);
          const after = snapshotOf(await store.read(ref));
          expect(after.value.registrations.map((r) => [r.id, r.state])).toEqual([[third.entityId, 'accepted']]);
          expect(after.issues).toEqual(read.issues);
        });

        it('reports a Customer website header renamed by hand as a structure error naming the column, and an apply writes nothing', async (ctx) => {
          const { store, ref, raw, deal } = await withDeal(ctx);
          const { tab } = await raw.removeTab(ref.fileId, 'registration');
          await raw.addTab(ref.fileId, tab, [header().map((header) => (header === 'Customer website' ? 'Website' : header))]);
          const message = SHEET_COPY.ISSUES.MISSING_COLUMN(tab, 'Customer website');
          expect(await store.read(ref)).toMatchObject({ ok: false, error: 'structure', tab, message });
          const before = await raw.dump(ref.fileId);
          expect(await store.apply(ref, { kind: 'update', id: deal.id, patch: { nextStep: 'x' } }, stamp))
            .toMatchObject({ ok: false, error: 'structure', tab, message });
          expect(await store.apply(ref, REGISTER(REGISTERED), stamp)).toMatchObject({ ok: false, error: 'structure', tab });
          expect(await raw.dump(ref.fileId)).toEqual(before);
        });

        it('a tab of the person’s own named Registrations, with no ID column: asks them to rename it; an apply writes nothing', async (ctx) => {
          const { store, ref, raw, deal } = await withDeal(ctx);
          const { tab } = await raw.removeTab(ref.fileId, 'registration');
          await raw.addTab(ref.fileId, tab, [['Idea', 'Who'], ['Ask Contoso about training', 'Ben Kim']]);
          const theirs = await raw.tabRows(ref.fileId, tab);
          const message = SHEET_COPY.ISSUES.TAB_NAME_TAKEN(tab, tab);
          expect(await store.read(ref)).toMatchObject({ ok: false, error: 'structure', tab, message });
          const before = await raw.dump(ref.fileId);
          expect(await store.apply(ref, { kind: 'update', id: deal.id, patch: { nextStep: 'x' } }, stamp))
            .toMatchObject({ ok: false, error: 'structure', tab, message });
          expect(await raw.dump(ref.fileId)).toEqual(before);
          expect(await raw.tabRows(ref.fileId, tab)).toEqual(theirs);
        });
      });
    });

    it('discards a file without throwing, even one already discarded or one that never existed', async () => {
      const { store, ref } = await seeded();
      await expect(store.discard(ref)).resolves.toBeUndefined();
      await expect(store.discard(ref)).resolves.toBeUndefined();
      await expect(store.discard({ fileId: 'does-not-exist' })).resolves.toBeUndefined();
      expect(await store.read(ref)).toMatchObject({ ok: false, error: 'file_not_found' });
    });

    it('reports unknown files', async () => {
      const { store } = make();
      expect(await store.read({ fileId: 'does-not-exist' })).toMatchObject({ ok: false, error: 'file_not_found' });
      expect(await store.apply({ fileId: 'does-not-exist' }, { kind: 'delete', id: 'd_missing' }, stamp)).toMatchObject({ ok: false, error: 'file_not_found' });
    });
  });
}
