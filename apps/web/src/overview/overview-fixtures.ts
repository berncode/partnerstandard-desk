// What the Overview's screen tests share: made-up partners, reviews and deals, and an Overview built from them as the
// command answers it (the numbers and checks from core, and the names of every partner and deal).
import type { OverviewRead } from '@partner-desk/commands';
import {
  overviewOf, type CrmRow, type CrmTotal, type Deal, type DealBook, type MarketLink, type OverviewInput, type OverviewMarket, type OverviewPeriod,
  type OverviewProgram, type OverviewReview, type Partner, type PartnerAccount,
} from '@partner-desk/core';
import { anAccount, aPartner, makeReviewNumber, marketLink, sampleBook } from '@partner-desk/core/test-builders';
import type { OverviewClock, ReadTotals } from './crm-block';

export const TODAY = '2026-11-28';
/** The owner's time zone and the time of the page's read, as the loader gives them: 06:20 in Berlin on TODAY. */
export const CLOCK: OverviewClock = { timeZone: 'Europe/Berlin', now: '2026-11-28T05:20:00.000Z' };
/** A read of the CRM's totals that finds them fresh: what the Overview's tests pass when nothing is to read. */
export const noRead: ReadTotals = async () => ({ ok: true, read: false });
/** What the page gives the Overview besides its read. */
export const PAGE = { clock: CLOCK, readTotals: noRead };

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

/** HubSpot connected and matched, as the command gives it: its limit 15 minutes, the Overview read at `CLOCK.now`. */
export const HUBSPOT: NonNullable<OverviewInput['crm']> = { name: 'HubSpot', freshMs: 15 * 60_000, now: CLOCK.now, refused: false };
/** When the sample's totals were read: 06:12 in Berlin on TODAY, 8 minutes before the page. */
export const READ_AT = '2026-11-28T05:12:00.000Z';
/** This quarter on TODAY, as the totals rows name its won deals. */
export const QUARTER = 'won:2026-10-01:2026-11-28';

/** What one read of the CRM's totals keeps on the Deals file's CRM tab (Ruling 2): open today, undated, won per range. */
export function totalsRows(open: CrmTotal, undated: number, won: Record<string, CrmTotal>, readAt = READ_AT): CrmRow[] {
  const row = (n: number, crmId: string, desk: object): CrmRow => ({
    id: `cr_tot${String(n).padStart(3, '0')}`, kind: 'totals', crmId, crmName: '', desk: JSON.stringify(desk), updatedAt: readAt, updatedBy: 'From HubSpot',
  });
  return [row(1, 'open', open), row(2, 'undated', { deals: undated }), ...Object.entries(won).map(([key, total], i) => row(3 + i, key, total))];
}

/** `values.length` deals of Contoso and Fabrikam in turn, each in the CRM, with those values. */
const inCrm = (key: string, values: number[], over: Partial<Deal>): Deal[] =>
  values.map((value, i) => deal(`d_${key}${String(i + 1).padStart(2, '0')}`, i % 2 === 0 ? 'p_c' : 'p_f', { value, crmId: `c_${key}${i + 1}`, customer: `Customer ${key}${i + 1}`, ...over }));
const times = (n: number, value: number): number[] => Array.from({ length: n }, () => value);

/**
 * The design's sample (design "The Overview, with a CRM connected"): HubSpot's 65 won deals this quarter worth 1,100,000
 * and 140 open worth 3,200,000, read at 06:12; Desk's deals in HubSpot beside them, 12 won and 30 open brought by
 * partners, 5 and 11 by us, 3 and 4 not set yet. 3 of HubSpot's deals are in another currency, 3 won ones have no close
 * date. `crm` changes the connection (a later page, a refused key), `totals` the kept rows, `extra` adds deals.
 */
export function crmSample({ crm = {}, totals, extra = [], ...over }: {
  crm?: Partial<NonNullable<OverviewInput['crm']>>; totals?: CrmRow[]; extra?: Deal[];
} & Omit<Partial<OverviewInput>, 'crm' | 'deals'> = {}): OverviewRead {
  const won = { status: 'won' as const, closedOn: '2026-11-02' };
  const deals = [
    ...inCrm('wp', times(12, 20000), { ...won, broughtBy: 'partner' }),
    ...inCrm('wu', times(5, 18000), { ...won, broughtBy: 'us' }),
    ...inCrm('wn', [20000, 10000, 10000], { ...won, broughtBy: 'unset' }),
    ...inCrm('op', [...times(29, 20000), 30000], { broughtBy: 'partner' }),
    ...inCrm('ou', [...times(10, 13000), 20000], { broughtBy: 'us' }),
    ...inCrm('on', times(4, 15000), { broughtBy: 'unset' }),
    ...extra,
  ];
  const kept = totals ?? totalsRows({ deals: 140, value: 3200000, otherCurrency: 1 }, 3, { [QUARTER]: { deals: 65, value: 1100000, otherCurrency: 2 } });
  return build({
    rows: [signed('c', 'Contoso'), signed('f', 'Fabrikam')], deals: { ...dealBook(deals), crm: kept }, crm: { ...HUBSPOT, ...crm }, ...over,
  });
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
