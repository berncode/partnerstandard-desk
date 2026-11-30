// What the Overview's screen tests share: made-up partners, reviews and deals, and an Overview built from them as the
// command answers it (the numbers and checks from core, and the names of every partner and deal).
import type { OverviewRead } from '@partner-desk/commands';
import {
  overviewOf, type Deal, type DealBook, type MarketLink, type OverviewInput, type OverviewMarket, type OverviewPeriod, type OverviewProgram,
  type OverviewReview, type Partner, type PartnerAccount,
} from '@partner-desk/core';
import { anAccount, aPartner, makeReviewNumber, marketLink, sampleBook } from '@partner-desk/core/test-builders';

export const TODAY = '2026-11-28';

export interface Row { account: PartnerAccount; partner: Partner }
export const company = (id: string, name: string, over: Partial<Partner> = {}): Row => ({
  account: anAccount({ id: `a_${id}`, company: name, website: `https://${id}.example` }),
  partner: aPartner({ id: `p_${id}`, accountId: `a_${id}`, ...over }),
});
export const signed = (id: string, name: string, over: Partial<Partner> = {}) =>
  company(id, name, { stage: 'growth', step: null, signedDate: '2026-01-15', level: 'reg', ...over });
export const review = (partnerId: string, heldOn: string, over: Partial<OverviewReview> = {}): OverviewReview => ({
  mapId: `map_${partnerId}`, partnerId, reviewId: `rv_${partnerId}`, heldOn, numbers: [], hypothesisAnswers: [], currency: 'EUR', caseUnread: false, ...over,
});
export const won = (target: number, actual: number) => [makeReviewNumber({ id: 'rn_won', key: 'dealsWon', target, actual })];
export const billed = (target: number, actual: number) => [makeReviewNumber({ id: 'rn_bill', key: 'weBill', target, actual })];
export const deal = (id: string, partnerId: string, over: Partial<Deal> = {}): Deal => ({
  id, partnerId, customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: null, stageSince: null, closedOn: null,
  broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null, crmId: null, updatedAt: null, updatedBy: 'Lena Ortiz', ...over,
});
export const dealBook = (deals: Deal[], registrations: DealBook['registrations'] = []): DealBook => ({ companyId: 'co_abcdefghij', deals, registrations, dealFlows: [], crm: [] });

/** An Overview as the command answers it: the numbers and checks from core, and the names of every partner and deal. */
export function build({ rows = [], links = [], ...over }: { rows?: Row[]; links?: MarketLink[] } & Partial<OverviewInput> = {}): OverviewRead {
  const book = sampleBook({
    accounts: rows.map((r) => r.account), partners: rows.map((r) => r.partner), people: [], calls: [], qualifications: [], marketLinks: links,
  });
  const input: OverviewInput = {
    book, deals: null, dealsUnread: false, markets: [], programs: [], reviews: [], closedOn: {}, unreadMaps: 0, quiet: [], today: TODAY, period: 'quarter', crm: null, ...over,
  };
  return {
    overview: overviewOf(input),
    partners: Object.fromEntries(rows.map((r) => [r.partner.id, { accountId: r.account.id, company: r.account.company, partnerType: r.partner.partnerType }])),
    deals: Object.fromEntries((input.deals?.deals ?? []).map((d) => [d.id, { customer: d.customer, name: d.name, partnerId: d.partnerId, value: d.value }])),
    dealsCurrency: 'EUR',
    canRefresh: false,
  };
}

export const DACH: OverviewMarket = {
  marketId: 'm_1', displayName: 'DACH Reseller', hypotheses: [{ id: 'h_1', name: 'IT firms with a security practice', status: 'holds' }],
};
export const PROGRAM: OverviewProgram = {
  programId: 'pg_1', displayName: 'Reseller · DACH', name: 'DACH resellers', partnerType: 'reseller', levels: { reg: 'Registered', pref: 'Preferred', prefOn: true },
};
export const program = (programId: string, displayName: string, name: string, levels: OverviewProgram['levels'], partnerType: OverviewProgram['partnerType'] = 'reseller'): OverviewProgram =>
  ({ programId, displayName, name, partnerType, levels });

/**
 * Every check fires: six partners of DACH Reseller at Qualification and none signed (1); two reviews in the period say its
 * hypothesis doesn't hold (2); seven resellers of Reseller · DACH signed in January, two with a deal (3); four of their
 * reviews in the period with a deals won target, three below it (4).
 */
export function withChecks(period: OverviewPeriod = 'quarter', heldOn = '2026-10-15', quiet: string[] = []): OverviewRead {
  const reached = [1, 2, 3, 4, 5, 6].map((n) => company(`q${n}`, `Contoso ${n}`, { step: 'qualification' }));
  const doubters = [7, 8].map((n) => company(`h${n}`, `Fabrikam ${n}`));
  const sellers = [1, 2, 3, 4, 5, 6, 7].map((n) => signed(`s${n}`, `Litware ${n}`, { programId: 'pg_1' }));
  const links = [
    ...reached.map((r, i) => marketLink({ id: `l_q${i}`, partnerId: r.partner.id, marketId: 'm_1' })),
    ...doubters.map((r, i) => marketLink({ id: `l_h${i}`, partnerId: r.partner.id, marketId: 'm_1', hypothesisId: 'h_1' })),
  ];
  const doesntHold = { hypothesisAnswers: [{ hypothesisId: 'h_1', answer: 'doesnt_hold' as const }] };
  const reviews = [
    ...doubters.map((r) => review(r.partner.id, heldOn, doesntHold)),
    ...sellers.slice(0, 4).map((r, i) => review(r.partner.id, heldOn, { numbers: won(4, i === 0 ? 5 : 2) })),
  ];
  return build({
    rows: [...reached, ...doubters, ...sellers], links, markets: [DACH], programs: [PROGRAM], reviews, period, quiet,
    deals: dealBook([deal('d_1', 'p_s1'), deal('d_2', 'p_s2')]),
  });
}
