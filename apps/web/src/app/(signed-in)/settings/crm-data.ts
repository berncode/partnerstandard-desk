import { crmStatus, type Actor, type Deps } from '@partner-desk/commands';
import type { CrmKind } from '@partner-desk/core';

/**
 * What the panel starts from: which CRM, the connection's address (HubSpot: where the account opens) and the key's last
 * four characters, never the key.
 */
export interface CrmPanelConnection {
  kind: CrmKind;
  baseUrl: string;
  keyLast4: string;
  status: 'active' | 'needs_key' | 'off';
  matched: boolean;
}

/**
 * The connection for the CRM panel (Settings, admins): null before one is made. Our own records only, no call to the
 * CRM. Null with `ok: false` when it can't be read: the panel then says so, and the rest of Settings still shows.
 */
export async function crmPanelData(deps: Deps, actor: Actor, companyId: string): Promise<{ ok: true; connection: CrmPanelConnection | null } | { ok: false }> {
  try {
    const status = await crmStatus(deps, actor, { companyId });
    if (!status.ok) return { ok: false };
    const c = status.value.connection;
    return { ok: true, connection: c ? { kind: c.kind, baseUrl: c.baseUrl, keyLast4: c.keyLast4, status: c.status, matched: c.matched } : null };
  } catch {
    return { ok: false };
  }
}
