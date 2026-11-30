import { describe, expect, it } from 'vitest';
import { anAccount, aPartner, marketLink, sampleBook } from '../test-builders';
import { makeReviewNumber } from '../maps/test-builders';
import type { CrmTotal } from '../crm/contract';
import { totalsQueryOf } from '../crm/totals';
import type { CrmRow } from '../deals/crm-rows';
import type { Deal } from '../deals/types';
import type { Registration } from '../deals/registrations';
import type { Partner, PartnerAccount } from '../partners/types';
import { marketCounts } from './market-counts';
import { overviewNumbers } from './numbers';
import type { OverviewInput, OverviewReview } from './types';

const TODAY = '2026-11-28';

/** Partner `n` of company `Company n`, so ids and names sort alike. */
function p(n: string, over: Partial<Partner> = {}): { account: PartnerAccount; partner: Partner } {
  return {
    account: anAccount({ id: `a_${n}`, company: `Company ${n}`, website: `https://c${n}.example` }),
    partner: aPartner({ id: `p_${n}`, accountId: `a_${n}`, ...over }),
  };
}
function bookOf(list: Array<ReturnType<typeof p>>, over: Record<string, unknown> = {}) {
  return sampleBook({ accounts: list.map((x) => x.account), partners: list.map((x) => x.partner), people: [], calls: [], qualifications: [], marketLinks: [], ...over });
}
function input(over: Partial<OverviewInput> = {}): OverviewInput {
  return {
    book: bookOf([]), deals: null, dealsUnread: false, markets: [], programs: [], reviews: [], closedOn: {}, unreadMaps: 0, quiet: [],
    today: TODAY, period: 'quarter', crm: null, ...over,
  };
}
function review(over: Partial<OverviewReview> = {}): OverviewReview {
  return {
    mapId: 'map_1', partnerId: 'p_1', reviewId: 'rv_1', heldOn: '2026-10-15', numbers: [], hypothesisAnswers: [], currency: 'EUR',
    caseUnread: false, ...over,
  };
}
const num = (key: 'dealsWon' | 'weBill' | 'partnerEarns', target: number | null, actual: number | null) =>
  makeReviewNumber({ key, target, actual });
function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: null, stageSince: null, closedOn: null,
    broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null, crmId: null, updatedAt: null, updatedBy: 'Sam', ...over,
  };
}
function registration(over: Partial<Registration> = {}): Registration {
  return {
    id: 'dr_aaaaaa', partnerId: 'p_1', registeredById: 'e_1', customer: 'Litware', customerWebsite: 'https://litware.example', name: '',
    value: null, workDone: '', registeredAt: '2026-11-01T09:00:00.000Z', registeredOn: '2026-11-01', answerBy: '2026-11-08T09:00:00.000Z',
    state: 'waiting', answeredOn: null, reason: null, note: '', protectedUntil: null, extendedOn: null, dealId: null,
    ...over,
  } as Registration;
}
const dealBook = (deals: Deal[], registrations: Registration[] = []) => ({ companyId: 'co_abcdefghij', deals, registrations, dealFlows: [], crm: [] });

describe('overviewNumbers: stages', () => {
  it('counts partners per step and stage, product partners too', () => {
    const list = [
      p('1'), p('2'), p('3', { step: 'qualification' }), p('4', { step: 'qualification', closed: 'not_a_fit' as never }),
      p('5', { partnerType: 'technology', stage: 'growth', step: null, signedDate: '2026-01-05' }),
    ];
    const n = overviewNumbers(input({ book: bookOf(list) }));
    expect(n.stages.steps.researched).toEqual(['p_1', 'p_2']);
    expect(n.stages.steps.qualification).toEqual(['p_3']);
    expect(n.stages.signedStages.growth).toEqual(['p_5']);
    expect(n.stages.signedStages.onboarding).toEqual([]);
  });

  it('counts a partner at the Exit stage before it is marked exited, and an exited one no more', () => {
    const list = [
      p('1', { stage: 'exit', step: null, signedDate: '2025-01-01' }),
      p('2', { stage: 'exit', step: null, signedDate: '2025-01-01', exitedDate: '2026-06-01' }),
    ];
    const n = overviewNumbers(input({ book: bookOf(list) }));
    expect(n.stages.signedStages.exit).toEqual(['p_1']);
    expect(Object.keys(n.stages.signedStages)).toEqual(['onboarding', 'growth', 'expansion', 'exit']);
  });

  it('counts signed, closed and exited in the period', () => {
    const list = [
      p('1', { stage: 'onboarding', step: null, signedDate: '2026-10-01' }),
      p('2', { stage: 'onboarding', step: null, signedDate: '2026-09-30' }),
      p('3', { closed: 'not_a_fit' as never }),
      p('4', { closed: 'not_a_fit' as never }),
      p('5', { stage: 'exit', step: null, signedDate: '2025-01-01', exitedDate: '2026-11-20' }),
    ];
    const n = overviewNumbers(input({ book: bookOf(list), closedOn: { p_3: '2026-11-02' } }));
    expect(n.stages.signed).toEqual(['p_1']);
    expect(n.stages.closed).toEqual(['p_3']);
    expect(n.stages.exited).toEqual(['p_5']);
  });

  it('orders ids by company name, then id', () => {
    const a = p('2'); a.account.company = 'Alpha';
    const b = p('1'); b.account.company = 'Zeta';
    const c = p('0'); c.account.company = 'Alpha';
    const n = overviewNumbers(input({ book: bookOf([b, a, c]) }));
    expect(n.stages.steps.researched).toEqual(['p_0', 'p_2', 'p_1']);
  });
});

describe('overviewNumbers: order of reviews and deals', () => {
  it('sorts by company name, then id, when one name begins with another', () => {
    const a = p('2'); a.account.company = 'Northwind';
    const b = p('1'); b.account.company = 'Northwind Traders';
    const book = bookOf([b, a]);
    const reviews = [review({ reviewId: 'rv_b', partnerId: 'p_1' }), review({ reviewId: 'rv_a', partnerId: 'p_2' })];
    const deals = dealBook([deal({ id: 'd_b', partnerId: 'p_1' }), deal({ id: 'd_a', partnerId: 'p_2' })]);
    const n = overviewNumbers(input({ book, reviews, deals }));
    expect(n.results.reviews.map((r) => r.reviewId)).toEqual(['rv_a', 'rv_b']);
    expect(n.deals!.open).toEqual(['d_a', 'd_b']);
  });
});

describe('overviewNumbers: markets', () => {
  it('counts each open market as its card does, and leaves an archived one out', () => {
    const book = bookOf([p('1'), p('2', { stage: 'growth', step: null, signedDate: '2026-01-01' })], {
      marketLinks: [
        marketLink({ id: 'l_1', partnerId: 'p_1', marketId: 'm_open' }), marketLink({ id: 'l_2', partnerId: 'p_2', marketId: 'm_open' }),
        marketLink({ id: 'l_3', partnerId: 'p_1', marketId: 'm_archived' }),
      ],
    });
    const n = overviewNumbers(input({ book, markets: [{ marketId: 'm_open', displayName: 'Austria', hypotheses: [] }] }));
    expect(n.markets).toHaveLength(1);
    expect(n.markets[0]!.counts).toEqual(marketCounts(book, 'm_open'));
    expect(n.markets[0]!.counts.signed).toBe(1);
  });
});

describe('overviewNumbers: programs', () => {
  const levels = { reg: 'Member', pref: 'Gold', prefOn: false };
  const program = { programId: 'pg_1', displayName: 'Reseller', name: 'Main', partnerType: 'reseller' as const, levels };
  const active = (n: string, over: Partial<Partner> = {}) => p(n, { stage: 'growth', step: null, signedDate: '2026-01-01', programId: 'pg_1', ...over });

  it("counts a program's levels with its own names, and leaves Preferred out when it is off", () => {
    const book = bookOf([active('1'), active('2', { level: 'reg' }), active('3', { level: 'pref' })]);
    const n = overviewNumbers(input({ book, programs: [program] }));
    expect(n.programs).toHaveLength(1);
    expect(n.programs[0]).toMatchObject({ programId: 'pg_1', reg: ['p_1', 'p_2'], pref: ['p_3'], levels });
  });

  it('keeps the row of a program whose file could not be read', () => {
    const book = bookOf([active('1')]);
    const n = overviewNumbers(input({ book, programs: [{ ...program, name: '', levels: null }] }));
    expect(n.programs[0]).toMatchObject({ reg: ['p_1'], levels: null });
    expect(n.unread.programs).toBe(1);
  });

  it('puts active partners of a program type with no program under No program, never OEM or Data partners', () => {
    const none = (n: string, type: Partner['partnerType']) => p(n, { partnerType: type, stage: 'growth', step: null, signedDate: '2026-01-01' });
    const book = bookOf([none('1', 'reseller'), none('2', 'oem'), none('3', 'data'), p('4')]);
    const n = overviewNumbers(input({ book }));
    const row = n.programs.find((r) => r.programId === null)!;
    expect([...row.reg, ...row.pref, ...row.signed90]).toEqual(['p_1', 'p_1']);
    expect(n.programs).toHaveLength(1);
  });

  it('counts an active technology partner with no program in the No program row', () => {
    const tech = p('1', { partnerType: 'technology', stage: 'growth', step: null, signedDate: '2026-01-01' });
    const n = overviewNumbers(input({ book: bookOf([tech]) }));
    const row = n.programs.find((r) => r.programId === null)!;
    expect(row.reg).toEqual(['p_1']);
  });

  it('counts a program id that names no program as No program', () => {
    const book = bookOf([active('1', { programId: 'pg_gone' })]);
    const n = overviewNumbers(input({ book, programs: [program] }));
    expect(n.programs.find((r) => r.programId === 'pg_1')!.reg).toEqual([]);
    expect(n.programs.find((r) => r.programId === null)!.reg).toEqual(['p_1']);
  });

  it('counts partners signed 90 days ago or more, and those with a deal or an accepted registration', () => {
    const book = bookOf([
      active('1', { signedDate: '2026-08-30' }), active('2', { signedDate: '2026-08-31' }), active('3', { signedDate: '2026-01-01' }),
      active('4', { signedDate: '2026-01-01' }), active('5', { signedDate: '2026-01-01' }),
    ]);
    const deals = dealBook([deal({ id: 'd_1', partnerId: 'p_1', status: 'lost', closedOn: '2026-10-01' })], [
      registration({ id: 'dr_1', partnerId: 'p_3', state: 'accepted' }), registration({ id: 'dr_2', partnerId: 'p_4', state: 'declined' }),
    ]);
    const n = overviewNumbers(input({ book, deals, programs: [program] }));
    expect(n.programs[0]!.signed90).toEqual(['p_1', 'p_3', 'p_4', 'p_5']);
    expect(n.programs[0]!.withDeal).toEqual(['p_1', 'p_3']);
  });
});

describe('overviewNumbers: results', () => {
  const book = bookOf([p('1'), p('2'), p('3')]);
  const r = (id: string, partner: string, over: Partial<OverviewReview> = {}) => review({ reviewId: id, partnerId: partner, ...over });

  it('adds the targets and actuals of reviews held in the period', () => {
    const reviews = [
      r('rv_1', 'p_1', { numbers: [num('dealsWon', 3, 2)] }),
      r('rv_2', 'p_2', { heldOn: '2026-09-30', numbers: [num('dealsWon', 10, 10)] }),
      r('rv_3', 'p_3', { numbers: [num('dealsWon', null, 4)] }),
    ];
    const n = overviewNumbers(input({ book, reviews }));
    expect(n.results.reviews.map((x) => x.reviewId)).toEqual(['rv_1', 'rv_3']);
    expect(n.results.lines).toEqual([{ key: 'dealsWon', currency: null, target: 3, actual: 2, reviews: [expect.objectContaining({ reviewId: 'rv_1' })] }]);
  });

  it('adds money up per currency', () => {
    const reviews = [
      r('rv_1', 'p_1', { currency: 'EUR', numbers: [num('dealsWon', 1, 1), num('weBill', 100, 80)] }),
      r('rv_2', 'p_2', { currency: 'USD', numbers: [num('dealsWon', 1, 1), num('weBill', 50, 60)] }),
      r('rv_3', 'p_3', { currency: null, numbers: [num('dealsWon', 1, 0), num('weBill', 5, 5)] }),
    ];
    const n = overviewNumbers(input({ book, reviews }));
    expect(n.results.lines.filter((l) => l.key === 'weBill').map((l) => [l.currency, l.target, l.actual])).toEqual([
      ['EUR', 100, 80], ['USD', 50, 60], [null, 5, 5],
    ]);
    const won = n.results.lines.filter((l) => l.key === 'dealsWon');
    expect(won).toHaveLength(1);
    expect(won[0]).toMatchObject({ currency: null, target: 3, actual: 2 });
    expect(won[0]!.reviews).toHaveLength(3);
  });

  it("leaves a review's money out when its case could not be read, and counts it", () => {
    const reviews = [r('rv_1', 'p_1', { caseUnread: true, currency: null, numbers: [num('dealsWon', 2, 1), num('weBill', 100, 90), num('partnerEarns', 10, 9)] })];
    const n = overviewNumbers(input({ book, reviews }));
    expect(n.results.lines.map((l) => l.key)).toEqual(['dealsWon']);
    expect(n.unread.cases).toBe(1);
  });

  it('counts the reviews that reached their target for deals won', () => {
    const reviews = [
      r('rv_1', 'p_1', { numbers: [num('dealsWon', 3, 3)] }), r('rv_2', 'p_2', { numbers: [num('dealsWon', 3, 1)] }),
      r('rv_3', 'p_3', { numbers: [num('dealsWon', 2, 5)] }),
    ];
    const n = overviewNumbers(input({ book, reviews }));
    expect(n.results.reached.reached.map((x) => x.reviewId)).toEqual(['rv_1', 'rv_3']);
    expect(n.results.reached.of.map((x) => x.reviewId)).toEqual(['rv_1', 'rv_2', 'rv_3']);
  });

  it('splits results by program only with two or more programs', () => {
    const b = bookOf([p('1', { programId: 'pg_1' }), p('2', { programId: 'pg_1' }), p('3', { programId: 'pg_2' })]);
    const programs = ['pg_1', 'pg_2'].map((id) => ({ programId: id, displayName: id, name: id, partnerType: 'reseller' as const, levels: null }));
    const one = [r('rv_1', 'p_1', { numbers: [num('dealsWon', 1, 1)] }), r('rv_2', 'p_2', { numbers: [num('dealsWon', 1, 1)] })];
    expect(overviewNumbers(input({ book: b, programs, reviews: one })).results.byProgram).toEqual([]);
    const two = [...one, r('rv_3', 'p_3', { numbers: [num('dealsWon', 2, 0)] })];
    const rows = overviewNumbers(input({ book: b, programs, reviews: two })).results.byProgram;
    expect(rows.map((x) => [x.programId, x.reviews.length])).toEqual([['pg_1', 2], ['pg_2', 1]]);
    expect(rows[1]!.lines[0]).toMatchObject({ target: 2, actual: 0 });
  });
});

describe('overviewNumbers: deals', () => {
  it('counts deals open, won and lost in the period, and waiting registrations', () => {
    const book = bookOf([p('1')]);
    const deals = dealBook([
      deal({ id: 'd_1', value: 100 }), deal({ id: 'd_2', value: null }),
      deal({ id: 'd_3', status: 'won', closedOn: '2026-11-01', value: 40 }), deal({ id: 'd_4', status: 'won', closedOn: '2026-09-01', value: 99 }),
      deal({ id: 'd_5', status: 'lost', closedOn: '2026-10-10', value: 7 }),
    ], [registration()]);
    const n = overviewNumbers(input({ book, deals }));
    expect(n.deals).toEqual({
      open: ['d_1', 'd_2'], openValue: 100, won: ['d_3'], wonValue: 40, lost: ['d_5'], lostValue: 7, waiting: 1,
      byStage: [{ stage: 'registered', ids: ['d_1', 'd_2'] }, { stage: 'first_call', ids: [] }, { stage: 'demo', ids: [] }, { stage: 'negotiation', ids: [] }],
    });
  });

  it('counts open deals per stage', () => {
    const book = bookOf([p('1'), p('2')]);
    const deals = dealBook([
      // Two at Demo: the newer change is Company 2's, yet the list keeps the Overview's order, by company name.
      deal({ id: 'd_1', partnerId: 'p_2', stage: 'demo', updatedAt: '2026-11-20T09:00:00.000Z' }),
      deal({ id: 'd_2', partnerId: 'p_1', stage: 'demo', updatedAt: '2026-11-01T09:00:00.000Z' }),
      // No stage (saved before deals had one): counted at Registered, as the board shows it.
      deal({ id: 'd_3', partnerId: 'p_1', stage: null }),
      // Won and lost deals keep their stage in the file, and count at none.
      deal({ id: 'd_4', status: 'won', closedOn: '2026-11-02', stage: 'negotiation' }),
      deal({ id: 'd_5', status: 'lost', closedOn: '2026-11-03', stage: 'first_call' }),
    ]);
    const n = overviewNumbers(input({ book, deals }));
    expect(n.deals!.byStage).toEqual([
      { stage: 'registered', ids: ['d_3'] }, { stage: 'first_call', ids: [] }, { stage: 'demo', ids: ['d_2', 'd_1'] }, { stage: 'negotiation', ids: [] },
    ]);
    expect(n.deals!.byStage.flatMap((s) => s.ids).sort()).toEqual(n.deals!.open.slice().sort());
  });

  it('answers null deals without a Deals file', () => {
    const n = overviewNumbers(input({ dealsUnread: true, unreadMaps: 2 }));
    expect(n.deals).toBeNull();
    expect(n.unread).toEqual({ maps: 2, markets: 0, programs: 0, cases: 0, deals: true });
  });
});

describe('overviewNumbers: the CRM’s numbers', () => {
  /** HubSpot, matched and active; read 8 minutes before `now`, its limit 15 minutes. */
  const CRM = { name: 'HubSpot', freshMs: 15 * 60 * 1000, now: '2026-11-28T06:20:00.000Z', refused: false };
  const READ_AT = '2026-11-28T06:12:00.000Z';
  /** This quarter on TODAY. */
  const QUARTER = 'won:2026-10-01:2026-11-28';
  const at = (n: number) => `cr_${String(n).padStart(6, '0')}`;
  const totalsRow = (n: number, crmId: string, desk: object, updatedAt = READ_AT): CrmRow => ({
    id: at(n), kind: 'totals', crmId, crmName: '', desk: JSON.stringify(desk), updatedAt, updatedBy: 'Desk Sync',
  });
  const problemRow = (n: number, crmId: string, desk: string): CrmRow => ({
    id: at(100 + n), kind: 'problem', crmId, crmName: 'Rollout', desk, updatedAt: READ_AT, updatedBy: 'Desk Sync',
  });
  /** What one read keeps: the open deals today, the undated ones, and the won deals of each range it read. */
  const kept = (open: CrmTotal, undated: number, won: Record<string, CrmTotal>, readAt = READ_AT): CrmRow[] => [
    totalsRow(1, 'open', open, readAt), totalsRow(2, 'undated', { deals: undated }, readAt),
    ...Object.entries(won).map(([key, total], i) => totalsRow(3 + i, key, total, readAt)),
  ];
  const crmBook = (deals: Deal[], crm: CrmRow[]) => ({ ...dealBook(deals), crm });
  const none = { deals: [], value: 0, share: null };
  /** No deal, beside a CRM value above 0: 0%. */
  const zero = { deals: [], value: 0, share: 0 };
  const book = bookOf([p('1'), p('2')]);

  it('splits the CRM’s won and open deals by who brought them', () => {
    const won = (id: string, partnerId: string, closedOn: string, over: Partial<Deal> = {}) =>
      deal({ id, partnerId, status: 'won', closedOn, crmId: `c_${id}`, ...over });
    const deals = crmBook([
      won('d_w1', 'p_2', '2026-11-01', { value: 200000 }),
      won('d_w2', 'p_1', '2026-10-15', { value: 40000 }),
      won('d_w3', 'p_1', '2026-10-20', { value: 90000, broughtBy: 'us' }),
      won('d_w4', 'p_1', '2026-11-02', { value: 40000, broughtBy: 'unset' }),
      // Before the quarter: in no line.
      won('d_w5', 'p_1', '2026-09-30', { value: 999 }),
      // No value (another currency): counted, adds nothing.
      won('d_w6', 'p_1', '2026-11-03', { value: null }),
      deal({ id: 'd_o1', partnerId: 'p_1', value: 610000, crmId: 'c_o1' }),
      deal({ id: 'd_o2', partnerId: 'p_2', value: 150000, broughtBy: 'us', crmId: 'c_o2' }),
      deal({ id: 'd_o3', partnerId: 'p_1', value: 60000, broughtBy: 'unset', crmId: 'c_o3' }),
      deal({ id: 'd_l1', partnerId: 'p_1', status: 'lost', closedOn: '2026-11-01', value: 1, crmId: 'c_l1' }),
    ], kept({ deals: 140, value: 3200000, otherCurrency: 1 }, 3, {
      [QUARTER]: { deals: 65, value: 1100000, otherCurrency: 2 }, 'won:2026-07-01:2026-09-30': { deals: 50, value: 900000, otherCurrency: 0 },
    }));
    const n = overviewNumbers(input({ book, deals, crm: CRM }));
    expect(n.crm).toEqual({
      name: 'HubSpot', readAt: READ_AT, stale: false, refused: false,
      won: {
        total: { deals: 65, value: 1100000, otherCurrency: 2 },
        partner: { deals: ['d_w2', 'd_w6', 'd_w1'], value: 240000, share: 240000 / 1100000 },
        us: { deals: ['d_w3'], value: 90000, share: 90000 / 1100000 },
        notSet: { deals: ['d_w4'], value: 40000, share: null },
      },
      open: {
        total: { deals: 140, value: 3200000, otherCurrency: 1 },
        partner: { deals: ['d_o1'], value: 610000, share: 610000 / 3200000 },
        us: { deals: ['d_o2'], value: 150000, share: 150000 / 3200000 },
        notSet: { deals: ['d_o3'], value: 60000, share: null },
      },
      otherCurrency: 3, undated: 3,
    });
    // The last quarter by its own range.
    const last = overviewNumbers(input({ book, deals, crm: CRM, period: 'last-quarter' })).crm!;
    expect(last.won.total).toEqual({ deals: 50, value: 900000, otherCurrency: 0 });
    expect(last.won.partner).toEqual({ deals: ['d_w5'], value: 999, share: 999 / 900000 });
    // The Deals block stays Desk's own numbers (Ruling 6).
    expect(n.deals!.won).toEqual(['d_w2', 'd_w3', 'd_w4', 'd_w6', 'd_w1']);
    // No CRM connected: no block.
    expect(overviewNumbers(input({ book, deals, crm: null })).crm).toBeNull();
  });

  it('counts a deal with a stage or close-date problem nowhere', () => {
    // HubSpot's Sales Pipeline is ticked; Renewals isn't, so its stages have no match and a deal there has a stage problem.
    const match: CrmRow[] = [
      { id: 'cr_stg001', kind: 'stage', crmId: 'default:appointment', crmName: 'Appointment', desk: 'registered', updatedAt: READ_AT, updatedBy: 'Ruth' },
      { id: 'cr_stg002', kind: 'stage', crmId: 'default:closedwon', crmName: 'Closed won', desk: 'won', updatedAt: READ_AT, updatedBy: 'Ruth' },
      { id: 'cr_pip001', kind: 'pipeline', crmId: 'default', crmName: 'Sales Pipeline', desk: 'new', updatedAt: READ_AT, updatedBy: 'Ruth' },
    ];
    const deals = crmBook([
      deal({ id: 'd_1', status: 'won', closedOn: '2026-11-20', value: 100, crmId: 'c_1' }),
      deal({ id: 'd_2', value: 200, crmId: 'c_2' }),
      deal({ id: 'd_3', value: null, crmId: 'c_3' }),
      deal({ id: 'd_4', value: 400, crmId: 'c_4' }),
      deal({ id: 'd_5', status: 'won', closedOn: '2026-11-21', value: 500, crmId: 'c_5' }),
    ], [
      ...match,
      problemRow(1, 'c_1', 'close_date'),
      problemRow(2, 'c_2', 'stage:renewals:open'),
      // Another currency, or a problem of another CRM deal: still counted.
      problemRow(3, 'c_3', 'currency:USD'),
      problemRow(4, 'c_other', 'close_date'),
      ...kept({ deals: 10, value: 1000, otherCurrency: 1 }, 1, { [QUARTER]: { deals: 5, value: 1000, otherCurrency: 0 } }),
    ]);
    const crm = overviewNumbers(input({ book, deals, crm: CRM })).crm!;
    expect(crm.won.partner).toEqual({ deals: ['d_5'], value: 500, share: 0.5 });
    expect(crm.open.partner).toEqual({ deals: ['d_3', 'd_4'], value: 400, share: 0.4 });
    // Nor does the CRM count Renewals' stages (Review Focus 3).
    expect(totalsQueryOf(deals, { today: TODAY, currency: 'EUR', ranges: [] })).toMatchObject({
      wonStages: ['default:closedwon'], openStages: ['default:appointment'],
    });
  });

  it('never shows another range’s totals: stale with no lines for the period', () => {
    const deals = [
      deal({ id: 'd_1', status: 'won', closedOn: '2026-11-20', value: 100, crmId: 'c_1' }), deal({ id: 'd_2', value: 200, crmId: 'c_2' }),
    ];
    // Read yesterday: its quarter ended yesterday, and today's isn't kept.
    const yesterday = '2026-11-27T06:12:00.000Z';
    const old = crmBook(deals, kept({ deals: 10, value: 1000, otherCurrency: 1 }, 2, {
      'won:2026-10-01:2026-11-27': { deals: 5, value: 1000, otherCurrency: 1 }, 'won:2026-07-01:2026-09-30': { deals: 4, value: 800, otherCurrency: 0 },
    }, yesterday));
    const empty = { total: null, partner: none, us: none, notSet: none };
    expect(overviewNumbers(input({ book, deals: old, crm: CRM })).crm).toEqual({
      name: 'HubSpot', readAt: yesterday, stale: true, refused: false, won: empty, open: empty, otherCurrency: 0, undated: null,
    });
    // The last quarter is kept: shown, stale since read too long ago.
    const last = overviewNumbers(input({ book, deals: old, crm: CRM, period: 'last-quarter' })).crm!;
    expect(last).toMatchObject({ readAt: yesterday, stale: true, won: { total: { deals: 4, value: 800, otherCurrency: 0 } }, undated: 2 });
    expect(last.open.partner).toEqual({ deals: ['d_2'], value: 200, share: 0.2 });
    // Never read: stale, with nothing.
    expect(overviewNumbers(input({ book, deals: crmBook(deals, []), crm: CRM })).crm).toEqual({
      name: 'HubSpot', readAt: null, stale: true, refused: false, won: empty, open: empty, otherCurrency: 0, undated: null,
    });
    // Fresh up to the CRM's limit, stale past it; Twenty's limit 0 is stale at once.
    const today = crmBook(deals, kept({ deals: 10, value: 1000, otherCurrency: 0 }, 0, { [QUARTER]: { deals: 5, value: 1000, otherCurrency: 0 } }));
    expect(overviewNumbers(input({ book, deals: today, crm: { ...CRM, now: '2026-11-28T06:27:00.000Z' } })).crm!.stale).toBe(false);
    expect(overviewNumbers(input({ book, deals: today, crm: { ...CRM, now: '2026-11-28T06:27:00.001Z' } })).crm!.stale).toBe(true);
    expect(overviewNumbers(input({ book, deals: today, crm: { name: 'Twenty', freshMs: 0, now: '2026-11-28T06:12:00.001Z', refused: false } })).crm!.stale).toBe(true);
  });

  it('keeps the kept totals beside a refused key, and says the key was refused (Ruling R)', () => {
    const deals = crmBook([deal({ id: 'd_1', value: 200, crmId: 'c_1' })], kept({ deals: 10, value: 1000, otherCurrency: 0 }, 0, {
      [QUARTER]: { deals: 5, value: 1000, otherCurrency: 0 },
    }));
    const n = overviewNumbers(input({ book, deals, crm: { ...CRM, refused: true } })).crm!;
    expect(n).toMatchObject({ name: 'HubSpot', refused: true, readAt: READ_AT, stale: false, won: { total: { deals: 5, value: 1000, otherCurrency: 0 } } });
    expect(n.open.partner).toEqual({ deals: ['d_1'], value: 200, share: 0.2 });
    // Nothing kept yet: the block still says the key was refused.
    expect(overviewNumbers(input({ book, deals: crmBook([], []), crm: { ...CRM, refused: true } })).crm).toMatchObject({ refused: true, readAt: null, stale: true });
  });

  it('under 1% is a ratio above 0 and below 0.01; no share when the CRM’s value is 0', () => {
    const deals = crmBook([
      deal({ id: 'd_1', status: 'won', closedOn: '2026-11-20', value: 5000, crmId: 'c_1' }),
      deal({ id: 'd_2', value: null, crmId: 'c_2' }), deal({ id: 'd_3', value: 0, broughtBy: 'us', crmId: 'c_3' }),
    ], kept({ deals: 3, value: 0, otherCurrency: 3 }, 0, { [QUARTER]: { deals: 120, value: 1000000, otherCurrency: 0 } }));
    const crm = overviewNumbers(input({ book, deals, crm: CRM })).crm!;
    expect(crm.won.partner.share).toBe(5000 / 1000000);
    expect(crm.won.partner.share).toBeGreaterThan(0);
    expect(crm.won.partner.share).toBeLessThan(0.01);
    expect(crm.won.us).toEqual(zero);
    expect(crm.open.partner).toEqual({ deals: ['d_2'], value: 0, share: null });
    expect(crm.open.us).toEqual({ deals: ['d_3'], value: 0, share: null });
  });

  it('leaves out a deal the CRM doesn’t hold', () => {
    const deals = crmBook([
      deal({ id: 'd_1', status: 'won', closedOn: '2026-11-20', value: 100 }), deal({ id: 'd_2', value: 200, broughtBy: 'us' }),
      deal({ id: 'd_3', status: 'won', closedOn: '2026-11-20', value: 300, crmId: 'c_3' }),
    ], kept({ deals: 10, value: 1000, otherCurrency: 0 }, 0, { [QUARTER]: { deals: 5, value: 1000, otherCurrency: 0 } }));
    const crm = overviewNumbers(input({ book, deals, crm: CRM })).crm!;
    expect(crm.won).toEqual({ total: { deals: 5, value: 1000, otherCurrency: 0 }, partner: { deals: ['d_3'], value: 300, share: 0.3 }, us: zero, notSet: none });
    expect(crm.open).toEqual({ total: { deals: 10, value: 1000, otherCurrency: 0 }, partner: zero, us: zero, notSet: none });
  });
});
