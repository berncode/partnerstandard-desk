// All shared deals as a person at the partner reads them (spec decision 8, "as you see it"; plan decision 11): every deal
// of their company's partner types and every registration from their company, in any state. Read only, but for Change
// beside the next step of a deal whose owner at the partner the person is (joint pipeline, decision 12, `NextStepLine`).
// Everything shown is a field of `readSharedDeals`' answer: the command decides what the person may read, and whether
// they may change a next step. No directive: it renders on the server on the Deals page, and inside the register page's
// client part next to the form.
import type { SharedDeal, SharedDeals, SharedRegistration } from '@partner-desk/commands';
import { dayLabel, formatMoney, type Currency } from '@partner-desk/core';
import { COPY, DEAL_STAGE_LABELS, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import type { ReactNode } from 'react';
import { todayIn } from '@/ui/dates';
import { ByType } from './by-type';
import { DealRowAnchor } from './deal-row-anchor';
import { SHARED_DEALS_HEADING_ID } from './focus-after-read';
import { RegistrationRow } from './my-registrations';
import { NextStepLine } from './next-step';

/** A value in the company's currency (the Deals page's format), else a plain number. */
const valueOf = (value: number, currency: Currency | null): string => (currency ? formatMoney(value, currency) : value.toLocaleString('en-US'));

/**
 * One deal, from the partner's side: "Brought by" and the two owners name the companies, never "Us" or "The partner"
 * [builder's call] (decision 11): the partner reads the page from their side. Costs if wrong: three strings. A line with
 * nothing to say is left out. The row takes the focus after a refusal of its next step, whatever the deal now shows.
 */
function DealItem({ deal, shared, companyName }: { deal: SharedDeal; shared: SharedDeals; companyName: string }) {
  const broughtBy = deal.broughtBy === 'us' ? companyName : shared.partnerName;
  return (
    <DealRowAnchor dealId={deal.id} className="grid gap-0.5 px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="min-w-0 text-sm break-words">
          <span className="font-medium">{deal.customer}</span>
          {deal.name && <span className="text-ink-2"> · {deal.name}</span>}
          {deal.value !== null && <span className="text-ink-2"> · {valueOf(deal.value, shared.currency)}</span>}
        </p>
        <p className="text-sm font-medium">{deal.stage ? DEAL_STAGE_LABELS[deal.stage] : DEAL_STATUS_LABELS[deal.status]}</p>
      </div>
      <div className="flex flex-wrap gap-x-3 text-xs text-ink-3">
        <p>{COPY.SHARED_BROUGHT_BY(broughtBy)}</p>
        {deal.status !== 'open' && deal.closedOn && <p>{COPY.SHARED_CLOSED_ON(dayLabel(deal.closedOn))}</p>}
      </div>
      {deal.ourOwner && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_OWNER_LINE(companyName, deal.ourOwner)}</p>}
      {deal.partnerOwnerName && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_OWNER_LINE(shared.partnerName, deal.partnerOwnerName)}</p>}
      <NextStepLine dealId={deal.id} nextStep={deal.nextStep} mayChange={deal.mayChangeNextStep} listHeadingId={SHARED_DEALS_HEADING_ID} />
    </DealRowAnchor>
  );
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
        {/* `readSharedDeals` guarantees every deal and every registration is of one of `partnerTypes` (both come from the
            same partner types of the person's company), so grouping by them leaves no row out. */}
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
    <section aria-labelledby={SHARED_DEALS_HEADING_ID} className="mt-8">
      {/* Focusable for the focus's place after a refusal, when the deal is gone from the fresh read. */}
      <h2 id={SHARED_DEALS_HEADING_ID} tabIndex={-1} className="text-base font-semibold outline-none">{COPY.DEALS_AREA_TITLE}</h2>
      {children}
    </section>
  );
}
