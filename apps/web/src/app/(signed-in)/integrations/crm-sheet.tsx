'use client';

import { COPY } from '@partner-desk/copy';
import type { CrmKind } from '@partner-desk/core';
import type { CrmPanelConnection } from './crm-data';
import { CrmPanel } from './crm-panel';
import { crmLocked } from './integrations-model';
import { OtherCrm } from './other-crm';

/**
 * Twenty's or HubSpot's side panel. Desk connects one CRM at a time: while the other one is connected, the panel says so
 * and opens that one (no Connect form, so a working CRM isn't replaced from here). Otherwise the CRM panel for this
 * CRM, whose controls are an admin's. `connection` undefined: it couldn't be read.
 */
export function CrmSheet({ kind, crm, onOpen }: {
  kind: CrmKind; crm: { admin: boolean; connection: CrmPanelConnection | null | undefined }; onOpen: (kind: CrmKind) => void;
}) {
  if (crm.connection === undefined) return <p className="text-sm text-danger">{COPY.SETTINGS_WRONG}</p>;
  const locked = crmLocked(crm.connection);
  if (locked !== null && locked !== kind) return <OtherCrm connected={locked} onOpen={() => onOpen(locked)} />;
  return <CrmPanel admin={crm.admin} connection={crm.connection} kind={kind} />;
}
