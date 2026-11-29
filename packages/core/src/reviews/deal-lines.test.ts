import { describe, expect, it, vi } from 'vitest';
import type { Deal } from '../deals/types';
import { makeReview, makeReviewDeal } from '../maps/test-builders';
import { dealLineRows, keptDealLines, liveDealLines, previousKept } from './deal-lines';

const PARTNER = 'p_res001';
const FROM = '2026-08-15';

const deal = (id: string, over: Partial<Deal> = {}): Deal => ({
  id, partnerId: PARTNER, customer: `Customer ${id}`, customerWebsite: '', name: `Deal ${id}`, value: 1000, status: 'open', stage: 'registered',
  stageSince: '2026-10-01', closedOn: null, broughtBy: 'us', ourOwner: 'Ben Kim', partnerOwnerId: null, nextStep: '', lead: null, crmId: null, updatedAt: '2026-10-01T10:00:00.000Z',
  updatedBy: 'Ruth', ...over,
});

const input = (deals: Deal[], over: Partial<Parameters<typeof liveDealLines>[0]> = {}) => ({
  deals, partnerId: PARTNER, from: FROM, partnerOwners: {}, previous: [], ...over,
});

describe('liveDealLines', () => {
  it('lists the open lines in stage order, newest update first within a stage, none of another partner type', () => {
    const lines = liveDealLines(input([
      deal('d_old001', { stage: null, stageSince: null, updatedAt: '2026-09-01T10:00:00.000Z' }),
      deal('d_demo01', { stage: 'demo' }),
      deal('d_new001', { stage: 'registered', updatedAt: '2026-10-20T10:00:00.000Z' }),
      deal('d_other1', { partnerId: 'p_ref001', stage: 'registered' }),
    ]));
    expect(lines.open.map((l) => l.dealId)).toEqual(['d_new001', 'd_old001', 'd_demo01']);
    expect(lines.open[1]).toMatchObject({ stage: 'registered', since: null });
    expect(lines.open[2]).toMatchObject({ stage: 'demo', since: '2026-10-01' });
  });

  it('lists the deals won or lost since the horizon started, newest day first', () => {
    const lines = liveDealLines(input([
      deal('d_won001', { status: 'won', closedOn: '2026-10-01' }),
      deal('d_lost01', { status: 'lost', closedOn: '2026-09-20' }),
      deal('d_early1', { status: 'won', closedOn: '2026-07-01' }),
      deal('d_noday1', { status: 'won', closedOn: null }),
    ]));
    expect(lines.closed.map((l) => [l.dealId, l.stage, l.since, l.change])).toEqual([
      ['d_won001', 'won', '2026-10-01', null], ['d_lost01', 'lost', '2026-09-20', null],
    ]);
  });

  it('closed on the same day: by customer, in the same order on the server and in a browser of any language', () => {
    // A browser in Swedish, where Å comes after Z: a comparison that names no language takes the browser's.
    const compare = String.prototype.localeCompare;
    const swedish = vi.spyOn(String.prototype, 'localeCompare').mockImplementation(function (this: string, that, locales, options) {
      return compare.call(this, that, locales ?? 'sv', options);
    });
    try {
      const lines = liveDealLines(input([
        deal('d_zeta01', { customer: 'Zeta', status: 'won', closedOn: '2026-10-01' }),
        deal('d_angs01', { customer: 'Ångström', status: 'lost', closedOn: '2026-10-01' }),
      ]));
      expect(lines.closed.map((l) => l.customer)).toEqual(['Ångström', 'Zeta']);
    } finally {
      swedish.mockRestore();
    }
  });

  it('has no last day: a deal closed after the horizon’s last day is listed', () => {
    const lines = liveDealLines(input([deal('d_late01', { status: 'won', closedOn: '2026-11-20' })]));
    expect(lines.closed.map((l) => l.dealId)).toEqual(['d_late01']);
  });

  it('a line holds no value, and the partner’s owner is the People name, else empty', () => {
    const lines = liveDealLines(input([
      deal('d_with001', { stage: 'demo', partnerOwnerId: 'e_lena01', nextStep: 'Call on Friday' }),
      deal('d_gone001', { stage: 'demo', partnerOwnerId: 'e_gone01' }),
      deal('d_won001', { status: 'won', closedOn: '2026-10-01' }),
    ], { partnerOwners: { e_lena01: 'Lena Ortiz' } }));
    for (const line of [...lines.open, ...lines.closed]) {
      expect(Object.keys(line)).toEqual(['dealId', 'customer', 'name', 'stage', 'since', 'nextStep', 'ourOwner', 'partnerOwner', 'change']);
    }
    expect(lines.open.map((l) => l.partnerOwner)).toEqual(['Lena Ortiz', '']);
    expect(lines.open[0]).toMatchObject({ nextStep: 'Call on Friday', ourOwner: 'Ben Kim', customer: 'Customer d_with001', name: 'Deal d_with001' });
  });

  it('marks New and Moved from against the last review’s copy, and nothing without one', () => {
    const previous = [
      makeReviewDeal({ id: 'rd_a', dealId: 'd_a00001', stage: 'first_call' }),
      makeReviewDeal({ id: 'rd_b', dealId: 'd_b00001', stage: 'demo' }),
    ];
    const deals = [
      deal('d_a00001', { stage: 'demo' }), deal('d_b00001', { stage: 'demo' }), deal('d_c00001', { stage: 'negotiation' }),
      deal('d_won001', { status: 'won', closedOn: '2026-10-01' }),
    ];
    const marked = liveDealLines(input(deals, { previous }));
    expect(marked.open.map((l) => [l.dealId, l.change])).toEqual([
      ['d_a00001', { kind: 'moved', from: 'first_call' }], ['d_b00001', null], ['d_c00001', { kind: 'new' }],
    ]);
    expect(marked.closed.map((l) => l.change)).toEqual([null]);
    expect(liveDealLines(input(deals, { previous: [] })).open.map((l) => l.change)).toEqual([null, null, null]);
  });

  it('a reopened deal reads as moved from Won', () => {
    const previous = [makeReviewDeal({ dealId: 'd_a00001', stage: 'won', since: '2026-09-01' })];
    expect(liveDealLines(input([deal('d_a00001', { stage: 'demo' })], { previous })).open[0]!.change).toEqual({ kind: 'moved', from: 'won' });
  });

  it('a deal the last review listed as won is not listed again; one listed as lost and now won is', () => {
    const previous = [
      makeReviewDeal({ id: 'rd_w', dealId: 'd_won001', stage: 'won', since: '2026-10-01' }),
      makeReviewDeal({ id: 'rd_l', dealId: 'd_lost01', stage: 'lost', since: '2026-09-20' }),
    ];
    const lines = liveDealLines(input([
      deal('d_won001', { status: 'won', closedOn: '2026-10-01' }),
      deal('d_lost01', { status: 'won', closedOn: '2026-10-05' }),
      deal('d_new001', { status: 'lost', closedOn: '2026-10-06' }),
    ], { previous }));
    expect(lines.closed.map((l) => l.dealId)).toEqual(['d_new001', 'd_lost01']);
  });
});

describe('liveDealLines, a deal won again', () => {
  it('a deal the last review listed as won, then reopened and won again on a later day, is listed again', () => {
    const previous = [makeReviewDeal({ dealId: 'd_won001', stage: 'won', since: '2026-10-01' })];
    const lines = liveDealLines(input([
      deal('d_won001', { status: 'won', closedOn: '2026-11-03' }), deal('d_same001', { status: 'won', closedOn: '2026-10-01' }),
    ], { previous: [...previous, makeReviewDeal({ id: 'rd_s', dealId: 'd_same001', stage: 'won', since: '2026-10-01' })] }));
    expect(lines.closed.map((l) => [l.dealId, l.since])).toEqual([['d_won001', '2026-11-03']]);
  });
});

describe('keptDealLines', () => {
  it('keeps the file’s order and marks against the review before', () => {
    const kept = [
      makeReviewDeal({ id: 'rd_1', dealId: 'd_b00001', stage: 'negotiation' }),
      makeReviewDeal({ id: 'rd_2', dealId: 'd_a00001', stage: 'demo' }),
      makeReviewDeal({ id: 'rd_3', dealId: 'd_won001', stage: 'won', since: '2026-10-01' }),
      makeReviewDeal({ id: 'rd_4', dealId: 'd_c00001', stage: 'lost', since: '2026-09-01' }),
    ];
    const previous = [makeReviewDeal({ dealId: 'd_a00001', stage: 'first_call' })];
    const lines = keptDealLines(kept, previous);
    expect(lines.open.map((l) => [l.dealId, l.change])).toEqual([['d_b00001', { kind: 'new' }], ['d_a00001', { kind: 'moved', from: 'first_call' }]]);
    expect(lines.closed.map((l) => [l.dealId, l.change])).toEqual([['d_won001', null], ['d_c00001', null]]);
    expect(Object.keys(lines.open[0]!)).toEqual(['dealId', 'customer', 'name', 'stage', 'since', 'nextStep', 'ourOwner', 'partnerOwner', 'change']);
    expect(keptDealLines(kept, []).open.map((l) => l.change)).toEqual([null, null]);
  });
});

describe('dealLineRows', () => {
  it('gives the open lines, then the closed ones, with no change', () => {
    const lines = liveDealLines(input([
      deal('d_won001', { status: 'won', closedOn: '2026-10-01' }), deal('d_open01', { stage: 'demo' }),
    ], { previous: [makeReviewDeal({ dealId: 'd_zzz001' })] }));
    const rows = dealLineRows(lines);
    expect(rows.map((r) => r.dealId)).toEqual(['d_open01', 'd_won001']);
    for (const row of rows) expect(row).not.toHaveProperty('change');
    expect(rows[0]).toEqual({
      dealId: 'd_open01', customer: 'Customer d_open01', name: 'Deal d_open01', stage: 'demo', since: '2026-10-01', nextStep: '', ourOwner: 'Ben Kim', partnerOwner: '',
    });
  });
});

describe('previousKept', () => {
  const lines = (reviewId: string) => [makeReviewDeal({ id: `rd_${reviewId}`, reviewId, dealId: 'd_a00001' })];
  it('is the held review just below, in file order, and [] for the first', () => {
    const reviews = [
      makeReview({ id: 'rv_1', horizon: 1, state: 'held', heldOn: '2026-08-01' }),
      makeReview({ id: 'rv_2', horizon: 2, state: 'held', heldOn: '2026-11-01' }),
      makeReview({ id: 'rv_3', horizon: 3, state: 'prep' }),
    ];
    const reviewDeals = [...lines('rv_1'), ...lines('rv_2')];
    expect(previousKept({ reviews, reviewDeals }, { horizon: 3 }).map((l) => l.reviewId)).toEqual(['rv_2']);
    expect(previousKept({ reviews, reviewDeals }, { horizon: 2 }).map((l) => l.reviewId)).toEqual(['rv_1']);
    expect(previousKept({ reviews, reviewDeals }, { horizon: 1 })).toEqual([]);
  });
});
