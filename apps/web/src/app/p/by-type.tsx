// Rows by partner type (decision 17), for every list of the one view: deals, registrations, business cases and review
// summaries. No directive: it renders on the server, and inside the register page's client part.
import type { PartnerTypeRef } from '@partner-desk/commands';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import type { ReactNode } from 'react';

/** The look of every list of the view: rows in one bordered box. */
export const LIST = 'mt-2 divide-y divide-line rounded-lg border border-line bg-surface';

/** The heading levels a list's own headings take: one below the heading the caller puts above the list. */
export type HeadingLevel = 2 | 3 | 4;

/**
 * Rows by partner type: a heading per type only when the rows span two or more types, in the order of `types` (Partners
 * order). A type with no rows has no heading. Each type's heading is at `level`, so the outline nests under the caller's.
 * Every row must be of one of `types`: a row of any other is left out once grouped (`typesOf` makes sure of it where the
 * rows carry their own type).
 */
export function ByType<T extends { partnerId: string }>({ rows, types, group, empty, level, item }: {
  rows: readonly T[]; types: readonly PartnerTypeRef[]; group: string; empty: string; level: HeadingLevel; item: (row: T) => ReactNode;
}) {
  if (rows.length === 0) return <p className="mt-2 text-sm text-ink-2">{empty}</p>;
  const shown = types.filter((type) => rows.some((row) => row.partnerId === type.partnerId));
  if (shown.length < 2) return <ul className={LIST}>{rows.map(item)}</ul>;
  const Heading = `h${level}` as const;
  return shown.map((type) => (
    <div key={type.partnerId} role="group" aria-labelledby={`${group}-${type.partnerId}`} className="mt-3">
      <Heading id={`${group}-${type.partnerId}`} className="text-xs font-medium text-ink-3">{PARTNER_TYPE_LABELS[type.partnerType]}</Heading>
      <ul className={LIST}>{rows.filter((row) => row.partnerId === type.partnerId).map(item)}</ul>
    </div>
  ));
}

/**
 * The partner types to group rows that carry their own type by: `known` (the menu's, Partners order), then any type a
 * row names that `known` lacks (Partners changed between the two reads), so no row is ever left out.
 */
export function typesOf(known: readonly PartnerTypeRef[], rows: readonly PartnerTypeRef[]): PartnerTypeRef[] {
  const types = [...known];
  for (const row of rows) {
    if (!types.some((type) => type.partnerId === row.partnerId)) types.push({ partnerId: row.partnerId, partnerType: row.partnerType });
  }
  return types;
}
