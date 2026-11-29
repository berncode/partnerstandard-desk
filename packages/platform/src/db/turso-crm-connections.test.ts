// The shared contract on the crm_connections table, and what only the table shows: the key is encrypted at rest, and
// errors name the operation only.
import { describeCrmConnectionsContract } from '@partner-desk/commands/crm-connections-contract';
import { symmetricDecrypt } from 'better-auth/crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { crmConnections } from './schema';
import { createTestDb } from './test-db';
import { TursoCrmConnections } from './turso-crm-connections';

const KEY = 'test-secret-at-least-32-characters-long';
const TWENTY_KEY = 'eyJhbGciOiJIUzI1NiJ9.secret-twenty-key.Q7xz';
const input = { userId: 'u_anna', companyId: 'co_anna', kind: 'twenty' as const, baseUrl: 'https://crm.example.com', key: TWENTY_KEY };

describeCrmConnectionsContract('turso', async (now) => new TursoCrmConnections(await createTestDb(), { key: KEY, now }));

describe('TursoCrmConnections', () => {
  it('keeps the key encrypted: the row holds neither the key nor anything of it beyond its last four characters', async () => {
    const db = await createTestDb();
    const store = new TursoCrmConnections(db, { key: KEY });
    const saved = await store.save(input);
    const [row] = await db.select().from(crmConnections);
    expect(row).toMatchObject({ id: saved.id, keyLast4: 'Q7xz', status: 'active' });
    expect(row!.keyEnc).not.toBe(TWENTY_KEY);
    expect(JSON.stringify(row)).not.toContain('secret-twenty-key');
    expect(await symmetricDecrypt({ key: KEY, data: row!.keyEnc })).toBe(TWENTY_KEY);
    expect(await store.key(saved.id)).toBe(TWENTY_KEY);
  });

  it('gives no key when the secret that encrypted it changed, and keeps the connection', async () => {
    const db = await createTestDb();
    const saved = await new TursoCrmConnections(db, { key: KEY }).save(input);
    const other = new TursoCrmConnections(db, { key: 'another-secret-at-least-32-characters' });
    expect(await other.key(saved.id)).toBeNull();
    expect(await other.forCompany('co_anna')).toEqual(saved);
  });

  it('holds one connection per company, even when two saves race', async () => {
    const db = await createTestDb();
    const store = new TursoCrmConnections(db, { key: KEY });
    const saves = await Promise.allSettled([store.save(input), store.save({ ...input, key: 'second-key-5678' }), store.save({ ...input, key: 'third-key-9012' })]);
    expect(saves.some((s) => s.status === 'fulfilled')).toBe(true);
    const rows = await db.select({ id: crmConnections.id }).from(crmConnections);
    expect(rows).toHaveLength(1);
    expect((await store.forCompany('co_anna'))?.id).toBe(rows[0]!.id);
  });

  it('fails with an error that names the operation only, never the key, the address or an id', async () => {
    const db = await createTestDb();
    await db.run(sql`DROP TABLE crm_connections`);
    const store = new TursoCrmConnections(db, { key: KEY });
    const errors = await Promise.all([
      store.forCompany('co_anna'), store.key('crm_secret'), store.save(input), store.markMatched('crm_secret', 'x'),
      store.markRead('crm_secret', { cursor: { updatedAt: 'x', id: 'deal-secret' }, at: 'x', full: true }), store.markNeedsKey('crm_secret'),
      store.due('2026-11-29T09:00:00.000Z', 1), store.deleteForUser('u_anna'),
    ].map((p) => p.then(() => null, (e: Error) => e.message)));
    expect(errors).toEqual([
      'crm_for_company_failed', 'crm_key_failed', 'crm_save_failed', 'crm_matched_failed', 'crm_read_failed', 'crm_needs_key_failed',
      'crm_due_failed', 'crm_delete_failed',
    ]);
    expect(JSON.stringify(errors)).not.toMatch(/secret|crm\.example|co_anna|u_anna/);
  });
});
