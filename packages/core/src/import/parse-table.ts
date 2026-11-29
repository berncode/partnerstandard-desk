import { COPY } from '@partner-desk/copy';
import { OUTPUT_COLUMNS } from '../prompt/build-prompt';

export type OutputColumn = (typeof OUTPUT_COLUMNS)[number];
/**
 * The columns an import reads: the search prompt's, and the source's detail, which an agent's proposal gives for each
 * company (decided 2026-11-03) and a pasted table may have too. The search prompt keeps asking for `OUTPUT_COLUMNS`.
 */
export const IMPORT_COLUMNS = [...OUTPUT_COLUMNS, 'Source detail'] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
export type ParsedTable = { headers: string[]; rows: string[][] };

export const NO_TABLE = COPY.NO_TABLE;

const key = (header: string) => header.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * The columns a table is read by: their names, the one a header row must have, and other names for them. An alias is
 * a header (any case, spacing or punctuation) and the column it names.
 */
export interface TableColumns {
  columns: readonly string[];
  required: string;
  aliases?: Record<string, string>;
  /** How many of the columns a header row must name, the required one included: 2 when not given. */
  minColumns?: number;
}

/** The partner import's columns. */
const IMPORT_TABLE: TableColumns = {
  columns: IMPORT_COLUMNS,
  required: 'Company',
  aliases: { 'Company name': 'Company', Name: 'Company', URL: 'Website', Web: 'Website' },
};

const lookups = new WeakMap<TableColumns, Map<string, string>>();

function lookupFor(table: TableColumns): Map<string, string> {
  let lookup = lookups.get(table);
  if (!lookup) {
    lookup = new Map([
      ...table.columns.map((column) => [key(column), column] as const),
      ...Object.entries(table.aliases ?? {}).map(([alias, column]) => [key(alias), column] as const),
    ]);
    lookups.set(table, lookup);
  }
  return lookup;
}

/** The column of `table` a header names, ignoring case, spaces and punctuation; null for any other header. */
export function columnIn(table: TableColumns, header: string): string | null {
  return lookupFor(table).get(key(header)) ?? null;
}

/** The import column a header names, ignoring case, spaces and punctuation; null for any other header. */
export function columnFor(header: string): ImportColumn | null {
  return columnIn(IMPORT_TABLE, header) as ImportColumn | null;
}

type Format = '|' | '\t' | ';' | ',';

/** A header names the required column and, unless the columns ask for fewer, at least one other column. */
function isHeader(cells: string[], table: TableColumns): boolean {
  const columns = new Set(cells.map((cell) => columnIn(table, cell)).filter((c) => c !== null));
  return columns.has(table.required) && columns.size >= (table.minColumns ?? 2);
}

/** Splits a Markdown table line on unescaped pipes, without the outer pipes; `\|` becomes `|`. */
function pipeCells(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) body = body.slice(1);
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, '|').trim());
}

const hasPipe = (line: string) => /(?<!\\)\|/.test(line);
const isAlignment = (cells: string[]) => cells.every((cell) => /^:?-+:?$/.test(cell));

/**
 * Reads delimited records (CSV rules: quoted cells may hold the delimiter, newlines and doubled quotes) until the
 * text ends or a record has no delimiter, such as a blank line or prose after the table. With `oneColumn` a record of
 * one cell is a row too, and the records end at a blank line.
 */
function delimitedRecords(text: string, delimiter: string, oneColumn = false): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const endRecord = () => {
    record.push(cell);
    cell = '';
    const done = oneColumn ? record.every((c) => c.trim() === '') : record.length < 2;
    if (!done) records.push(record);
    record = [];
    return done;
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 2; continue; }
      if (ch === '"') quoted = false;
      else cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell.trim() === '') { cell = ''; quoted = true; }
    else if (ch === delimiter) { record.push(cell); cell = ''; }
    else if (ch === '\n') { if (endRecord()) return records; }
    else cell += ch;
    i++;
  }
  if (record.length > 0 || cell !== '') endRecord();
  return records;
}

const firstRecord = (line: string, delimiter: string) => delimitedRecords(line, delimiter)[0] ?? [line];

/** A delimiter no pasted text has: a table of one column (when its columns allow one) reads each line as one cell. */
const NO_DELIMITER = '\u0000';

/** The format whose split of `line` makes it a header, or null. Pipes win, then tab, then `;` or `,`. */
function headerFormat(line: string, table: TableColumns): Format | null {
  if (hasPipe(line)) return isHeader(pipeCells(line), table) ? '|' : null;
  if (line.includes('\t')) return isHeader(firstRecord(line, '\t'), table) ? '\t' : null;
  const semicolon = firstRecord(line, ';');
  const comma = firstRecord(line, ',');
  const [format, cells]: [Format, string[]] = semicolon.length > comma.length ? [';', semicolon] : [',', comma];
  return isHeader(cells, table) ? format : null;
}

function markdownRows(lines: string[]): string[][] {
  const rows: string[][] = [];
  for (const [index, line] of lines.entries()) {
    if (!hasPipe(line)) break;
    const cells = pipeCells(line);
    if (index === 0 && isAlignment(cells)) continue;
    rows.push(cells);
  }
  return rows;
}

const fit = (row: string[], width: number) => (row.length >= width ? row : [...row, ...Array(width - row.length).fill('')]);

/**
 * Finds the first table with a non-empty row in pasted AI output: a Markdown table, TSV, or CSV with `;` or `,`.
 * A header without rows, such as the one in the copied prompt, is skipped. Cells are trimmed.
 * Without `columns` the table is read by the partner import's columns; with them, by those.
 */
export function parseTable(text: string, columns: TableColumns = IMPORT_TABLE): { ok: true; table: ParsedTable } | { ok: false; message: string } {
  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  for (const [index, line] of lines.entries()) {
    const format = headerFormat(line, columns);
    if (!format) continue;
    const oneColumn = format !== '|' && firstRecord(line, format).length < 2;
    const [headers = [], ...rows] = format === '|'
      ? [pipeCells(line), ...markdownRows(lines.slice(index + 1))]
      : delimitedRecords(lines.slice(index).join('\n'), oneColumn ? NO_DELIMITER : format, oneColumn).map((row) => row.map((cell) => cell.trim()));
    if (!rows.some((row) => row.some((cell) => cell !== ''))) continue;
    return { ok: true, table: { headers, rows: rows.map((row) => fit(row, headers.length)) } };
  }
  return { ok: false, message: NO_TABLE };
}
