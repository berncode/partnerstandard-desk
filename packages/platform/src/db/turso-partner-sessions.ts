// The personal link sessions: their own id and the token's hash in its own column.
import { eq, lt } from 'drizzle-orm';
import type { PartnerSession, PartnerSessions } from '@partner-desk/commands';
import type { Db } from './client';
import { guarded } from './guarded';
import { partnerSessions } from './schema';

const SESSION = { id: partnerSessions.id, linkId: partnerSessions.linkId, expiresAt: partnerSessions.expiresAt };

/** The partner_sessions table. Every call fails with the operation's name only: its parameters include token hashes. */
export class TursoPartnerSessions implements PartnerSessions {
  constructor(private readonly db: Db) {}

  async create(session: PartnerSession & { tokenHash: string }): Promise<void> {
    await guarded('partner_sessions_create_failed', () => this.db.insert(partnerSessions).values(session));
  }

  async findByTokenHash(tokenHash: string): Promise<PartnerSession | null> {
    const [row] = await guarded('partner_sessions_read_failed', () => this.db.select(SESSION).from(partnerSessions)
      .where(eq(partnerSessions.tokenHash, tokenHash)).limit(1));
    return row ?? null;
  }

  async extend(id: string, expiresAt: string): Promise<void> {
    await guarded('partner_sessions_extend_failed', () => this.db.update(partnerSessions).set({ expiresAt }).where(eq(partnerSessions.id, id)));
  }

  async delete(id: string): Promise<void> {
    await guarded('partner_sessions_delete_failed', () => this.db.delete(partnerSessions).where(eq(partnerSessions.id, id)));
  }

  async deleteExpired(now: string): Promise<number> {
    const deleted = await guarded('partner_sessions_prune_failed', () => this.db.delete(partnerSessions).where(lt(partnerSessions.expiresAt, now))
      .returning({ id: partnerSessions.id }));
    return deleted.length;
  }
}
