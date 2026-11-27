// What the Deals file's registrations are compared by: the same customer, and one person's earlier registration of it.
import { sameCompany } from '../website';
import type { Registration } from './registrations';
import type { DealBook } from './types';

type Customer = { customer: string; customerWebsite: string };

/** The same customer: the same domain when both have a website, else the same name without legal forms. */
export function sameCustomer(a: Customer, b: Customer): boolean {
  return sameCompany({ website: a.customerWebsite, company: a.customer }, { website: b.customerWebsite, company: b.customer });
}

/** The same person's waiting or accepted registration of the same customer, the earliest; null when none. */
export function earlierRegistration(
  book: DealBook, values: { registeredById: string } & Customer,
): Registration | null {
  let earliest: Registration | null = null;
  for (const row of book.registrations) {
    if (row.registeredById !== values.registeredById || row.state === 'declined' || !sameCustomer(row, values)) continue;
    if (earliest === null || row.registeredAt < earliest.registeredAt) earliest = row;
  }
  return earliest;
}
