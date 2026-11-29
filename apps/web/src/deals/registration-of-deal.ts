import { protectionOf, registrationOfDeal, type Deal, type IsoDate, type Registration } from '@partner-desk/core';
import type { DealRegistration } from './deal-row';

/**
 * What a deal's row says about the registration it came from, or undefined when it did not come from one (a deal added by
 * hand, or one a registration's deal id was edited by hand to name: core's `registrationOfDeal` takes only a registration
 * of the deal's own partner type). The protection is core's `protectionOf`, only while the deal is open. `by` is null when
 * the person who registered is gone from People. `onExtend` is left out for a person who may not extend.
 */
export function registrationOfRow(
  deal: Deal, registrations: readonly Registration[], people: readonly { id: string; name: string }[],
  today: IsoDate, extendDays: number, onExtend?: (registration: Registration) => void, extending: ReadonlySet<string> = new Set(),
): DealRegistration | undefined {
  const row = registrationOfDeal({ companyId: '', deals: [deal], registrations: [...registrations], dealFlows: [], crm: [] }, deal.id);
  if (row === null) return undefined;
  return {
    by: people.find((p) => p.id === row.registeredById)?.name ?? null,
    on: row.registeredOn,
    protection: protectionOf(row, deal, today),
    extendDays,
    ...(onExtend ? { onExtend: () => onExtend(row), extending: extending.has(row.id) } : {}),
  };
}
