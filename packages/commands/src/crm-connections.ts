// A company's connection to its CRM (Connect a CRM, part 1). Our database holds only what reading needs: the CRM's
// kind and address, the key encrypted with its last four characters, a status, the read cursor (a time and a deal id)
// and times. Never a deal's name, value or stage, nor a company's name: those stay in the CRM and the Deals file.
import type { CrmCursor, CrmKind, IsoDateTime } from '@partner-desk/core';

export interface CrmConnection {
  id: string;
  /** Who connected it: the owner key the company's work hangs on. Delete account removes their connection. */
  userId: string;
  companyId: string;
  kind: CrmKind;
  /** The address the person typed, where they open the CRM. */
  baseUrl: string;
  /** The key's last four characters, to tell keys apart on screen. The key itself never leaves the store but by `key`. */
  keyLast4: string;
  /** needs_key: the CRM refused the key on a read; nothing is read until a new one is saved. */
  status: 'active' | 'needs_key';
  createdAt: IsoDateTime;
  /** When the stages and partners were first matched; null until then, and nothing is read before it. */
  matchedAt: IsoDateTime | null;
  /** Where the next read starts; null: from the start. */
  cursor: CrmCursor | null;
  lastReadAt: IsoDateTime | null;
  /** The last full pass (every partner deal, to see those removed for good). */
  lastFullAt: IsoDateTime | null;
}

export interface CrmConnectionStore {
  forCompany(companyId: string): Promise<CrmConnection | null>;
  /** The key in plain, to call the CRM with; null when there is no such connection or the key can't be decrypted. */
  key(id: string): Promise<string | null>;
  /** Replaces the company's connection with a new one: a new id, not matched, never read. */
  save(input: { userId: string; companyId: string; kind: CrmKind; baseUrl: string; key: string }): Promise<CrmConnection>;
  markMatched(id: string, at: IsoDateTime): Promise<void>;
  /** A read is done: where the next one starts, and when. `full`: it was the full pass too. */
  markRead(id: string, read: { cursor: CrmCursor | null; at: IsoDateTime; full: boolean }): Promise<void>;
  markNeedsKey(id: string): Promise<void>;
  /** Active, matched connections read `everyMs` ago or longer, or never: the longest waiting first. */
  due(now: IsoDateTime, everyMs: number): Promise<CrmConnection[]>;
  /** Delete account. */
  deleteForUser(userId: string): Promise<void>;
}
