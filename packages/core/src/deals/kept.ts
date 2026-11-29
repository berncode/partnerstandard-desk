// A `kept` row of the Deals file's CRM tab (final review, A1; ruling F2): a CRM deal's Desk id and Desk-only fields
// while it is off the list under one partner type, as JSON in the row's `desk`. One per partner type the deal was under,
// so it comes back under each with its own. The read plan (crm/read-plan.ts) writes and reads them; an accept onto the
// CRM deal reads one too (registrations.ts).
import { z } from 'zod';
import type { CrmRow } from './crm-rows';
import { dealSchema } from './schemas';
import { openStage } from './stages';
import { DEAL_STAGES, type Deal } from './types';

/** What a kept row holds: the deal's Desk id, its partner type, its Desk-only fields, and the open stage its lead was set for. */
const keptSchema = dealSchema.pick({ id: true, partnerId: true, broughtBy: true, lead: true, partnerOwnerId: true, nextStep: true })
  .extend({ leadStage: z.enum(DEAL_STAGES).nullable() });
export type Kept = z.infer<typeof keptSchema>;

/** A deal's Desk id and Desk-only fields, as a kept row holds them; the keys always in this order. */
export function keptDesk(row: Deal): string {
  const kept: Kept = {
    id: row.id, partnerId: row.partnerId, broughtBy: row.broughtBy, lead: row.lead, leadStage: openStage(row), partnerOwnerId: row.partnerOwnerId,
    nextStep: row.nextStep,
  };
  return JSON.stringify(kept);
}

/** A kept row's fields, or null when they can't be read (a hand edit): the deal then starts fresh. */
export function keptOf(row: CrmRow): Kept | null {
  try {
    const out = keptSchema.safeParse(JSON.parse(row.desk));
    return out.success ? out.data : null;
  } catch {
    return null;
  }
}

/** The first kept row of the CRM deal `crmId` under the partner type `partnerId`, with its fields; null for none. */
export function keptFor(crm: readonly CrmRow[], crmId: string, partnerId: string): { row: CrmRow; fields: Kept } | null {
  for (const row of crm) {
    if (row.kind !== 'kept' || row.crmId !== crmId) continue;
    const fields = keptOf(row);
    if (fields !== null && fields.partnerId === partnerId) return { row, fields };
  }
  return null;
}
