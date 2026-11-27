// The Deals file cases, hand edits behind `raw`.
import { describe, expect, it, type TestContext } from 'vitest';
import type { ChangeStamp, Deal, DealChange } from '@partner-desk/core';
import { expectOk, NOW, snapshotOf, STALE } from './contract-helpers';
import type { ContractHarness, DealBookStore, FileRef } from './types';

const COMPANY_ID = 'co_contract01';
/** Rows of the Partners file: a deal names them by id, and this file never holds them. */
const PARTNER_ID = 'p_contract1';
const PERSON_ID = 'e_contract1';
const SEEDED_AT = '2026-10-01T09:00:00.000Z';

/** Every field a deal has, as an add gives it. */
const OPEN_DEAL: Record<string, unknown> = {
  partnerId: PARTNER_ID, customer: 'Omega GmbH', customerWebsite: 'https://omega.example', name: 'Invoice suite', value: 24000,
  status: 'open', closedOn: null, broughtBy: 'partner', ourOwner: 'Ruth', partnerOwnerId: PERSON_ID, nextStep: 'Send the offer',
};
const WON_DEAL: Record<string, unknown> = {
  partnerId: PARTNER_ID, customer: 'Sigma AG', customerWebsite: '', name: '', value: null, status: 'won', closedOn: '2026-09-30',
  broughtBy: 'us', ourOwner: '', partnerOwnerId: null, nextStep: '',
};
/** Every field but the partner, which stays with the deal. */
const EVERY_FIELD: Record<string, unknown> = {
  customer: 'Omega Holding', customerWebsite: 'omega-holding.example', name: 'Invoice suite, phase 2', value: 12500.5, status: 'lost',
  closedOn: '2026-10-15', broughtBy: 'us', ourOwner: 'Sam', partnerOwnerId: 'e_contract2', nextStep: 'Ask again in spring',
};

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

    async function apply(store: DealBookStore, ref: FileRef, change: DealChange) {
      return expectOk(await store.apply(ref, change, stamp));
    }

    it('links to the file it created', async () => {
      const { store, ref, file } = await seeded();
      expect(store.urlFor(ref)).toBe(file.fileUrl);
    });

    it('reads a new file as an empty book of its company', async () => {
      const { store, owner } = make();
      const file = await store.create(owner, COMPANY_ID);
      expect(snapshotOf(await store.read({ fileId: file.fileId }))).toEqual({ value: { companyId: COMPANY_ID, deals: [], registrations: [] }, issues: [] });
    });

    it('adds a deal with every field and reads it back as it was given', async () => {
      const { store, ref, book } = await seeded();
      const result = await apply(store, ref, { kind: 'add', values: OPEN_DEAL });
      expect(result.entityId).toMatch(/^d_[0-9a-z]{6}$/);
      const after = snapshotOf(await store.read(ref));
      expect(result.snapshot).toEqual(after);
      expect(after.value).toEqual({
        companyId: COMPANY_ID, deals: [...book.deals, { ...OPEN_DEAL, id: result.entityId, updatedAt: NOW, updatedBy: 'Ruth' }], registrations: [],
      });
      expect(after.issues).toEqual([]);
    });

    it('reads the seeded deals back with every field, the other file’s ids included', async () => {
      const { store, ref, open, won } = await seeded();
      const after = snapshotOf(await store.read(ref));
      expect(after.value.deals).toEqual([
        { ...OPEN_DEAL, id: open.id, updatedAt: SEEDED_AT, updatedBy: 'Ruth' },
        { ...WON_DEAL, id: won.id, updatedAt: SEEDED_AT, updatedBy: 'Ruth' },
      ]);
      // A Partners id and a People id are not rows of this file: nothing to report.
      expect(after.issues).toEqual([]);
    });

    it('updates every field with the current Updated value and leaves the other deal alone', async () => {
      const { store, ref, open, won } = await seeded();
      await apply(store, ref, { kind: 'update', id: open.id, patch: EVERY_FIELD, expectedUpdatedAt: open.updatedAt });
      const after = snapshotOf(await store.read(ref));
      expect(after.value.deals).toEqual([{ ...open, ...EVERY_FIELD, updatedAt: NOW, updatedBy: 'Ruth' }, won]);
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
        await raw.setSchemaVersion(ref.fileId, 2);
        expect(await store.read(ref)).toMatchObject({ ok: false, error: 'structure' });
        const before = await raw.dump(ref.fileId);
        expect(await store.apply(ref, { kind: 'update', id: open.id, patch: { nextStep: 'x' } }, stamp)).toMatchObject({ ok: false, error: 'structure' });
        expect(await raw.dump(ref.fileId)).toEqual(before);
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
