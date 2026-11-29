// What the tests of the Deals page's registrations share: made-up partners, people and rows.
import type { Deal, Registration } from '@partner-desk/core';
import type { DealPartner } from './deals-page';

export const LITWARE: DealPartner = { id: 'p_lit001', accountId: 'a_lit001', company: 'Litware Group', partnerType: 'reseller' };
export const TAILSPIN: DealPartner = { id: 'p_tai001', accountId: 'a_tai001', company: 'Tailspin', partnerType: 'reseller' };
export const FABRIKAM: DealPartner = { id: 'p_fab001', accountId: 'a_fab001', company: 'Fabrikam', partnerType: 'technology' };
export const REGISTRATION_PARTNERS = [LITWARE, TAILSPIN, FABRIKAM];
export const PEOPLE = [{ id: 'e_lena01', name: 'Lena Ortiz' }, { id: 'e_benk01', name: 'Ben Kim' }];

export function registration(over: Partial<Registration> = {}): Registration {
  return {
    id: 'dr_a00001', partnerId: LITWARE.id, registeredById: 'e_lena01', customer: 'Northwind', customerWebsite: 'northwind.example',
    name: 'Rollout', value: 12000, workDone: 'Two calls with their IT lead. A demo is booked.', registeredAt: '2026-11-27T09:30:00.000Z',
    registeredOn: '2026-11-27', answerBy: '2026-11-29T09:30:00.000Z', state: 'waiting', answeredOn: null, reason: null, note: '',
    protectedUntil: null, extendedOn: null, dealId: null, updatedAt: '2026-11-27T09:30:00.000Z', updatedBy: 'Lena Ortiz (by link)', ...over,
  };
}

export function northwindDeal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_nw0001', partnerId: TAILSPIN.id, customer: 'Northwind', customerWebsite: 'https://www.northwind.example', name: '', value: null,
    status: 'won', stage: 'registered', stageSince: '2026-08-01', closedOn: '2026-09-01', broughtBy: 'us', ourOwner: '', partnerOwnerId: null,
    nextStep: '', lead: null, crmId: null, updatedAt: '2026-09-01T09:00:00.000Z', updatedBy: 'Anna', ...over,
  };
}

/** Fabrikam's declined registration of the same customer. */
export const FABRIKAM_DECLINED = registration({
  id: 'dr_a00003', partnerId: FABRIKAM.id, registeredById: 'e_sara01', customerWebsite: 'northwind.example', state: 'declined', answeredOn: '2026-11-28',
  reason: 'known', note: 'Seen in May.', registeredAt: '2026-11-25T09:30:00.000Z', registeredOn: '2026-11-25', answerBy: '2026-11-27T09:30:00.000Z',
});
