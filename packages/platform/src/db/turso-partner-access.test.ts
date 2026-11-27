// The shared contract on the Turso tables, and their errors.
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { describePartnerAccessContract } from '@partner-desk/commands/partner-access-contract';
import { createTestDb } from './test-db';
import { TursoPartnerLinks } from './turso-partner-links';
import { TursoPartnerSessions } from './turso-partner-sessions';

describePartnerAccessContract('turso', async () => {
  const db = await createTestDb();
  return { links: new TursoPartnerLinks(db), sessions: new TursoPartnerSessions(db) };
});

describe('the partner link tables', () => {
  it('fail with an error that names the operation only, never a hash or an id', async () => {
    const db = await createTestDb();
    await db.run(sql`DROP TABLE partner_links`);
    await db.run(sql`DROP TABLE partner_sessions`);
    const links = new TursoPartnerLinks(db);
    const sessions = new TursoPartnerSessions(db);
    const secret = 'hash-secret';
    const link = {
      id: 'pl_1', ownerUserId: 'u_secret', companyId: 'co_1', accountId: 'a_1', personId: 'e_1', emailHash: secret, access: ['registerDeals'],
      tokenHash: secret, createdAt: 'x', issuedAt: 'x',
    } satisfies Parameters<TursoPartnerLinks['create']>[0];
    const errors = await Promise.all([
      links.create(link), links.get('pl_1'), links.findByTokenHash(secret), links.liveFor('u_secret', 'e_1'), links.liveForAccount('u_secret', 'a_1'),
      links.liveForOwner('u_secret'), links.liveByEmailHash(secret), links.setAccess('pl_1', []), links.reissue('pl_1', secret, 'x'),
      links.touch('pl_1', 'x'), links.turnOff('u_secret', 'e_1', 'x'), links.deleteForOwner('u_secret'),
      sessions.create({ id: 'ps_1', linkId: 'pl_1', tokenHash: secret, expiresAt: 'x' }), sessions.findByTokenHash(secret),
      sessions.extend('ps_1', 'x'), sessions.delete('ps_1'), sessions.deleteExpired('x'),
    ].map((p) => p.then(() => null, (e: unknown) => (e as Error).message)));
    expect(errors).toEqual([
      'partner_links_create_failed', 'partner_links_read_failed', 'partner_links_read_failed', 'partner_links_read_failed',
      'partner_links_list_failed', 'partner_links_list_failed', 'partner_links_list_failed', 'partner_links_update_failed',
      'partner_links_update_failed', 'partner_links_touch_failed', 'partner_links_turn_off_failed', 'partner_links_delete_failed',
      'partner_sessions_create_failed', 'partner_sessions_read_failed', 'partner_sessions_extend_failed', 'partner_sessions_delete_failed',
      'partner_sessions_prune_failed',
    ]);
  });

  it('keeps only ids, codes and hashes: a row holds no name or address', async () => {
    const db = await createTestDb();
    const links = new TursoPartnerLinks(db);
    await links.create({
      id: 'pl_1', ownerUserId: 'u_anna', companyId: 'co_1', accountId: 'a_lit001', personId: 'e_lena01', emailHash: 'h-email',
      access: ['sharedDeals', 'registerDeals'], tokenHash: 'h-token', createdAt: 'x', issuedAt: 'x',
    });
    const rows = await db.all(sql`SELECT * FROM partner_links`);
    expect(rows).toEqual([{
      id: 'pl_1', owner_user_id: 'u_anna', company_id: 'co_1', account_id: 'a_lit001', person_id: 'e_lena01', email_hash: 'h-email',
      access: 'registerDeals,sharedDeals', token_hash: 'h-token', created_at: 'x', issued_at: 'x', last_used_at: null, turned_off_at: null,
    }]);
  });
});
