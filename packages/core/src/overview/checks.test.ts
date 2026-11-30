import { describe, expect, it } from 'vitest';
import { anAccount, aPartner, marketLink, sampleBook } from '../test-builders';
import { makeReviewNumber } from '../maps/test-builders';
import type { Deal } from '../deals/types';
import type { Partner } from '../partners/types';
import { CHECK_LIMITS, overviewChecks } from './checks';
import { overviewOf } from './index';
import { overviewNumbers } from './numbers';
import type { OverviewInput, OverviewMarket, OverviewProgram, OverviewReview } from './types';

const TODAY = '2026-11-28';

function p(n: number, over: Partial<Partner> = {}) {
  return { account: anAccount({ id: `a_${n}`, company: `Company ${n}`, website: `https://c${n}.example` }), partner: aPartner({ id: `p_${n}`, accountId: `a_${n}`, ...over }) };
}
function input(partners: Array<ReturnType<typeof p>>, over: Partial<OverviewInput> = {}, links: Array<[number, string] | [number, string, string | null]> = []): OverviewInput {
  return {
    book: sampleBook({
      accounts: partners.map((x) => x.account), partners: partners.map((x) => x.partner), people: [], calls: [], qualifications: [],
      marketLinks: links.map(([n, marketId, hypothesisId], i) => marketLink({ id: `ml_${i}`, partnerId: `p_${n}`, marketId, hypothesisId: hypothesisId ?? null })),
    }),
    deals: null, dealsUnread: false, markets: [], programs: [], reviews: [], closedOn: {}, unreadMaps: 0, quiet: [], today: TODAY, period: 'quarter', crm: null, ...over,
  };
}
const market = (id: string, hyp: OverviewMarket['hypotheses'] = null): OverviewMarket => ({ marketId: id, displayName: id.toUpperCase(), hypotheses: hyp });
const program = (id: string, partnerType: OverviewProgram['partnerType'] = 'reseller'): OverviewProgram => ({
  programId: id, displayName: id, name: id, partnerType, levels: { reg: 'Registered', pref: 'Preferred', prefOn: true },
});
function review(n: number, i: number, over: Partial<OverviewReview> = {}): OverviewReview {
  return { mapId: `map_${n}`, partnerId: `p_${n}`, reviewId: `rv_${n}_${i}`, heldOn: '2026-10-15', numbers: [], hypothesisAnswers: [], currency: 'EUR', caseUnread: false, ...over };
}
const won = (target: number | null, actual: number | null) => [makeReviewNumber({ key: 'dealsWon', target, actual })];
const deal = (partnerId: string): Deal => ({
  id: `d_${partnerId}`, partnerId, customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: null, stageSince: null, closedOn: null,
  broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null, crmId: null, updatedAt: null, updatedBy: 'Sam',
});
const dealBook = (deals: Deal[]) => ({ companyId: 'co_abcdefghij', deals, registrations: [], dealFlows: [], crm: [] });
const run = (i: OverviewInput) => overviewChecks(i, overviewNumbers(i));
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('check 5: partners with no activity', () => {
  const two = [p(1), p(2)];
  it('fires after the four for the partner ids it is given', () => {
    const i = input([...two, ...range(3, 7).map((n) => p(n, { step: 'qualification' }))], { markets: [market('m_1')], quiet: ['p_1', 'p_2'] },
      range(3, 7).map((n) => [n, 'm_1'] as [number, string]));
    expect(run(i).map((c) => c.kind)).toEqual(['marketNoSigned', 'noActivity']);
    expect(run(i)[1]).toEqual({ kind: 'noActivity', partners: ['p_1', 'p_2'] });
  });
  it('fires with no market or program', () => {
    expect(run(input(two, { quiet: ['p_1', 'p_2'] }))).toEqual([{ kind: 'noActivity', partners: ['p_1', 'p_2'] }]);
  });
  it('does not fire for an empty list', () => {
    expect(run(input(two, { quiet: [] }))).toEqual([]);
  });
});

describe('check 1: a market where none signed', () => {
  const reached = (n: number, over: Partial<Partner> = {}) => range(1, n).map((i) => p(i, { step: 'qualification', ...over }));
  const links = (n: number): Array<[number, string]> => range(1, n).map((i) => [i, 'm_1']);

  it('fires for 5 partners at Qualification or later, open or closed', () => {
    const list = [...range(1, 3).map((i) => p(i, { step: 'qualification' })), p(4, { step: 'map' }), p(5, { step: 'qualification', closed: 'no' })];
    expect(run(input(list, { markets: [market('m_1')] }, links(5)))).toEqual([
      { kind: 'marketNoSigned', marketId: 'm_1', reached: ['p_1', 'p_2', 'p_3', 'p_4', 'p_5'] },
    ]);
    expect(CHECK_LIMITS.marketReached).toBe(5);
  });
  it('does not fire for 4', () => {
    expect(run(input(reached(4), { markets: [market('m_1')] }, links(4)))).toEqual([]);
  });
  it('does not fire when one partner, even an exited one, signed', () => {
    const list = [...reached(4), p(5, { step: 'qualification', signedDate: '2026-01-05', exitedDate: '2026-06-01' })];
    expect(run(input(list, { markets: [market('m_1')] }, links(5)))).toEqual([]);
  });
  it('does not count a partner at a Discovery call', () => {
    const list = [...reached(4), p(5, { step: 'discovery_call' })];
    expect(run(input(list, { markets: [market('m_1')] }, links(5)))).toEqual([]);
  });
});

describe('check 2: reviews say a hypothesis does not hold', () => {
  const hyp = (status: 'draft' | 'holds' | 'dropped' = 'holds') => [{ id: 'h_1', name: 'IT firms with a security practice', status }];
  const list = [p(1), p(2)];
  const links: Array<[number, string, string]> = [[1, 'm_1', 'h_1'], [2, 'm_1', 'h_1']];
  const no = { hypothesisAnswers: [{ hypothesisId: 'h_1', answer: 'doesnt_hold' as const }] };
  const two = [review(1, 1, no), review(2, 1, no)];

  it('fires for 2 reviews in the period', () => {
    const i = input(list, { markets: [market('m_1', hyp())], reviews: two }, links);
    expect(run(i)).toEqual([{
      kind: 'hypothesisDoesntHold', marketId: 'm_1', hypothesisId: 'h_1', hypothesisName: 'IT firms with a security practice',
      reviews: [
        { mapId: 'map_1', reviewId: 'rv_1_1', partnerId: 'p_1', heldOn: '2026-10-15' },
        { mapId: 'map_2', reviewId: 'rv_2_1', partnerId: 'p_2', heldOn: '2026-10-15' },
      ],
    }]);
  });
  it('does not fire for one review, a dropped hypothesis, or one review before the period', () => {
    expect(run(input(list, { markets: [market('m_1', hyp())], reviews: [two[0]!] }, links))).toEqual([]);
    expect(run(input(list, { markets: [market('m_1', hyp('dropped'))], reviews: two }, links))).toEqual([]);
    expect(run(input(list, { markets: [market('m_1', hyp())], reviews: [two[0]!, review(2, 1, { ...no, heldOn: '2026-06-15' })] }, links))).toEqual([]);
  });
  it('does not fire for a market file that could not be read', () => {
    expect(run(input(list, { markets: [market('m_1', null)], reviews: two }, links))).toEqual([]);
  });
  it('lists its reviews by company name, whatever order they were read in', () => {
    const [c] = run(input(list, { markets: [market('m_1', hyp())], reviews: [two[1]!, two[0]!] }, links));
    expect((c as { reviews: Array<{ partnerId: string }> }).reviews.map((r) => r.partnerId)).toEqual(['p_1', 'p_2']);
  });
});

describe('check 3: signed partners do not start selling', () => {
  const signed = (n: number) => p(n, { stage: 'growth', step: null, signedDate: '2026-01-05', programId: 'pg_1' });
  const make = (total: number, withDeal: number, over: Partial<OverviewInput> = {}, type: OverviewProgram['partnerType'] = 'reseller') =>
    input(range(1, total).map(signed), {
      programs: [program('pg_1', type)], deals: dealBook(range(1, withDeal).map((i) => deal(`p_${i}`))), ...over,
    });

  it('fires for 2 of 7 with a deal', () => {
    expect(run(make(7, 2))).toEqual([{
      kind: 'signedNoDeal', programId: 'pg_1', signed90: range(1, 7).map((i) => `p_${i}`), withDeal: ['p_1', 'p_2'],
    }]);
    expect(CHECK_LIMITS.activationDays).toBe(90);
  });
  it('does not fire for exactly half', () => {
    expect(run(make(8, 4))).toEqual([]);
  });
  it('skips an affiliate program', () => {
    const i = make(3, 0, { deals: dealBook([deal('p_other')]) }, 'affiliate');
    expect(run(i)).toEqual([]);
  });
  it('skips a technology program and an integration program', () => {
    for (const type of ['technology', 'integration'] as const) {
      const i = make(7, 2, { deals: dealBook([deal('p_1'), deal('p_2')]) }, type);
      expect(run(i)).toEqual([]);
    }
  });
  it('does not run without a deal in the company, or without a readable Deals file', () => {
    expect(run(make(7, 0, { deals: dealBook([]) }))).toEqual([]);
    expect(run(make(7, 0, { deals: null }))).toEqual([]);
    expect(run(make(7, 2, { dealsUnread: true }))).toEqual([]);
  });
});

describe('check 4: results fall short of the target', () => {
  const mk = (pairs: Array<[number | null, number | null]>, over: Partial<OverviewInput> = {}) => {
    const list = pairs.map((_, i) => p(i + 1, { programId: 'pg_1' }));
    const reviews = pairs.map(([t, a], i) => review(i + 1, 1, { numbers: won(t, a) }));
    return input(list, { programs: [program('pg_1')], reviews, ...over });
  };
  it('fires for 3 of 4 below', () => {
    const [c] = run(mk([[5, 1], [5, 2], [5, 3], [5, 5]]));
    expect(c).toMatchObject({ kind: 'belowTarget', programId: 'pg_1' });
    expect((c as { below: unknown[] }).below).toHaveLength(3);
    expect((c as { of: unknown[] }).of).toHaveLength(4);
  });
  it('fires for 2 of 3 below, not for 1 of 3 or 2 of 2', () => {
    expect(run(mk([[5, 1], [5, 2], [5, 6]]))).toHaveLength(1);
    expect(run(mk([[5, 1], [5, 6], [5, 7]]))).toEqual([]);
    expect(run(mk([[5, 1], [5, 2]]))).toEqual([]);
  });
  it('does not fire at exactly half below', () => {
    expect(run(mk([[5, 1], [5, 2], [5, 6], [5, 7]]))).toEqual([]);
  });
  it('counts a review with a target but no actual in "of", not in "below"', () => {
    expect(run(mk([[5, 1], [5, 2], [5, 5], [5, null]]))).toEqual([]);
    const [c] = run(mk([[5, 1], [5, 2], [5, 3], [5, null]]));
    expect((c as { below: unknown[] }).below).toHaveLength(3);
    expect((c as { of: unknown[] }).of).toHaveLength(4);
  });
  it('leaves out a review with no target', () => {
    expect(run(mk([[5, 1], [5, 2], [null, 0]]))).toEqual([]);
  });
});

describe('never fires from a file it could not read', () => {
  it('check 4 counts only the reviews read: one under its limit, with a MAP not read, does not fire', () => {
    const below = CHECK_LIMITS.targetReviews - 1;
    const list = range(1, below + 1).map((i) => p(i, { programId: 'pg_1' }));
    const reviews = range(1, below).map((i) => review(i, 1, { numbers: won(5, 1) }));
    expect(run(input(list, { programs: [program('pg_1')], reviews, unreadMaps: 1 }))).toEqual([]);
    // The same reviews and one more read: it fires, so the MAP not read is what keeps it quiet.
    const read = [...reviews, review(below + 1, 1, { numbers: won(5, 1) })];
    expect(run(input(list, { programs: [program('pg_1')], reviews: read }))).toEqual([expect.objectContaining({ kind: 'belowTarget' })]);
  });
});

describe('order and join', () => {
  it('orders the checks 1 to 4, then by the page\'s order of markets and programs', () => {
    const no = { hypothesisAnswers: [{ hypothesisId: 'h_1', answer: 'doesnt_hold' as const }] };
    const hyp = [{ id: 'h_1', name: 'H', status: 'holds' as const }];
    const list = [
      ...range(1, 5).map((i) => p(i, { step: 'qualification' })),
      ...range(6, 12).map((i) => p(i, { stage: 'growth', step: null, signedDate: '2026-01-05', programId: i < 9 ? 'pg_b' : 'pg_a' })),
    ];
    const links: Array<[number, string, string | null]> = [
      ...range(1, 5).map((i): [number, string, string | null] => [i, 'm_b', 'h_1']),
      ...range(1, 5).map((i): [number, string, string | null] => [i, 'm_a', 'h_1']),
    ];
    const i = input(list, {
      markets: [market('m_b', hyp), market('m_a', hyp)], programs: [program('pg_b'), program('pg_a')],
      deals: dealBook([deal('p_6')]),
      reviews: [review(1, 1, no), review(2, 1, no), ...range(6, 8).map((n) => review(n, 1, { numbers: won(5, 1) })), ...range(9, 11).map((n) => review(n, 1, { numbers: won(5, 1) }))],
    }, links);
    const kinds = run(i).map((c) => `${c.kind}:${'marketId' in c ? c.marketId : 'programId' in c ? c.programId : ''}`);
    expect(kinds).toEqual([
      'marketNoSigned:m_b', 'marketNoSigned:m_a', 'hypothesisDoesntHold:m_b', 'hypothesisDoesntHold:m_a', 'signedNoDeal:pg_b', 'signedNoDeal:pg_a',
      'belowTarget:pg_b', 'belowTarget:pg_a',
    ]);
  });
  it('overviewOf joins the numbers and the checks', () => {
    const i = input(range(1, 5).map((n) => p(n, { step: 'map' })), { markets: [market('m_1')] }, range(1, 5).map((n): [number, string, string | null] => [n, 'm_1', null]));
    expect(overviewOf(i)).toEqual({ ...overviewNumbers(i), checks: overviewChecks(i, overviewNumbers(i)) });
    expect(overviewOf(i).checks).toHaveLength(1);
  });
  it('keeps the lookups the numbers and the checks share inside the folder', async () => {
    const index = await import('./index');
    expect(Object.keys(index)).not.toContain('dealsWonOf');
    expect(Object.keys(index)).not.toContain('programOfReview');
  });
});
