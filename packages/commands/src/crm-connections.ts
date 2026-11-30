// A company's connection to its CRM (Connect a CRM, part 1). Our database holds only what reading needs: the CRM's
// kind and address, the key encrypted with its last four characters, a status, the read cursor (a time and a deal id)
// and times (matched, read, full pass, tried, first walk done), and the internal name of the deal field Desk uses. Never a deal's name, value or stage, nor a company's
// name: those stay in the CRM and the Deals file.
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
  /**
   * needs_key: the CRM refused the key on a read; nothing is read until a new one is saved. off: disconnected by a person;
   * the key is gone, the id, match and cursor stay, and nothing is read or written until a new key is saved.
   */
  status: 'active' | 'needs_key' | 'off';
  createdAt: IsoDateTime;
  /** When the stages and partners were first matched; null until then, and nothing is read before it. */
  matchedAt: IsoDateTime | null;
  /** Where the next read starts; null: from the start. */
  cursor: CrmCursor | null;
  lastReadAt: IsoDateTime | null;
  /** The last full pass (every partner deal, to see those removed for good). */
  lastFullAt: IsoDateTime | null;
  /** When the scheduled job last began a read, whether it worked or not: `due` takes the one tried longest ago first. */
  lastTriedAt: IsoDateTime | null;
  /**
   * When the first walk through the CRM's partner deals ended; null until then, and after a new match. Until then a read
   * lists only the deals that name a partner, so a deal marked today comes in with the first reads (final review, B-I2).
   */
  walkedAt: IsoDateTime | null;
  /**
   * The internal name of the deal field Desk uses in the CRM (HubSpot's dropdown); null for Twenty, and for HubSpot until
   * it is set up. It names a field of the CRM, nothing of a deal. The adapter needs it for every read.
   */
  partnerField: string | null;
}

export interface CrmConnectionStore {
  forCompany(companyId: string): Promise<CrmConnection | null>;
  /** The key in plain, to call the CRM with; null when there is no such connection or the key can't be decrypted. */
  key(id: string): Promise<string | null>;
  /** Replaces the company's connection with a new one: a new id, not matched, never read. */
  save(input: { userId: string; companyId: string; kind: CrmKind; baseUrl: string; key: string }): Promise<CrmConnection>;
  /**
   * A new key for the connection, at the same address (final review, B-C1): the key, its last four characters and the
   * status `active`; its id, match, cursor and times stay. On an `off` connection too, but there the cursor, the first
   * walk and the last full pass are cleared as well: the next read walks every partner deal, so the CRM's values replace
   * what was changed in Desk meanwhile (the match stays). Null when there is no such connection.
   */
  replaceKey(id: string, key: string): Promise<CrmConnection | null>;
  /** The deal field Desk uses is set up or chosen: its internal name. A new connection (`save`) forgets it; nothing else does. */
  setPartnerField(id: string, name: string): Promise<void>;
  /** Matched (again): the next read walks the partner deals from the start, the cursor and the first walk cleared. */
  markMatched(id: string, at: IsoDateTime): Promise<void>;
  /** A read is done: where the next one starts, and when. `full`: it was the full pass too. `walked`: the first walk ended. */
  markRead(id: string, read: { cursor: CrmCursor | null; at: IsoDateTime; full: boolean; walked?: boolean }): Promise<void>;
  /** The scheduled job begins a read (B-I1). */
  markTried(id: string, at: IsoDateTime): Promise<void>;
  /** The CRM refused the key: `needs_key`, never over `off` (ruling F5), so a read that began before a Disconnect leaves it off. */
  markNeedsKey(id: string): Promise<void>;
  /** Disconnect: the status `off`, the key and its last four characters emptied; the id, match, cursor and times stay. */
  disconnect(id: string): Promise<void>;
  /**
   * Active (never `off`), matched connections read `everyMs` ago or longer, or never: the one tried longest ago first (never tried
   * first), then the longest waiting, so one that keeps failing never stays ahead of the others.
   */
  due(now: IsoDateTime, everyMs: number): Promise<CrmConnection[]>;
  /** Delete account. */
  deleteForUser(userId: string): Promise<void>;
}
