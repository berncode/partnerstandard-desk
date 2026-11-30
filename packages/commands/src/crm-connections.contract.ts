// For a company's CRM connection (Connect a CRM, part 1): ids, the address, the encrypted key and its last four
// characters, a status, the read cursor and times. Never a deal, a stage or a company name.
import { describe, expect, it } from 'vitest';
import type { CrmConnectionStore } from './crm-connections';

const T0 = '2026-11-29T09:00:00.000Z';
const MINUTE = 60_000;
const KEY = 'eyJhbGciOiJIUzI1NiJ9.twenty-key-for-tests.Zr9q';
const input = (over: Partial<Parameters<CrmConnectionStore['save']>[0]> = {}) => ({
  userId: 'u_anna', companyId: 'co_anna', kind: 'twenty' as const, baseUrl: 'https://crm.example.com', key: KEY, ...over,
});
const at = (minutes: number) => new Date(Date.parse(T0) + minutes * MINUTE).toISOString();

/** Every CrmConnectionStore (one database) must pass this suite. `now` is the store's clock. */
export function describeCrmConnectionsContract(name: string, make: (now: () => Date) => Promise<CrmConnectionStore>) {
  describe(`CrmConnectionStore contract: ${name}`, () => {
    it('saves a connection, finds it by company, and gives the key back only through key()', async () => {
      const store = await make(() => new Date(T0));
      const saved = await store.save(input());
      expect(saved).toEqual({
        id: expect.stringMatching(/^crm_[0-9a-z]{16}$/), userId: 'u_anna', companyId: 'co_anna', kind: 'twenty', baseUrl: 'https://crm.example.com',
        keyLast4: 'Zr9q', status: 'active', createdAt: T0, matchedAt: null, cursor: null, lastReadAt: null, lastFullAt: null, lastTriedAt: null,
        walkedAt: null, partnerField: null,
      });
      expect(JSON.stringify(saved)).not.toContain(KEY);
      expect(await store.forCompany('co_anna')).toEqual(saved);
      expect(await store.forCompany('co_ben')).toBeNull();
      expect(await store.key(saved.id)).toBe(KEY);
      expect(await store.key('crm_missing0000000')).toBeNull();
    });

    it('keeps the deal field through a new key, a disconnect and a match, and forgets it on a new connection', async () => {
      const store = await make(() => new Date(T0));
      const first = await store.save(input({ kind: 'hubspot', baseUrl: 'https://app.hubspot.com/contacts/123' }));
      expect(first).toMatchObject({ kind: 'hubspot', partnerField: null });
      await store.setPartnerField(first.id, 'partnerstandard_desk_partner');
      expect(await store.forCompany('co_anna')).toMatchObject({ partnerField: 'partnerstandard_desk_partner' });
      await store.markMatched(first.id, at(1));
      expect(await store.forCompany('co_anna')).toMatchObject({ partnerField: 'partnerstandard_desk_partner', matchedAt: at(1) });
      expect(await store.replaceKey(first.id, 'renewed-key-wxyz')).toMatchObject({ partnerField: 'partnerstandard_desk_partner', status: 'active' });
      await store.markNeedsKey(first.id);
      await store.markRead(first.id, { cursor: null, at: at(2), full: false });
      expect(await store.forCompany('co_anna')).toMatchObject({ partnerField: 'partnerstandard_desk_partner' });
      await store.disconnect(first.id);
      expect(await store.forCompany('co_anna')).toMatchObject({ status: 'off', partnerField: 'partnerstandard_desk_partner' });
      expect(await store.replaceKey(first.id, 'again-key-abcd')).toMatchObject({ partnerField: 'partnerstandard_desk_partner' });
      // A new connection forgets it; a connection that is gone changes nothing.
      const second = await store.save(input({ kind: 'hubspot' }));
      expect(second.partnerField).toBeNull();
      expect(await store.forCompany('co_anna')).toMatchObject({ partnerField: null });
      await store.setPartnerField('crm_missing0000000', 'x');
      expect(await store.forCompany('co_anna')).toMatchObject({ partnerField: null });
    });

    it('a second save replaces the company’s connection: a new one, not matched and never read', async () => {
      const store = await make(() => new Date(T0));
      const first = await store.save(input());
      await store.markMatched(first.id, at(1));
      await store.markRead(first.id, { cursor: { updatedAt: at(2), id: 'deal-a' }, at: at(3), full: true });
      const second = await store.save(input({ key: 'another-key-1234', baseUrl: 'https://twenty.example.org' }));
      expect(second.id).not.toBe(first.id);
      expect(second).toMatchObject({
        baseUrl: 'https://twenty.example.org', keyLast4: '1234', status: 'active', matchedAt: null, cursor: null, lastReadAt: null, lastFullAt: null,
        lastTriedAt: null, walkedAt: null,
      });
      expect(await store.forCompany('co_anna')).toEqual(second);
      expect(await store.key(first.id)).toBeNull();
      expect(await store.key(second.id)).toBe('another-key-1234');
      // Another company's connection stays.
      const ben = await store.save(input({ userId: 'u_ben', companyId: 'co_ben' }));
      await store.save(input({ key: 'third-key-abcd' }));
      expect(await store.forCompany('co_ben')).toEqual(ben);
    });

    it('marks the match, each read with its cursor (a full one too), and a refused key', async () => {
      const store = await make(() => new Date(T0));
      const { id } = await store.save(input());
      await store.markMatched(id, at(1));
      expect(await store.forCompany('co_anna')).toMatchObject({ matchedAt: at(1), lastReadAt: null, lastFullAt: null });

      await store.markRead(id, { cursor: { updatedAt: '2026-11-28T10:00:00.000Z', id: 'deal-b' }, at: at(2), full: true });
      expect(await store.forCompany('co_anna')).toMatchObject({
        cursor: { updatedAt: '2026-11-28T10:00:00.000Z', id: 'deal-b' }, lastReadAt: at(2), lastFullAt: at(2),
      });
      await store.markRead(id, { cursor: { updatedAt: '2026-11-28T11:00:00.000Z', id: 'deal-c' }, at: at(17), full: false });
      expect(await store.forCompany('co_anna')).toMatchObject({
        cursor: { updatedAt: '2026-11-28T11:00:00.000Z', id: 'deal-c' }, lastReadAt: at(17), lastFullAt: at(2),
      });
      await store.markRead(id, { cursor: null, at: at(32), full: false });
      expect(await store.forCompany('co_anna')).toMatchObject({ cursor: null, lastReadAt: at(32) });

      await store.markNeedsKey(id);
      expect(await store.forCompany('co_anna')).toMatchObject({ status: 'needs_key', matchedAt: at(1), lastReadAt: at(32) });
      // A connection that is gone changes nothing and fails nothing.
      await store.markMatched('crm_missing0000000', at(40));
      await store.markRead('crm_missing0000000', { cursor: null, at: at(40), full: true });
      await store.markNeedsKey('crm_missing0000000');
    });

    it('replaceKey: a new key for the same connection keeps its id, match, cursor and times; only the key, its last four and the status change', async () => {
      const store = await make(() => new Date(T0));
      const first = await store.save(input());
      await store.markMatched(first.id, at(1));
      await store.markRead(first.id, { cursor: { updatedAt: at(2), id: 'deal-a' }, at: at(3), full: true, walked: true });
      await store.markTried(first.id, at(4));
      await store.markNeedsKey(first.id);
      const before = (await store.forCompany('co_anna'))!;
      const after = await store.replaceKey(first.id, 'renewed-key-wxyz');
      expect(after).toEqual({ ...before, keyLast4: 'wxyz', status: 'active' });
      expect(await store.forCompany('co_anna')).toEqual(after);
      expect(await store.key(first.id)).toBe('renewed-key-wxyz');
      expect(JSON.stringify(after)).not.toContain('renewed-key');
      // A connection that is gone: null, and nothing made.
      expect(await store.replaceKey('crm_missing0000000', 'x-key-0000')).toBeNull();
      expect(await store.forCompany('co_missing')).toBeNull();
    });

    it('marks each try, a walk done and a match: a match starts the walk again from the start', async () => {
      const store = await make(() => new Date(T0));
      const { id } = await store.save(input());
      await store.markTried(id, at(1));
      expect(await store.forCompany('co_anna')).toMatchObject({ lastTriedAt: at(1), lastReadAt: null });
      await store.markMatched(id, at(2));
      await store.markRead(id, { cursor: { updatedAt: at(2), id: 'deal-a' }, at: at(3), full: false });
      expect(await store.forCompany('co_anna')).toMatchObject({ walkedAt: null, cursor: { updatedAt: at(2), id: 'deal-a' } });
      await store.markRead(id, { cursor: { updatedAt: at(4), id: 'deal-b' }, at: at(5), full: false, walked: true });
      expect(await store.forCompany('co_anna')).toMatchObject({ walkedAt: at(5), lastReadAt: at(5) });
      // A later read keeps the walk done.
      await store.markRead(id, { cursor: { updatedAt: at(6), id: 'deal-c' }, at: at(7), full: false });
      expect(await store.forCompany('co_anna')).toMatchObject({ walkedAt: at(5), cursor: { updatedAt: at(6), id: 'deal-c' } });
      // A match again: the cursor and the walk start over; the times read stay.
      await store.markMatched(id, at(8));
      expect(await store.forCompany('co_anna')).toMatchObject({ matchedAt: at(8), cursor: null, walkedAt: null, lastReadAt: at(7), lastTriedAt: at(1) });
      await store.markTried('crm_missing0000000', at(9));
    });

    it('due: the one tried longest ago first, never tried before them, so a connection that keeps failing never stays first', async () => {
      const store = await make(() => new Date(T0));
      const failing = await store.save(input({ companyId: 'co_failing' }));
      const healthy = await store.save(input({ companyId: 'co_healthy' }));
      const fresh = await store.save(input({ companyId: 'co_fresh' }));
      for (const c of [failing, healthy, fresh]) await store.markMatched(c.id, at(0));
      // The failing one was tried at the last run and never read; the healthy one read and tried a run before.
      await store.markRead(healthy.id, { cursor: null, at: at(0), full: false });
      await store.markTried(healthy.id, at(0));
      await store.markTried(failing.id, at(15));
      expect((await store.due(at(30), 15 * MINUTE)).map((c) => c.companyId)).toEqual(['co_fresh', 'co_healthy', 'co_failing']);
    });

    it('due: active and matched connections read at least `everyMs` ago or never, the longest waiting first', async () => {
      const store = await make(() => new Date(T0));
      const fresh = await store.save(input({ companyId: 'co_fresh' }));
      const stale = await store.save(input({ companyId: 'co_stale' }));
      const never = await store.save(input({ companyId: 'co_never' }));
      const edge = await store.save(input({ companyId: 'co_edge' }));
      await store.save(input({ companyId: 'co_unmatched' }));
      const refused = await store.save(input({ companyId: 'co_refused' }));
      for (const c of [fresh, stale, never, edge, refused]) await store.markMatched(c.id, at(0));
      await store.markRead(fresh.id, { cursor: null, at: at(50), full: false });
      await store.markRead(stale.id, { cursor: null, at: at(10), full: false });
      await store.markRead(edge.id, { cursor: null, at: at(45), full: false });
      await store.markRead(refused.id, { cursor: null, at: at(0), full: false });
      await store.markNeedsKey(refused.id);

      const due = await store.due(at(60), 15 * MINUTE);
      expect(due.map((c) => c.companyId)).toEqual(['co_never', 'co_stale', 'co_edge']);
      expect(due[0]).toEqual(await store.forCompany('co_never'));
      // Read exactly `everyMs` ago is due; a millisecond later is not.
      expect(await store.due(at(60), 50 * MINUTE)).toEqual([expect.objectContaining({ companyId: 'co_never' }), expect.objectContaining({ companyId: 'co_stale' })]);
      expect(await store.due(new Date(Date.parse(at(60)) - 1).toISOString(), 50 * MINUTE)).toEqual([expect.objectContaining({ companyId: 'co_never' })]);
    });

    it('disconnect: off, the key and its last four emptied; the id, match, cursor and times stay; `due` leaves it out', async () => {
      const store = await make(() => new Date(T0));
      const { id } = await store.save(input());
      await store.markMatched(id, at(1));
      await store.markRead(id, { cursor: { updatedAt: at(2), id: 'deal-a' }, at: at(3), full: true, walked: true });
      const before = (await store.forCompany('co_anna'))!;
      await store.disconnect(id);
      expect(await store.forCompany('co_anna')).toEqual({ ...before, status: 'off', keyLast4: '' });
      expect(await store.key(id)).toBeNull();
      expect(await store.due(at(120), 15 * MINUTE)).toEqual([]);
      await store.disconnect('crm_missing0000000');
    });

    it('markNeedsKey never changes an off connection: a read that began before the disconnect leaves it off (ruling F5)', async () => {
      const store = await make(() => new Date(T0));
      const { id } = await store.save(input());
      await store.markMatched(id, at(1));
      await store.disconnect(id);
      const off = (await store.forCompany('co_anna'))!;
      await store.markNeedsKey(id);
      expect(await store.forCompany('co_anna')).toEqual(off);
      expect(off.status).toBe('off');
      // Connected again, a refused key marks it as before.
      await store.replaceKey(id, 'again-key-abcd');
      await store.markNeedsKey(id);
      expect(await store.forCompany('co_anna')).toMatchObject({ status: 'needs_key', keyLast4: 'abcd' });
    });

    it('replaceKey on an off connection: active again, the match kept, the cursor, the first walk and the last full pass cleared', async () => {
      const store = await make(() => new Date(T0));
      const { id } = await store.save(input());
      await store.markMatched(id, at(1));
      await store.markRead(id, { cursor: { updatedAt: at(2), id: 'deal-a' }, at: at(3), full: true, walked: true });
      await store.disconnect(id);
      const after = await store.replaceKey(id, 'again-key-abcd');
      expect(after).toMatchObject({
        id, status: 'active', keyLast4: 'abcd', matchedAt: at(1), cursor: null, walkedAt: null, lastFullAt: null, lastReadAt: at(3),
      });
      expect(await store.key(id)).toBe('again-key-abcd');
      expect((await store.due(at(120), 15 * MINUTE)).map((c) => c.id)).toEqual([id]);
    });

    it('deleteForUser removes only that person’s connection, its key with it', async () => {
      const store = await make(() => new Date(T0));
      const anna = await store.save(input());
      const ben = await store.save(input({ userId: 'u_ben', companyId: 'co_ben' }));
      await store.deleteForUser('u_anna');
      await store.deleteForUser('u_anna');
      expect(await store.forCompany('co_anna')).toBeNull();
      expect(await store.key(anna.id)).toBeNull();
      expect(await store.forCompany('co_ben')).toEqual(ben);
      expect(await store.key(ben.id)).toBe(KEY);
    });
  });
}
