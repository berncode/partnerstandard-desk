// Test data for the /p pages: what `readMyRegistrations`, `readPartnerView` and `readSharedDeals` answer, made up
// (Litware, Northwind, Contoso).
import type { MyRegistration, PartnerPage, PartnerView, SharedDeal, SharedDeals, SharedRegistration } from '@partner-desk/commands';

export const registration = (over: Partial<MyRegistration> = {}): MyRegistration => ({
  id: 'dr_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Support plan', value: 12000,
  registeredOn: '2026-11-27', answerBy: '2026-11-29T09:30:00.000Z', state: 'waiting', protectedUntil: null, extended: false, reason: null, note: '', ...over,
});

export const pageOf = (over: Partial<PartnerPage> = {}): PartnerPage => ({
  personName: 'Lena Ortiz', partnerName: 'Litware Group', rules: { protect: 90, extend: 30, answer: 48 }, currency: 'EUR', timeZone: 'Europe/Berlin', now: '2026-11-27T09:30:00.000Z',
  partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }],
  registrations: [], ...over,
});

export const viewOf = (over: Partial<PartnerView> = {}): PartnerView => ({
  personName: 'Lena Ortiz', partnerName: 'Litware Group', kinds: ['deals'], access: ['registerDeals'], plans: [],
  partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller' }], now: '2026-11-27T09:30:00.000Z', ...over,
});

export const sharedDeal = (over: Partial<SharedDeal> = {}): SharedDeal => ({
  id: 'd_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', name: 'Support plan', value: 12000, status: 'open', closedOn: null,
  broughtBy: 'partner', ourOwner: 'Anna', partnerOwnerName: 'Lena Ortiz', nextStep: 'Demo on Friday', ...over,
});

export const sharedRegistration = (over: Partial<SharedRegistration> = {}): SharedRegistration => ({
  ...registration({ id: 'dr_shared1', customer: 'Fourth Coffee', name: '', value: null }), registeredByName: 'Lena Ortiz', ...over,
});

export const sharedOf = (over: Partial<SharedDeals> = {}): SharedDeals => ({
  partnerName: 'Litware Group', currency: 'EUR', timeZone: 'Europe/Berlin', now: '2026-11-27T09:30:00.000Z',
  partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller' }, { partnerId: 'p_ref001', partnerType: 'referral' }],
  deals: [sharedDeal()], registrations: [sharedRegistration()], ...over,
});
