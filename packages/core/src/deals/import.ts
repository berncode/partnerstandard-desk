// The preview of a pasted table of deals: what each row would add, and what is wrong with the rows that cannot be added.
import { COPY, DEAL_BROUGHT_BY_LABELS, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import { columnIn, type ParsedTable, type TableColumns } from '../import/parse-table';
import { parseNumber } from '../shared/parse-number';
import { isoDateSchema } from '../shared/schemas';
import { sameCompany } from '../website';
import type { DealChange } from './changes';
import { dealSchema } from './schemas';
import type { DealBook, DealBroughtBy, DealStatus } from './types';

export const DEAL_TABLE: TableColumns = {
  columns: ['Customer', 'Customer website', 'Deal', 'Value', 'Status', 'Closed on', 'Brought by', 'Our owner', 'Next step'],
  required: 'Customer',
  // Only Customer is needed, so a table of that one column is a table too.
  minColumns: 1,
};

export const MAX_DEAL_ROWS = 500;

/**
 * The labels a person reads in a pasted table, matched without regard to case: the Deals file's labels, and "Partner"
 * for "The partner".
 */
const STATUS_LABELS: ReadonlyArray<readonly [string, DealStatus]> = [
  [DEAL_STATUS_LABELS.open, 'open'], [DEAL_STATUS_LABELS.won, 'won'], [DEAL_STATUS_LABELS.lost, 'lost'],
];
const BROUGHT_BY_LABELS: ReadonlyArray<readonly [string, DealBroughtBy]> = [
  [DEAL_BROUGHT_BY_LABELS.partner, 'partner'], ['Partner', 'partner'], [DEAL_BROUGHT_BY_LABELS.us, 'us'],
];

const labelsText = (labels: ReadonlyArray<readonly [string, unknown]>) => labels.map(([label]) => label).join(', ');

function lookup<T>(labels: ReadonlyArray<readonly [string, T]>, typed: string): T | undefined {
  const wanted = typed.trim().toLowerCase();
  return labels.find(([label]) => label.toLowerCase() === wanted)?.[1];
}

/**
 * `new` can be added; `same` is a deal the partner's open list already has; `twice` repeats an earlier new row of the
 * same paste; `invalid` has a problem.
 */
export type DealRowState = 'new' | 'same' | 'twice' | 'invalid';
export interface DealPreviewRow {
  /** The row's place in the pasted table, from 0. */
  index: number;
  /** What an add would take, without the partner. */
  values: Record<string, unknown>;
  state: DealRowState;
  problem: string | null;
}

const FIELD_OF: Record<string, string> = {
  Customer: 'customer', 'Customer website': 'customerWebsite', Deal: 'name', Value: 'value', Status: 'status',
  'Closed on': 'closedOn', 'Brought by': 'broughtBy', 'Our owner': 'ourOwner', 'Next step': 'nextStep',
};

type Read = { values: Record<string, unknown>; problem: string | null };

/**
 * One to three digits, a dot, then three digits, and nothing else: "12.000" may be 12 or 12000. `parseNumber` reads it
 * as 12; a pasted deal says it is unclear instead. "12,000" stays 12000.
 */
const UNCLEAR_VALUE = /^\d{1,3}\.\d{3}$/;

/** The values of one pasted row. The first problem found is the one reported. */
function readRow(cells: Record<string, string>): Read {
  const values: Record<string, unknown> = {
    customer: cells.customer ?? '', customerWebsite: cells.customerWebsite ?? '', name: cells.name ?? '',
    ourOwner: cells.ourOwner ?? '', nextStep: cells.nextStep ?? '', value: null, status: 'open', broughtBy: 'partner',
  };
  let problem: string | null = null;
  const fail = (text: string) => { problem ??= text; };

  const value = cells.value ?? '';
  if (UNCLEAR_VALUE.test(value)) fail(COPY.DEAL_IMPORT_UNCLEAR_VALUE(value));
  else if (value !== '') {
    const n = parseNumber(value);
    if (Number.isFinite(n)) values.value = n;
    else fail(COPY.DEAL_IMPORT_BAD_VALUE(value));
  }
  const status = cells.status ?? '';
  if (status !== '') {
    const found = lookup(STATUS_LABELS, status);
    if (found) values.status = found;
    else fail(COPY.DEAL_IMPORT_BAD_STATUS(status, labelsText(STATUS_LABELS)));
  }
  const closedOn = cells.closedOn ?? '';
  if (closedOn !== '') {
    if (isoDateSchema.safeParse(closedOn).success) values.closedOn = closedOn;
    else fail(COPY.DEAL_IMPORT_BAD_DATE(closedOn));
  } else if (values.status === 'won' || values.status === 'lost') {
    // A pasted won or lost deal needs its own date: today's would count last year's deals in the next review.
    fail(COPY.DEAL_IMPORT_NEEDS_DATE);
  }
  const broughtBy = cells.broughtBy ?? '';
  if (broughtBy !== '') {
    const found = lookup(BROUGHT_BY_LABELS, broughtBy);
    if (found) values.broughtBy = found;
    // [builder's call] The brief names no text for an unknown "Brought by"; it gets its own, like the other columns.
    else fail(COPY.DEAL_IMPORT_BAD_BROUGHT_BY(broughtBy, labelsText(BROUGHT_BY_LABELS)));
  }
  return { values, problem };
}

/** What the deal schema says is wrong with the row, which catches an empty customer and texts over their limits. */
function schemaProblem(values: Record<string, unknown>, partnerId: string): string | null {
  const result = dealSchema.safeParse({
    ...values, id: 'd_preview', partnerId, closedOn: values.closedOn ?? null, partnerOwnerId: null, updatedAt: null, updatedBy: 'preview',
  });
  return result.success ? null : (result.error.issues[0]?.message ?? COPY.FIX_FIELDS);
}

/** The same deal: the same customer (same website domain, else same name) and the same deal name, in any case. */
const sameDeal = (a: { customer: string; customerWebsite: string; name: string }, b: { customer: string; customerWebsite: string; name: string }) =>
  a.name.trim().toLowerCase() === b.name.trim().toLowerCase()
  && sameCompany({ website: a.customerWebsite, company: a.customer }, { website: b.customerWebsite, company: b.customer });

/**
 * What pasting `table` would do for one partner. A row is `same` when the partner already has an open deal for the
 * same customer (same website domain, else same name) with the same deal name; a won or lost deal does not count. A
 * later row that is the same deal as an earlier new row of the paste is `twice`, as the partner import does.
 * Past `MAX_DEAL_ROWS` rows nothing is added: every row says why and `tooMany` is true. Blank rows are skipped.
 */
export function previewDealImport(
  table: ParsedTable, book: DealBook, partnerId: string,
): { rows: DealPreviewRow[]; tooMany: boolean } {
  const fieldAt = table.headers.map((header) => {
    const column = columnIn(DEAL_TABLE, header);
    return column ? FIELD_OF[column] : undefined;
  });
  const tooMany = table.rows.length > MAX_DEAL_ROWS;
  const open = book.deals.filter((deal) => deal.partnerId === partnerId && deal.status === 'open');
  const rows: DealPreviewRow[] = [];
  const pasted = (values: Record<string, unknown>) => ({
    customer: String(values.customer), customerWebsite: String(values.customerWebsite), name: String(values.name),
  });
  for (const [index, row] of table.rows.entries()) {
    if (row.every((cell) => cell.trim() === '')) continue;
    const cells: Record<string, string> = {};
    for (const [at, cell] of row.entries()) {
      const field = fieldAt[at];
      if (field && cells[field] === undefined) cells[field] = cell.trim();
    }
    const { values, problem: read } = readRow(cells);
    if (tooMany) {
      rows.push({ index, values, state: 'invalid', problem: COPY.DEAL_IMPORT_TOO_MANY(MAX_DEAL_ROWS) });
      continue;
    }
    const problem = read ?? schemaProblem(values, partnerId);
    if (problem) {
      rows.push({ index, values, state: 'invalid', problem });
      continue;
    }
    const mine = pasted(values);
    const same = open.some((deal) => sameDeal(deal, mine));
    const twice = !same && rows.some((earlier) => earlier.state === 'new' && sameDeal(pasted(earlier.values), mine));
    rows.push({ index, values, state: same ? 'same' : twice ? 'twice' : 'new', problem: null });
  }
  return { rows, tooMany };
}

/** One add for each ticked row that is new. Rows that are the same, twice or invalid add nothing, ticked or not. */
export function dealImportChanges(rows: DealPreviewRow[], ticked: ReadonlySet<number>, partnerId: string): DealChange[] {
  return rows
    .filter((row) => row.state === 'new' && ticked.has(row.index))
    .map((row): DealChange => ({ kind: 'add', values: { ...row.values, partnerId } }));
}
