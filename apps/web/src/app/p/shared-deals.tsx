// All shared deals as a person at the partner reads them (spec decision 8, "as you see it"; plan decision 11): every deal
// of their company's partner types and every registration from their company, in any state. Read only: no field, no
// button. Everything shown is a field of `readSharedDeals`' answer: the command decides what the person may read.
// No directive: it renders on the server on the Deals page, and inside the register page's client part next to the form.
import type { PartnerTypeRef, SharedDeal, SharedDeals, SharedRegistration } from '@partner-desk/commands';
import { dayLabel, formatMoney, type Currency } from '@partner-desk/core';
import { COPY, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import type { ReactNode } from 'react';
import { todayIn } from '@/ui/dates';
import { RegistrationRow } from './my-registrations';

const LIST = 'mt-2 divide-y divide-line rounded-lg border border-line bg-surface';

/** A value in the company's currency (the Deals page's format), else a plain number. */
const valueOf = (value: number, currency: Currency | null): string => (currency ? formatMoney(value, currency) : value.toLocaleString('en-US'));

/**
 * One deal, from the partner's side: "Brought by" and the two owners name the companies, never "Us" or "The partner"
 * [builder's call] (decision 11): the partner reads the page from their side. Costs if wrong: three strings. A line with
 * nothing to say is left out.
 */
function DealItem({ deal, shared, companyName }: { deal: SharedDeal; shared: SharedDeals; companyName: string }) {
  const broughtBy = deal.broughtBy === 'us' ? companyName : shared.partnerName;
  return (
    <li className="grid gap-0.5 px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="min-w-0 text-sm break-words">
          <span className="font-medium">{deal.customer}</span>
          {deal.name && <span className="text-ink-2"> · {deal.name}</span>}
          {deal.value !== null && <span className="text-ink-2"> · {valueOf(deal.value, shared.currency)}</span>}
        </p>
        <p className="text-sm font-medium">{DEAL_STATUS_LABELS[deal.status]}</p>
      </div>
      <div className="flex flex-wrap gap-x-3 text-xs text-ink-3">
        <p>{COPY.SHARED_BROUGHT_BY(broughtBy)}</p>
        {deal.status !== 'open' && deal.closedOn && <p>{COPY.SHARED_CLOSED_ON(dayLabel(deal.closedOn))}</p>}
      </div>
      {deal.ourOwner && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_OWNER_LINE(companyName, deal.ourOwner)}</p>}
      {deal.partnerOwnerName && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_OWNER_LINE(shared.partnerName, deal.partnerOwnerName)}</p>}
      {deal.nextStep && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_NEXT_STEP(deal.nextStep)}</p>}
    </li>
  );
}

/** The heading levels a list's own headings take: one below the heading the caller puts above the list. */
type HeadingLevel = 2 | 3 | 4;

/**
 * Rows by partner type (decision 17): a heading per type only when the rows span two or more types, in Partners order.
 * A type with no rows has no heading. Each type's heading is at `level`, so the outline nests under the caller's.
 * `readSharedDeals` guarantees every deal and every registration is of one of `partnerTypes` (both come from the same
 * partner types of the person's company), so grouping by `types` leaves no row out.
 */
function ByType<T extends { id: string; partnerId: string }>({ rows, types, group, empty, level, item }: {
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

/** "Registered by Lena Ortiz on 27 Nov 2026", or without a name when the person isn't one of the reader's company. */
const whoOf = (row: SharedRegistration): string =>
  (row.registeredByName === null ? COPY.SHARED_REGISTERED_ON(dayLabel(row.registeredOn)) : COPY.REGISTERED_BY(row.registeredByName, dayLabel(row.registeredOn)));

/**
 * The deals, then "Registrations from Litware Group". The caller puts the heading "Deals we work on together" above it,
 * and `level` is one below that heading's: the deals' type headings and the registrations' title take it, the
 * registrations' type headings the next. [builder's call] (decision 11) With See all shared deals the company's
 * registrations take the place of "Your registrations": the person's own are in it, under their name. Costs if wrong:
 * one list.
 */
export function SharedDealsList({ shared, companyName, level }: { shared: SharedDeals; companyName: string; level: 2 | 3 }) {
  const today = todayIn(shared.timeZone, shared.now);
  const title = COPY.SHARED_REGISTRATIONS_TITLE(shared.partnerName);
  const Title = `h${level}` as const;
  return (
    <>
      <section aria-label={COPY.DEALS_LIST}>
        <ByType rows={shared.deals} types={shared.partnerTypes} group="shared-deals" empty={COPY.SHARED_DEALS_EMPTY} level={level}
          item={(deal) => <DealItem key={deal.id} deal={deal} shared={shared} companyName={companyName} />} />
      </section>
      <section aria-labelledby="shared-registrations" className="mt-8">
        <Title id="shared-registrations" className="text-sm font-semibold">{title}</Title>
        <ByType rows={shared.registrations} types={shared.partnerTypes} group="shared-registrations" empty={COPY.MY_REGISTRATIONS_EMPTY}
          level={level === 2 ? 3 : 4} item={(row) => <RegistrationRow key={row.id} row={row} page={shared} today={today} who={whoOf(row)} />} />
      </section>
    </>
  );
}

/**
 * "Deals we work on together" as a section of a page whose h1 is another (the register page, or Deals with a part that
 * failed): its h2, then what goes under it, `SharedDealsList` at level 3 or the note that it can't be shown. One per page.
 */
export function SharedDealsSection({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="shared-deals-title" className="mt-8">
      <h2 id="shared-deals-title" className="text-base font-semibold">{COPY.DEALS_AREA_TITLE}</h2>
      {children}
    </section>
  );
}
