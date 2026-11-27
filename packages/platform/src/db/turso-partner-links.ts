// The personal links of people at partner companies: owner ids, the address kept as a hash only, sessions in their own
// table and class (turso-partner-sessions.ts).
import { and, asc, eq, inArray, isNull, type SQL } from 'drizzle-orm';
import { DuplicateEntry, type PartnerLink, type PartnerLinks } from '@partner-desk/commands';
import { decodeAccess, encodeAccess, type PartnerAccess } from '@partner-desk/core';
import type { Db } from './client';
import { guarded } from './guarded';
import { partnerLinks, partnerSessions } from './schema';

/** Every column but the token hash, which never leaves this module. */
const LINK = {
  id: partnerLinks.id, ownerUserId: partnerLinks.ownerUserId, companyId: partnerLinks.companyId, accountId: partnerLinks.accountId,
  personId: partnerLinks.personId, emailHash: partnerLinks.emailHash, access: partnerLinks.access, createdAt: partnerLinks.createdAt,
  issuedAt: partnerLinks.issuedAt, lastUsedAt: partnerLinks.lastUsedAt, turnedOffAt: partnerLinks.turnedOffAt,
};

type Row = Omit<PartnerLink, 'access'> & { access: string };
const plain = (row: Row): PartnerLink => ({ ...row, access: decodeAccess(row.access) });

/** SQLite reports a unique-index or primary-key violation as SQLITE_CONSTRAINT. */
const isConstraintError = (error: unknown): boolean => {
  const text = error instanceof Error ? `${error.message} ${String((error as { code?: unknown }).code ?? '')} ${String(error.cause ?? '')}` : '';
  return /SQLITE_CONSTRAINT|UNIQUE constraint failed/.test(text);
};

/** The partner_links table. Every call but a duplicate fails with the operation's name only: its parameters include hashes. */
export class TursoPartnerLinks implements PartnerLinks {
  constructor(private readonly db: Db) {}

  async create(link: Omit<PartnerLink, 'lastUsedAt' | 'turnedOffAt'> & { tokenHash: string }): Promise<void> {
    try {
      await this.db.insert(partnerLinks).values({ ...link, access: encodeAccess(link.access), lastUsedAt: null, turnedOffAt: null });
    } catch (error) {
      if (isConstraintError(error)) throw new DuplicateEntry();
      throw new Error('partner_links_create_failed');
    }
  }

  async get(id: string): Promise<PartnerLink | null> {
    return this.one('partner_links_read_failed', eq(partnerLinks.id, id));
  }

  async findByTokenHash(tokenHash: string): Promise<PartnerLink | null> {
    return this.one('partner_links_read_failed', eq(partnerLinks.tokenHash, tokenHash));
  }

  async liveFor(ownerUserId: string, personId: string): Promise<PartnerLink | null> {
    return this.one('partner_links_read_failed', and(
      eq(partnerLinks.ownerUserId, ownerUserId), eq(partnerLinks.personId, personId), isNull(partnerLinks.turnedOffAt),
    ));
  }

  async liveForAccount(ownerUserId: string, accountId: string): Promise<PartnerLink[]> {
    return this.live('partner_links_list_failed', and(eq(partnerLinks.ownerUserId, ownerUserId), eq(partnerLinks.accountId, accountId)));
  }

  async liveForOwner(ownerUserId: string): Promise<PartnerLink[]> {
    return this.live('partner_links_list_failed', eq(partnerLinks.ownerUserId, ownerUserId));
  }

  async liveByEmailHash(emailHash: string): Promise<PartnerLink[]> {
    return this.live('partner_links_list_failed', eq(partnerLinks.emailHash, emailHash));
  }

  async setAccess(id: string, access: readonly PartnerAccess[]): Promise<boolean> {
    const changed = await guarded('partner_links_update_failed', () => this.db.update(partnerLinks).set({ access: encodeAccess(access) })
      .where(and(eq(partnerLinks.id, id), isNull(partnerLinks.turnedOffAt))).returning({ id: partnerLinks.id }));
    return changed.length > 0;
  }

  async reissue(id: string, tokenHash: string, at: string): Promise<boolean> {
    const changed = await guarded('partner_links_update_failed', () => this.db.update(partnerLinks).set({ tokenHash, issuedAt: at })
      .where(and(eq(partnerLinks.id, id), isNull(partnerLinks.turnedOffAt))).returning({ id: partnerLinks.id }));
    return changed.length > 0;
  }

  async touch(id: string, at: string): Promise<void> {
    await guarded('partner_links_touch_failed', () => this.db.update(partnerLinks).set({ lastUsedAt: at }).where(eq(partnerLinks.id, id)));
  }

  async turnOff(ownerUserId: string, personId: string, at: string): Promise<boolean> {
    const off = await guarded('partner_links_turn_off_failed', () => this.db.update(partnerLinks).set({ turnedOffAt: at })
      .where(and(eq(partnerLinks.ownerUserId, ownerUserId), eq(partnerLinks.personId, personId), isNull(partnerLinks.turnedOffAt)))
      .returning({ id: partnerLinks.id }));
    return off.length > 0;
  }

  async turnOffLink(id: string, at: string): Promise<boolean> {
    const off = await guarded('partner_links_turn_off_failed', () => this.db.update(partnerLinks).set({ turnedOffAt: at })
      .where(and(eq(partnerLinks.id, id), isNull(partnerLinks.turnedOffAt))).returning({ id: partnerLinks.id }));
    return off.length > 0;
  }

  /** Account deletion: the owner's links and, first, their sessions (a session whose link is gone could never be found). */
  async deleteForOwner(ownerUserId: string): Promise<void> {
    await guarded('partner_links_delete_failed', async () => {
      const owned = this.db.select({ id: partnerLinks.id }).from(partnerLinks).where(eq(partnerLinks.ownerUserId, ownerUserId));
      await this.db.delete(partnerSessions).where(inArray(partnerSessions.linkId, owned));
      await this.db.delete(partnerLinks).where(eq(partnerLinks.ownerUserId, ownerUserId));
    });
  }

  private async one(operation: string, where: SQL | undefined): Promise<PartnerLink | null> {
    const [row] = await guarded(operation, () => this.db.select(LINK).from(partnerLinks).where(where).limit(1));
    return row ? plain(row) : null;
  }

  private async live(operation: string, where: SQL | undefined): Promise<PartnerLink[]> {
    const rows = await guarded(operation, () => this.db.select(LINK).from(partnerLinks).where(and(where, isNull(partnerLinks.turnedOffAt)))
      .orderBy(asc(partnerLinks.createdAt), asc(partnerLinks.id)));
    return rows.map(plain);
  }
}
