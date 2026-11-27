// Test data for the /p page: what `readMyRegistrations` answers, made up (Litware, Northwind, Contoso).
import type { MyRegistration, PartnerPage } from '@partner-desk/commands';

export const registration = (over: Partial<MyRegistration> = {}): MyRegistration => ({
  id: 'dr_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Support plan', value: 12000,
  registeredOn: '2026-11-27', answerBy: '2026-11-29T09:30:00.000Z', state: 'waiting', protectedUntil: null, extended: false, reason: null, note: '', ...over,
});

export const pageOf = (over: Partial<PartnerPage> = {}): PartnerPage => ({
  personName: 'Lena Ortiz', partnerName: 'Litware Group', rules: { protect: 90, extend: 30, answer: 48 }, currency: 'EUR', timeZone: 'Europe/Berlin', now: '2026-11-27T09:30:00.000Z',
  partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }],
  registrations: [], ...over,
});
