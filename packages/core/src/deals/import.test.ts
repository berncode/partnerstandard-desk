import { describe, expect, it } from 'vitest';
import { COPY } from '@partner-desk/copy';
import { parseTable, type ParsedTable } from '../import/parse-table';
import { applyDealChanges } from './changes';
import { dealImportChanges, DEAL_TABLE, MAX_DEAL_ROWS, previewDealImport } from './import';
import type { Deal, DealBook } from './types';

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_1', customer: 'Northwind', customerWebsite: 'https://northwind.example', name: 'Rollout', value: null,
    status: 'open', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
    lead: null, crmId: null, updatedAt: '2026-10-01T09:00:00.000Z', updatedBy: 'Sam', stage: 'registered', stageSince: '2026-10-01', ...over,
  };
}
const book = (...deals: Deal[]): DealBook => ({ companyId: 'co_abcdefghij', deals, registrations: [], dealFlows: [], crm: [] });

const HEADERS = ['Customer', 'Customer website', 'Deal', 'Value', 'Status', 'Closed on', 'Brought by', 'Our owner', 'Next step'];
function tableOf(...rows: Partial<Record<(typeof HEADERS)[number], string>>[]): ParsedTable {
  return { headers: HEADERS, rows: rows.map((row) => HEADERS.map((h) => row[h] ?? '')) };
}
const only = (row: Partial<Record<string, string>>, b: DealBook = book()) => previewDealImport(tableOf(row), b, 'p_1').rows[0]!;

describe('parseTable with the deal columns', () => {
  it('reads a tab-separated table, headers in any case', () => {
    const out = parseTable('customer\tVALUE\tStatus\nNorthwind\t12000\tWon', DEAL_TABLE);
    expect(out).toEqual({ ok: true, table: { headers: ['customer', 'VALUE', 'Status'], rows: [['Northwind', '12000', 'Won']] } });
  });

  it('reads a Markdown table', () => {
    const out = parseTable('| Customer | Value | Status |\n| --- | --- | --- |\n| Northwind | 5,000 | Open |', DEAL_TABLE);
    expect(out).toEqual({ ok: true, table: { headers: ['Customer', 'Value', 'Status'], rows: [['Northwind', '5,000', 'Open']] } });
  });

  it('reads a table whose only column is Customer, up to a blank line', () => {
    expect(parseTable('Customer\nNorthwind\nContoso, Inc\n"Tailspin ""Toys"""\n\nThanks!', DEAL_TABLE)).toEqual({
      ok: true, table: { headers: ['Customer'], rows: [['Northwind'], ['Contoso, Inc'], ['Tailspin "Toys"']] },
    });
    expect(parseTable('Customer\tColour\nNorthwind\tred', DEAL_TABLE)).toEqual({
      ok: true, table: { headers: ['Customer', 'Colour'], rows: [['Northwind', 'red']] },
    });
    expect(parseTable('| Customer |\n| --- |\n| Northwind |', DEAL_TABLE)).toEqual({ ok: true, table: { headers: ['Customer'], rows: [['Northwind']] } });
  });

  it('has no rows without a Customer column, and the partner table does not read a deal table', () => {
    expect(parseTable('Value\tStatus\n5\tOpen', DEAL_TABLE).ok).toBe(false);
    expect(parseTable('Customer\tValue\nNorthwind\t5').ok).toBe(false);
  });
});

describe('previewDealImport', () => {
  it('marks a row new, with its values', () => {
    const row = only({ Customer: 'Contoso', 'Customer website': 'contoso.example', Deal: 'Pilot', Value: '12,000', 'Our owner': 'Ruth', 'Next step': 'Call' });
    expect(row).toMatchObject({
      index: 0, state: 'new', problem: null,
      values: { customer: 'Contoso', customerWebsite: 'contoso.example', name: 'Pilot', value: 12000, status: 'open', broughtBy: 'partner', ourOwner: 'Ruth', nextStep: 'Call' },
    });
  });

  it('marks a row the open list already has as same: same domain, same deal name', () => {
    const b = book(deal());
    expect(only({ Customer: 'Northwind Ltd', 'Customer website': 'www.northwind.example/about', Deal: 'rollout' }, b).state).toBe('same');
  });

  it('marks the same customer under another deal name as new', () => {
    expect(only({ Customer: 'Northwind', 'Customer website': 'northwind.example', Deal: 'Renewal' }, book(deal())).state).toBe('new');
  });

  it('marks the same customer as a deal that is won as new', () => {
    const b = book(deal({ status: 'won', closedOn: '2026-09-01' }));
    expect(only({ Customer: 'Northwind', 'Customer website': 'northwind.example', Deal: 'Rollout' }, b).state).toBe('new');
  });

  it('matches by customer name when a website is missing, and ignores the deals of another partner', () => {
    expect(only({ Customer: 'Northwind GmbH', Deal: 'Rollout' }, book(deal({ customerWebsite: '' }))).state).toBe('same');
    expect(only({ Customer: 'Northwind', Deal: 'Rollout' }, book(deal({ partnerId: 'p_2' }))).state).toBe('new');
  });

  it.each([['12000', 12000], ['12,000', 12000], ['12.000,50', 12000.5], ['', null]])('reads the value %j', (typed, n) => {
    expect(only({ Customer: 'A', Value: typed }).values.value).toBe(n);
  });

  it('makes a value of one to three digits, a dot and three digits unclear: 12 or 12000', () => {
    for (const typed of ['12.000', '1.500', '250.000', '€12.000', 'CHF 12.000']) {
      const row = only({ Customer: 'A', Value: typed });
      expect(row.state, typed).toBe('invalid');
      expect(row.problem, typed).toBe(COPY.DEAL_IMPORT_UNCLEAR_VALUE(typed));
    }
    expect(COPY.DEAL_IMPORT_UNCLEAR_VALUE('12.000')).toBe('We couldn’t tell whether “12.000” means 12 or 12000. Write it without the dot.');
    // A comma before three digits is still a thousands mark, and other dots read as before.
    expect(only({ Customer: 'A', Value: '12,000' })).toMatchObject({ state: 'new', values: { value: 12000 } });
    expect(only({ Customer: 'A', Value: '12.5' })).toMatchObject({ state: 'new', values: { value: 12.5 } });
    expect(only({ Customer: 'A', Value: '1.234.567' })).toMatchObject({ state: 'new', values: { value: 1234567 } });
    expect(only({ Customer: 'A', Value: '1234.000' })).toMatchObject({ state: 'new', values: { value: 1234 } });
  });

  it('makes a row invalid when the value cannot be read, and names it', () => {
    const row = only({ Customer: 'A', Value: '12k' });
    expect(row.state).toBe('invalid');
    expect(row.problem).toBe(COPY.DEAL_IMPORT_BAD_VALUE('12k'));
    expect(row.problem).toContain('12k');
  });

  it('takes Open, Won and Lost in any case, and open when empty', () => {
    expect(only({ Customer: 'A', Status: 'WON' }).values.status).toBe('won');
    expect(only({ Customer: 'A', Status: ' lost ' }).values.status).toBe('lost');
    expect(only({ Customer: 'A', Status: 'open' }).values.status).toBe('open');
    expect(only({ Customer: 'A', Status: '' }).values.status).toBe('open');
  });

  it('makes a row with another status invalid', () => {
    const row = only({ Customer: 'A', Status: 'Pending' });
    expect(row.state).toBe('invalid');
    expect(row.problem).toContain('Pending');
  });

  it('takes a closing date as 2026-12-31 only', () => {
    expect(only({ Customer: 'A', Status: 'Won', 'Closed on': '2026-12-31' }).values.closedOn).toBe('2026-12-31');
    const row = only({ Customer: 'A', Status: 'Won', 'Closed on': '31.12.2026' });
    expect(row.state).toBe('invalid');
    expect(row.problem).toBe(COPY.DEAL_IMPORT_BAD_DATE('31.12.2026'));
    expect(only({ Customer: 'A', Status: 'Won', 'Closed on': '2026-02-30' }).state).toBe('invalid');
  });

  it('makes a won or lost row without a close date invalid, with its own text', () => {
    for (const status of ['Won', 'Lost']) {
      const row = only({ Customer: 'A', Status: status });
      expect(row.state, status).toBe('invalid');
      expect(row.problem, status).toBe(COPY.DEAL_IMPORT_NEEDS_DATE);
    }
    expect(only({ Customer: 'A', Status: 'Won', 'Closed on': '2026-09-30' })).toMatchObject({ state: 'new', values: { status: 'won', closedOn: '2026-09-30' } });
    expect(only({ Customer: 'A', Status: 'Lost', 'Closed on': '2026-09-30' }).state).toBe('new');
    expect(only({ Customer: 'A', Status: 'Open' })).toMatchObject({ state: 'new', problem: null });
    expect(only({ Customer: 'A' }).state).toBe('new');
  });

  it('takes Brought by as The partner, Partner or Us, and the partner when empty', () => {
    expect(only({ Customer: 'A', 'Brought by': 'The partner' }).values.broughtBy).toBe('partner');
    expect(only({ Customer: 'A', 'Brought by': 'PARTNER' }).values.broughtBy).toBe('partner');
    expect(only({ Customer: 'A', 'Brought by': 'us' }).values.broughtBy).toBe('us');
    expect(only({ Customer: 'A', 'Brought by': '' }).values.broughtBy).toBe('partner');
    expect(only({ Customer: 'A', 'Brought by': 'Not set yet' }).values.broughtBy).toBe('unset');
    expect(only({ Customer: 'A', 'Brought by': 'Them' }).state).toBe('invalid');
  });

  it('makes a row without a customer invalid, and one with a too long text invalid', () => {
    expect(only({ Customer: '', Deal: 'Pilot' }).state).toBe('invalid');
    expect(only({ Customer: 'A', 'Next step': 'x'.repeat(301) }).state).toBe('invalid');
  });

  it('marks a row that repeats an earlier row of the same paste as twice, which adds nothing', () => {
    const { rows } = previewDealImport(tableOf(
      { Customer: 'Contoso', 'Customer website': 'contoso.example', Deal: 'Pilot' },
      { Customer: 'Contoso Ltd', 'Customer website': 'www.contoso.example', Deal: 'pilot ' },
      { Customer: 'Contoso', 'Customer website': 'contoso.example', Deal: 'Rollout' },
      { Customer: 'Contoso', Deal: 'Pilot', Value: '12k' },
      { Customer: 'contoso', 'Customer website': 'contoso.example', Deal: 'Pilot' },
    ), book(), 'p_1');
    expect(rows.map((r) => r.state)).toEqual(['new', 'twice', 'new', 'invalid', 'twice']);
    expect(rows[1]!.problem).toBeNull();
    expect(dealImportChanges(rows, new Set([0, 1, 2, 3, 4]), 'p_1').map((c) => c.kind === 'add' && c.values.name)).toEqual(['Pilot', 'Rollout']);
  });

  it('a row twice in the paste that the list already has is same, not twice', () => {
    const { rows } = previewDealImport(tableOf(
      { Customer: 'Northwind', 'Customer website': 'northwind.example', Deal: 'Rollout' },
      { Customer: 'Northwind', 'Customer website': 'northwind.example', Deal: 'Rollout' },
    ), book(deal()), 'p_1');
    expect(rows.map((r) => r.state)).toEqual(['same', 'same']);
  });

  it('skips blank rows but keeps the index of the others', () => {
    const { rows } = previewDealImport(tableOf({ Customer: 'A' }, {}, { Customer: 'B' }), book(), 'p_1');
    expect(rows.map((r) => r.index)).toEqual([0, 2]);
  });

  it('reads headers by name, in any order, and ignores columns it does not know', () => {
    const table: ParsedTable = { headers: ['Status', 'Colour', 'customer', 'closed ON'], rows: [['Won', 'red', 'Contoso', '2026-09-30']] };
    expect(previewDealImport(table, book(), 'p_1').rows[0]).toMatchObject({ state: 'new', values: { customer: 'Contoso', status: 'won', closedOn: '2026-09-30' } });
  });

  it('refuses more than the limit of rows: tooMany, and no row is new', () => {
    const rows = Array.from({ length: MAX_DEAL_ROWS + 1 }, (_, i) => ({ Customer: `Customer ${i}` }));
    const out = previewDealImport(tableOf(...rows), book(), 'p_1');
    expect(out.tooMany).toBe(true);
    expect(out.rows.some((r) => r.state === 'new')).toBe(false);
    expect(previewDealImport(tableOf(...rows.slice(1)), book(), 'p_1').tooMany).toBe(false);
  });
});

describe('dealImportChanges', () => {
  it('adds the ticked new rows to the partner, and nothing for same or invalid rows', () => {
    const b = book(deal({ partnerId: 'p_9' }));
    const { rows } = previewDealImport(tableOf(
      { Customer: 'Contoso', Value: '5' }, { Customer: 'Northwind', 'Customer website': 'northwind.example', Deal: 'Rollout' },
      { Customer: 'Bad', Value: '12k' }, { Customer: 'Fabrikam' },
    ), b, 'p_9');
    expect(rows.map((r) => r.state)).toEqual(['new', 'same', 'invalid', 'new']);
    const changes = dealImportChanges(rows, new Set([0, 1, 2]), 'p_9');
    expect(changes).toEqual([{ kind: 'add', values: { ...rows[0]!.values, partnerId: 'p_9' } }]);
  });

  it('a pasted row’s add starts at Registered', () => {
    const { rows } = previewDealImport(tableOf({ Customer: 'Contoso', Status: 'Won', 'Closed on': '2026-09-30' }, { Customer: 'Fabrikam' }), book(), 'p_1');
    expect(rows.map((r) => r.state)).toEqual(['new', 'new']);
    // A paste reads no stage: the add gives it.
    expect(rows.some((r) => 'stage' in r.values || 'stageSince' in r.values)).toBe(false);
    const out = applyDealChanges(book(), dealImportChanges(rows, new Set([0, 1]), 'p_1'), { now: '2026-12-03T09:00:00.000Z', actor: 'Ruth' });
    expect(out.ok && out.value.deals.map((d) => [d.customer, d.status, d.stage, d.stageSince])).toEqual([
      ['Contoso', 'won', 'registered', '2026-12-03'], ['Fabrikam', 'open', 'registered', '2026-12-03'],
    ]);
  });
});
