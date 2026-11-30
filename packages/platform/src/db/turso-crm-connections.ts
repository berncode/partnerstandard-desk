import type { CrmConnection, CrmConnectionStore } from '@partner-desk/commands';
import { randomSuffix, type CrmCursor, type CrmKind, type IsoDateTime } from '@partner-desk/core';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { and, asc, eq, isNotNull, isNull, lte, ne, or } from 'drizzle-orm';
import type { Db } from './client';
import { guarded } from './guarded';
import { crmConnections } from './schema';

export interface CrmConnectionOptions {
  /** The key that encrypts the CRM keys: BETTER_AUTH_SECRET, as for the Google tokens and the webhook secrets. */
  key: string;
  now?: () => Date;
}

/** A time as the table keeps it, so the text columns order as the instants do; one that isn't a time stays as it is. */
const instant = (at: IsoDateTime): string => {
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : at;
};

const connectionOf = (row: typeof crmConnections.$inferSelect): CrmConnection => ({
  id: row.id, userId: row.userId, companyId: row.companyId, kind: row.kind, baseUrl: row.baseUrl, keyLast4: row.keyLast4, status: row.status,
  createdAt: row.createdAt, matchedAt: row.matchedAt,
  cursor: row.cursorAt !== null && row.cursorId !== null ? { updatedAt: row.cursorAt, id: row.cursorId } : null,
  lastReadAt: row.lastReadAt, lastFullAt: row.lastFullAt, lastTriedAt: row.lastTriedAt, walkedAt: row.walkedAt, partnerField: row.partnerField,
});

/**
 * Each company's CRM connection (Connect a CRM, part 1): kind, address, the key encrypted with BETTER_AUTH_SECRET and
 * its last four characters, a status, the read cursor, times and the name of the deal field Desk uses. The key comes back in plain only through `key`, for
 * the call to the CRM. Every call fails with the operation's name only: its parameters include the key and addresses.
 */
export class TursoCrmConnections implements CrmConnectionStore {
  private readonly now: () => Date;

  constructor(private readonly db: Db, private readonly options: CrmConnectionOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async forCompany(companyId: string): Promise<CrmConnection | null> {
    const [row] = await guarded('crm_for_company_failed', () => this.db.select().from(crmConnections)
      .where(eq(crmConnections.companyId, companyId)).limit(1));
    return row ? connectionOf(row) : null;
  }

  /** Null for no such connection, and for a key encrypted with another secret (BETTER_AUTH_SECRET changed). */
  async key(id: string): Promise<string | null> {
    const [row] = await guarded('crm_key_failed', () => this.db.select({ keyEnc: crmConnections.keyEnc }).from(crmConnections)
      .where(eq(crmConnections.id, id)).limit(1));
    // A disconnected connection has no key: '' (the column can't be null).
    if (!row || row.keyEnc === '') return null;
    try {
      return await symmetricDecrypt({ key: this.options.key, data: row.keyEnc });
    } catch {
      return null;
    }
  }

  /** The company's old connection and the new one in one batch: a company never has two, nor none in between. */
  async save(input: { userId: string; companyId: string; kind: CrmKind; baseUrl: string; key: string }): Promise<CrmConnection> {
    const keyEnc = await guarded('crm_save_failed', () => symmetricEncrypt({ key: this.options.key, data: input.key }));
    const row = {
      id: `crm_${randomSuffix(16)}`, userId: input.userId, companyId: input.companyId, kind: input.kind, baseUrl: input.baseUrl, keyEnc,
      keyLast4: input.key.slice(-4), status: 'active' as const, createdAt: this.now().toISOString(), matchedAt: null, cursorAt: null, cursorId: null,
      lastReadAt: null, lastFullAt: null, lastTriedAt: null, walkedAt: null, partnerField: null,
    };
    await guarded('crm_save_failed', () => this.db.batch([
      this.db.delete(crmConnections).where(eq(crmConnections.companyId, input.companyId)),
      this.db.insert(crmConnections).values(row),
    ]));
    return connectionOf(row);
  }

  /** The key, its last four characters and the status in one update: the id, the match, the cursor and the times stay. */
  async replaceKey(id: string, key: string): Promise<CrmConnection | null> {
    const keyEnc = await guarded('crm_replace_key_failed', () => symmetricEncrypt({ key: this.options.key, data: key }));
    const [before] = await guarded('crm_replace_key_failed', () => this.db.select({ status: crmConnections.status }).from(crmConnections)
      .where(eq(crmConnections.id, id)).limit(1));
    // From `off`: the next read walks every partner deal again (the match stays).
    const again = before?.status === 'off' ? { cursorAt: null, cursorId: null, walkedAt: null, lastFullAt: null } : {};
    const [row] = await guarded('crm_replace_key_failed', () => this.db.update(crmConnections)
      .set({ keyEnc, keyLast4: key.slice(-4), status: 'active', ...again }).where(eq(crmConnections.id, id)).returning());
    return row ? connectionOf(row) : null;
  }

  async setPartnerField(id: string, name: string): Promise<void> {
    await guarded('crm_partner_field_failed', () => this.db.update(crmConnections).set({ partnerField: name }).where(eq(crmConnections.id, id)));
  }

  async markMatched(id: string, at: IsoDateTime): Promise<void> {
    await guarded('crm_matched_failed', () => this.db.update(crmConnections)
      .set({ matchedAt: instant(at), cursorAt: null, cursorId: null, walkedAt: null }).where(eq(crmConnections.id, id)));
  }

  async markRead(id: string, read: { cursor: CrmCursor | null; at: IsoDateTime; full: boolean; walked?: boolean }): Promise<void> {
    const at = instant(read.at);
    await guarded('crm_read_failed', () => this.db.update(crmConnections).set({
      cursorAt: read.cursor?.updatedAt ?? null, cursorId: read.cursor?.id ?? null, lastReadAt: at, ...(read.full ? { lastFullAt: at } : {}),
      ...(read.walked ? { walkedAt: at } : {}),
    }).where(eq(crmConnections.id, id)));
  }

  async markTried(id: string, at: IsoDateTime): Promise<void> {
    await guarded('crm_tried_failed', () => this.db.update(crmConnections).set({ lastTriedAt: instant(at) }).where(eq(crmConnections.id, id)));
  }

  /** Never over `off` (ruling F5): a read that began before a Disconnect leaves the connection off. */
  async markNeedsKey(id: string): Promise<void> {
    await guarded('crm_needs_key_failed', () => this.db.update(crmConnections).set({ status: 'needs_key' })
      .where(and(eq(crmConnections.id, id), ne(crmConnections.status, 'off'))));
  }

  async disconnect(id: string): Promise<void> {
    await guarded('crm_disconnect_failed', () => this.db.update(crmConnections).set({ status: 'off', keyEnc: '', keyLast4: '' })
      .where(eq(crmConnections.id, id)));
  }

  async due(now: IsoDateTime, everyMs: number): Promise<CrmConnection[]> {
    const rows = await guarded('crm_due_failed', () => {
      const before = new Date(Date.parse(now) - everyMs).toISOString();
      return this.db.select().from(crmConnections).where(and(
        eq(crmConnections.status, 'active'), isNotNull(crmConnections.matchedAt),
        or(isNull(crmConnections.lastReadAt), lte(crmConnections.lastReadAt, before)),
      // SQLite puts nulls first: never tried before the one tried longest ago, so a connection that keeps failing (and
      // so is never read) can't stay ahead of the others (B-I1); then never read before the longest waiting.
      )).orderBy(asc(crmConnections.lastTriedAt), asc(crmConnections.lastReadAt), asc(crmConnections.createdAt), asc(crmConnections.id));
    });
    return rows.map(connectionOf);
  }

  async deleteForUser(userId: string): Promise<void> {
    await guarded('crm_delete_failed', () => this.db.delete(crmConnections).where(eq(crmConnections.userId, userId)));
  }
}
