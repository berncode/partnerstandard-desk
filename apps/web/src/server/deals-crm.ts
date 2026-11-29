import { crmStatus, ownerTimeZone, type Actor, type Deps } from '@partner-desk/commands';
import type { DealBook } from '@partner-desk/core';
import { CRM_NAMES } from '@partner-desk/copy';
import { madeOf, stageLabelsOf, type DealsCrm } from '@/deals/crm-info';

/**
 * The connected CRM as the Deals page and a partner's Deals tab show it, or null without a connection (or a disconnected one). A status that can't
 * be read is no connection here: the deals still show, as a list without a CRM.
 */
export async function dealsCrm(deps: Deps, actor: Actor, companyId: string, book: Pick<DealBook, 'crm'>): Promise<DealsCrm | null> {
  try {
    const status = await crmStatus(deps, actor, { companyId });
    if (!status.ok || status.value.connection === null) return null;
    const c = status.value.connection;
    // Disconnected: the list is as without a CRM, editable again with its last values.
    if (c.status === 'off') return null;
    return {
      kind: c.kind, name: CRM_NAMES[c.kind], status: c.status, matched: c.matched, lastReadAt: c.lastReadAt, openUrl: c.openUrl, problems: status.value.problems,
      stageLabels: stageLabelsOf(book.crm), timeZone: await ownerTimeZone(deps, actor.userId), made: madeOf(book.crm),
    };
  } catch {
    return null;
  }
}
