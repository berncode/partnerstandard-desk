// Test data for the /p pages: what `readMyRegistrations`, `readPartnerView`, `readSharedDeals`, `listSharedCases`,
// `readSharedCase`, `listSentSummaries`, `readSentSummary` and `readReviewDealsInView` answer, made up (Litware,
// Northwind, Contoso).
import type {
  MyRegistration, PartnerPage, RegistrationDeal, PartnerView, SentSummaryRow, SharedCaseRow, SharedDeal, SharedDeals, SharedRegistration,
  SharedReviewDealLine, SharedReviewDeals, SummaryView,
} from '@partner-desk/commands';
import { EXAMPLES, partnerSide, type PartnerCaseView } from '@partner-desk/core';

export const registration = (over: Partial<MyRegistration> = {}): MyRegistration => ({
  id: 'dr_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Support plan', value: 12000,
  registeredOn: '2026-11-27', answerBy: '2026-11-29T09:30:00.000Z', state: 'waiting', protectedUntil: null, extended: false, reason: null, note: '', deal: null, updatedAt: '2026-11-27T09:30:00.000Z', ...over,
});

/** The deal an accepted registration became, as its registrant sees it: open at the first stage, no Change, unless said otherwise. */
export const registrationDeal = (over: Partial<RegistrationDeal> = {}): RegistrationDeal => ({
  id: 'd_aaaaaa', status: 'open', stage: 'registered', closedOn: null, nextStep: null, mayChangeNextStep: false, ...over,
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
  id: 'd_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', name: 'Support plan', value: 12000, status: 'open', stage: 'registered', closedOn: null,
  broughtBy: 'partner', ourOwner: 'Anna', partnerOwnerName: 'Lena Ortiz', nextStep: 'Demo on Friday', mayChangeNextStep: false, lead: null, ...over,
});

/** A row of the company's list: another person's as a rule, so without the stamp only the reader's own waiting rows carry (F3). */
export const sharedRegistration = (over: Partial<SharedRegistration> = {}): SharedRegistration => {
  const row: SharedRegistration = { ...registration({ id: 'dr_shared1', customer: 'Fourth Coffee', name: '', value: null }), registeredByName: 'Lena Ortiz' };
  delete row.updatedAt;
  return { ...row, ...over };
};

export const sharedOf = (over: Partial<SharedDeals> = {}): SharedDeals => ({
  partnerName: 'Litware Group', currency: 'EUR', timeZone: 'Europe/Berlin', now: '2026-11-27T09:30:00.000Z',
  partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller' }, { partnerId: 'p_ref001', partnerType: 'referral' }],
  deals: [sharedDeal()], registrations: [sharedRegistration()], flows: [], crm: null, ...over,
});

export const caseRow = (over: Partial<SharedCaseRow> = {}): SharedCaseRow => ({
  caseId: 'bc_lit0000001', partnerId: 'p_res001', partnerType: 'reseller', sharedAt: '2026-11-12T08:00:00.000Z', ...over,
});

/** The partner's side of a sample case, as `readSharedCase` answers it. */
export const caseView = (): PartnerCaseView => partnerSide(structuredClone(EXAMPLES.saas.case), 'Contoso');

export const summaryRow = (over: Partial<SentSummaryRow> = {}): SentSummaryRow => ({
  mapId: 'map_lit0000001', reviewId: 'rv_lit0000001', partnerId: 'p_res001', partnerType: 'reseller', heldOn: '2026-11-20',
  sentAt: '2026-11-21T09:00:00.000Z', ...over,
});

export const summaryView = (over: Partial<SummaryView> = {}): SummaryView => ({
  heldOn: '2026-11-20', horizon: 2, partnerName: 'Litware Group', partnerType: 'reseller', ourName: 'Contoso',
  done: [{ title: 'Sign the reseller terms', side: 'partner' }], notDone: [], commitments: [], blockers: [], nextReview: '2027-01-25',
  scorecard: null, category: null, currency: null, ...over,
});

/** A held review's deal line as a person at the partner reads it: open at Demo since 20 Nov 2026, moved from First call. */
export const reviewDealLine = (over: Partial<SharedReviewDealLine> = {}): SharedReviewDealLine => ({
  dealId: 'd_aaaaaa', customer: 'Northwind', name: 'Support plan', stage: 'demo', since: '2026-11-20', nextStep: 'Demo on Friday', ourOwner: 'Anna',
  partnerOwner: 'Lena Ortiz', change: { kind: 'moved', from: 'first_call' }, ...over,
});

/** Northwind and a new Wingtip open, Fourth Coffee won on 18 Nov 2026. */
export const reviewDealsOf = (over: Partial<SharedReviewDeals> = {}): SharedReviewDeals => ({
  open: [
    reviewDealLine(),
    reviewDealLine({ dealId: 'd_bbbbbb', customer: 'Wingtip', name: '', stage: 'registered', since: '2026-11-19', nextStep: '', ourOwner: '', partnerOwner: '', change: { kind: 'new' } }),
  ],
  closed: [
    reviewDealLine({ dealId: 'd_cccccc', customer: 'Fourth Coffee', name: '', stage: 'won', since: '2026-11-18', nextStep: '', partnerOwner: '', change: null }),
  ],
  ...over,
});
