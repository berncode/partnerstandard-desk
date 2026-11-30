import { describe, expect, it } from 'vitest';
import type { CrmRow } from '../deals/crm-rows';
import type { DealBook } from '../deals/types';
import { periodRange } from '../overview/period';
import type { CrmTotals } from './contract';
import { CRM_TOTALS_FRESH_MS, keptTotalsOf, rangeKey, totalsFresh, totalsQueryOf, totalsRowsOf } from './totals';

const TODAY = '2026-11-30';
const READ = '2026-11-30T06:12:00.000Z';
const RANGES = [periodRange('quarter', TODAY), periodRange('last-quarter', TODAY), periodRange('last-12-months', TODAY)];

const row = (id: string, kind: CrmRow['kind'], crmId: string, desk: string, updatedAt: string | null = READ): CrmRow => ({
  id, kind, crmId, crmName: '', desk, updatedAt, updatedBy: 'Desk Sync',
});
const book = (...crm: CrmRow[]): DealBook => ({ companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm });

describe('rangeKey', () => {
  it('names a range by its first and last day', () => {
    expect(rangeKey(periodRange('quarter', TODAY))).toBe('won:2026-10-01:2026-11-30');
    expect(RANGES.map(rangeKey)).toEqual(['won:2026-10-01:2026-11-30', 'won:2026-07-01:2026-09-30', 'won:2025-12-01:2026-11-30']);
  });
});

describe('totalsQueryOf', () => {
  it('asks for the ticked pipelines’ won and open stages only', () => {
    // HubSpot: the Sales Pipeline (default) is ticked, Renewals isn't. A lost stage counts in neither.
    const hubspot = book(
      row('cr_stg001', 'stage', 'default:appointment', 'registered'),
      row('cr_stg002', 'stage', 'default:contract', 'negotiation'),
      row('cr_stg003', 'stage', 'default:closedwon', 'won'),
      row('cr_stg004', 'stage', 'default:closedlost', 'lost'),
      row('cr_stg005', 'stage', 'renewals:open', 'demo'),
      row('cr_stg006', 'stage', 'renewals:won', 'won'),
      row('cr_pip001', 'pipeline', 'default', 'new'),
      row('cr_pip002', 'pipeline', 'renewals', ''),
    );
    expect(totalsQueryOf(hubspot, { today: TODAY, currency: 'EUR', ranges: RANGES })).toEqual({
      wonStages: ['default:closedwon'],
      openStages: ['default:appointment', 'default:contract'],
      ranges: [
        { key: 'won:2026-10-01:2026-11-30', from: '2026-10-01', to: '2026-11-30' },
        { key: 'won:2026-07-01:2026-09-30', from: '2026-07-01', to: '2026-09-30' },
        { key: 'won:2025-12-01:2026-11-30', from: '2025-12-01', to: '2026-11-30' },
      ],
      today: TODAY,
      currency: 'EUR',
    });
    // Both ticked: both pipelines' stages.
    const both = book(...hubspot.crm.filter((r) => r.id !== 'cr_pip002'), row('cr_pip002', 'pipeline', 'renewals', 'partners'));
    expect(totalsQueryOf(both, { today: TODAY, currency: 'EUR', ranges: [] })).toMatchObject({
      wonStages: ['default:closedwon', 'renewals:won'], openStages: ['default:appointment', 'default:contract', 'renewals:open'], ranges: [],
    });
    // Twenty has no pipelines: every matched stage. A stage row naming no Desk stage counts nowhere.
    const twenty = book(
      row('cr_stg001', 'stage', 'NEW', 'registered'), row('cr_stg002', 'stage', 'SCREENING', 'first_call'), row('cr_stg003', 'stage', 'MEETING', 'demo'),
      row('cr_stg004', 'stage', 'PROPOSAL', 'negotiation'), row('cr_stg005', 'stage', 'CUSTOMER', 'won'), row('cr_stg006', 'stage', 'LOST', 'lost'),
      row('cr_stg007', 'stage', 'ODD', 'colour'),
    );
    expect(totalsQueryOf(twenty, { today: TODAY, currency: 'USD', ranges: [RANGES[0]!] })).toEqual({
      wonStages: ['CUSTOMER'], openStages: ['NEW', 'SCREENING', 'MEETING', 'PROPOSAL'],
      ranges: [{ key: 'won:2026-10-01:2026-11-30', from: '2026-10-01', to: '2026-11-30' }], today: TODAY, currency: 'USD',
    });
  });
});

describe('the totals rows', () => {
  const query = totalsQueryOf(book(), { today: TODAY, currency: 'EUR', ranges: RANGES });
  const totals: CrmTotals = {
    won: {
      'won:2026-10-01:2026-11-30': { deals: 65, value: 1100000, otherCurrency: 2 },
      'won:2026-07-01:2026-09-30': { deals: 50, value: 900000.5, otherCurrency: 0 },
      'won:2025-12-01:2026-11-30': { deals: 240, value: 4000000, otherCurrency: 3 },
    },
    open: { deals: 140, value: 3200000, otherCurrency: 1 },
    undated: 4,
  };

  it('writes open, undated and each range as one row, its numbers as JSON', () => {
    expect(totalsRowsOf(totals, query)).toEqual([
      { crmId: 'open', crmName: '', desk: '{"deals":140,"value":3200000,"otherCurrency":1}' },
      { crmId: 'undated', crmName: '', desk: '{"deals":4}' },
      { crmId: 'won:2026-10-01:2026-11-30', crmName: '', desk: '{"deals":65,"value":1100000,"otherCurrency":2}' },
      { crmId: 'won:2026-07-01:2026-09-30', crmName: '', desk: '{"deals":50,"value":900000.5,"otherCurrency":0}' },
      { crmId: 'won:2025-12-01:2026-11-30', crmName: '', desk: '{"deals":240,"value":4000000,"otherCurrency":3}' },
    ]);
  });

  it('reads kept totals and ignores a row it can’t read', () => {
    const written = totalsRowsOf(totals, query).map((r, i) => row(`cr_tot00${i}`, 'totals', r.crmId, r.desk));
    expect(keptTotalsOf(book(...written))).toEqual({ readAt: READ, won: totals.won, open: totals.open, undated: 4 });

    const broken = book(
      row('cr_tot001', 'totals', 'open', '{"deals":140,"value":3200000,"otherCurrency":1}'),
      // JSON that doesn't parse, or isn't the numbers: left out, and its time with it.
      row('cr_tot002', 'totals', 'undated', '{"deals":', '2026-11-01T00:00:00.000Z'),
      row('cr_tot003', 'totals', 'won:2026-10-01:2026-11-30', '{"deals":"many","value":1,"otherCurrency":0}', '2026-11-01T00:00:00.000Z'),
      row('cr_tot004', 'totals', 'won:2026-07-01:2026-09-30', '{"deals":50,"value":900000.5,"otherCurrency":0}'),
      row('cr_tot005', 'totals', 'won:2026-07-01', '{"deals":1,"value":1,"otherCurrency":0}', '2026-11-01T00:00:00.000Z'),
      row('cr_tot006', 'totals', 'closed', '{"deals":1}', '2026-11-01T00:00:00.000Z'),
      // Rows of another kind are no totals.
      row('cr_stg001', 'stage', 'open', 'registered', '2026-10-01T00:00:00.000Z'),
    );
    expect(keptTotalsOf(broken)).toEqual({
      readAt: READ, won: { 'won:2026-07-01:2026-09-30': { deals: 50, value: 900000.5, otherCurrency: 0 } },
      open: { deals: 140, value: 3200000, otherCurrency: 1 }, undated: null,
    });
    expect(keptTotalsOf(book())).toEqual({ readAt: null, won: {}, open: null, undated: null });
  });

  it('[builder’s call] dates kept totals by their oldest row', () => {
    const kept = book(
      row('cr_tot001', 'totals', 'open', '{"deals":1,"value":1,"otherCurrency":0}', '2026-11-30T06:12:00.000Z'),
      row('cr_tot002', 'totals', 'undated', '{"deals":0}', '2026-11-29T06:12:00.000Z'),
    );
    expect(keptTotalsOf(kept).readAt).toBe('2026-11-29T06:12:00.000Z');
  });
});

describe('how long kept totals stay fresh', () => {
  it('has one limit per CRM, for the adapters and the Overview alike (Ruling P): Twenty adds up itself, HubSpot pages', () => {
    // Twenty's: live within a minute (Ruling X), never 0, so Overview opens can't write the Deals file without end.
    expect(CRM_TOTALS_FRESH_MS).toEqual({ twenty: 60_000, hubspot: 15 * 60_000 });
  });

  const all = (at = READ) => [
    row('cr_tot001', 'totals', 'open', '{"deals":1,"value":1,"otherCurrency":0}', at),
    row('cr_tot002', 'totals', 'undated', '{"deals":0}', at),
    ...RANGES.map((range, i) => row(`cr_tot01${i}`, 'totals', rangeKey(range), '{"deals":2,"value":5,"otherCurrency":0}', at)),
  ];
  const after = (ms: number) => new Date(Date.parse(READ) + ms).toISOString();
  const fresh = (rows: CrmRow[], now: string, freshMs = CRM_TOTALS_FRESH_MS.hubspot) => totalsFresh(keptTotalsOf(book(...rows)), { today: TODAY, now, freshMs });

  it('are fresh while today’s three periods, the open and the undated deals are kept and were read within the limit', () => {
    expect(fresh(all(), after(15 * 60_000))).toBe(true);
    expect(fresh(all(), after(15 * 60_000 + 1))).toBe(false);
    // Twenty's limit: a minute.
    expect(fresh(all(), after(60_000), CRM_TOTALS_FRESH_MS.twenty)).toBe(true);
    expect(fresh(all(), after(60_001), CRM_TOTALS_FRESH_MS.twenty)).toBe(false);
    // A limit of 0: only at the very time of the read.
    expect(fresh(all(), READ, 0)).toBe(true);
    expect(fresh(all(), after(1), 0)).toBe(false);
  });

  it('are not fresh when one of them isn’t kept: another day’s ranges, no open or undated row, or none at all', () => {
    const [open, undated, quarter, lastQuarter, year] = all();
    expect(fresh([open!, undated!, quarter!, lastQuarter!], READ)).toBe(false);
    expect(fresh([undated!, quarter!, lastQuarter!, year!], READ)).toBe(false);
    expect(fresh([open!, quarter!, lastQuarter!, year!], READ)).toBe(false);
    // Read yesterday for yesterday's periods: today's quarter is another range.
    const yesterday = [periodRange('quarter', '2026-11-29'), periodRange('last-quarter', '2026-11-29'), periodRange('last-12-months', '2026-11-29')]
      .map((range, i) => row(`cr_tot02${i}`, 'totals', rangeKey(range), '{"deals":2,"value":5,"otherCurrency":0}'));
    expect(fresh([open!, undated!, ...yesterday], READ)).toBe(false);
    expect(fresh([], READ)).toBe(false);
  });
});
