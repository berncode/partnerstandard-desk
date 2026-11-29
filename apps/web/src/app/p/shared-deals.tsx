// All shared deals as a person at the partner reads them (spec decision 8, "as you see it"; plan decision 11): every deal
// of their company's partner types and every registration from their company, in any state. Read only, but for Change
// beside the next step of a deal whose owner at the partner the person is (joint pipeline, decision 12, `NextStepLine`).
// Everything shown is a field of `readSharedDeals`' answer: the command decides what the person may read, and whether
// they may change a next step. No directive: it renders on the server on the Deals page, and inside the register page's
// client part next to the form. Above the deals, the company's deal-flow agreements, and on each open deal who leads its
// stage, in the partner's words (operating models, decision 17); the person changes neither.
import type { SharedDeal, SharedDeals, SharedRegistration } from '@partner-desk/commands';
import { DEAL_STAGES, dayLabel, formatMoney, type Currency, type DealLead } from '@partner-desk/core';
import { COPY, CRM_NAMES, DEAL_LEAD_LABELS, DEAL_STAGE_LABELS, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import type { ReactNode } from 'react';
import { timeIn, todayIn } from '@/ui/dates';
import { ByType, type HeadingLevel } from './by-type';
import { DealRowAnchor } from './deal-row-anchor';
import { SHARED_DEALS_HEADING_ID } from './focus-after-read';
import { RegistrationRow } from './my-registrations';
import { NextStepLine } from './next-step';

/** A value in the company's currency (the Deals page's format), else a plain number. */
const valueOf = (value: number, currency: Currency | null): string => (currency ? formatMoney(value, currency) : value.toLocaleString('en-US'));

/**
 * Who leads, from the partner's side, as "Brought by" names the companies: "Contoso leads" for us, "Litware Group leads"
 * for the partner, "Together" as it is. [builder's call] (operating models, decision 17) Costs if wrong: two strings.
 */
const leadWords = (lead: DealLead, shared: SharedDeals, companyName: string): string =>
  (lead === 'together' ? DEAL_LEAD_LABELS.together : COPY.DEAL_LEAD_BY(lead === 'us' ? companyName : shared.partnerName));

/** An open deal's stage, with who leads it when that is set: "Demo · Contoso leads"; else its status. */
function stageLine(deal: SharedDeal, shared: SharedDeals, companyName: string): string {
  if (deal.stage === null) return DEAL_STATUS_LABELS[deal.status];
  const stage = DEAL_STAGE_LABELS[deal.stage];
  return deal.lead === null ? stage : COPY.SHARED_STAGE_LEAD(stage, COPY.DEAL_LEAD_SHOWN(leadWords(deal.lead.lead, shared, companyName), deal.lead.changed));
}

/**
 * The company's deal-flow agreements, above the deals: "How we work deals with Contoso", then each agreement's four
 * stages with who leads each, the labels beside the values ("Not set" where none is). Nothing without one. [builder's
 * call] Each agreement under its partner type's label when the company has two or more partner types, so one agreement
 * is never read as every type's. Costs if wrong: one heading.
 */
function DealFlows({ shared, companyName, level }: { shared: SharedDeals; companyName: string; level: 2 | 3 }) {
  if (shared.flows.length === 0) return null;
  const Title = `h${level}` as const;
  const TypeHeading = `h${(level + 1) as HeadingLevel}` as const;
  const labelled = shared.partnerTypes.length > 1;
  return (
    <section aria-labelledby="shared-deal-flow" className="mb-8">
      <Title id="shared-deal-flow" className="text-sm font-semibold">{COPY.PARTNER_DEAL_FLOW_TITLE(companyName)}</Title>
      {shared.flows.map((flow) => {
        const type = shared.partnerTypes.find((t) => t.partnerId === flow.partnerId);
        const headingId = `shared-deal-flow-${flow.partnerId}`;
        const stages = (
          <dl className="mt-2 grid gap-x-6 gap-y-1 rounded-lg border border-line bg-surface px-3 py-2 sm:grid-cols-2">
            {DEAL_STAGES.map((stage) => (
              <div key={stage} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-2">
                <dt className="text-xs text-ink-3">{DEAL_STAGE_LABELS[stage]}</dt>
                <dd className="min-w-0 text-sm break-words">
                  {flow.leads[stage] === null ? COPY.DEAL_FLOW_NOT_SET : leadWords(flow.leads[stage], shared, companyName)}
                </dd>
              </div>
            ))}
          </dl>
        );
        return labelled && type ? (
          <div key={flow.partnerId} role="group" aria-labelledby={headingId} className="mt-3">
            <TypeHeading id={headingId} className="text-xs font-medium text-ink-3">{PARTNER_TYPE_LABELS[type.partnerType]}</TypeHeading>
            {stages}
          </div>
        ) : <div key={flow.partnerId}>{stages}</div>;
      })}
    </section>
  );
}

/**
 * One deal, from the partner's side: "Brought by" and the two owners name the companies, never "Us" or "The partner"
 * [builder's call] (decision 11): the partner reads the page from their side. Costs if wrong: three strings. A line with
 * nothing to say is left out. The row takes the focus after a refusal of its next step, whatever the deal now shows.
 */
function DealItem({ deal, shared, companyName }: { deal: SharedDeal; shared: SharedDeals; companyName: string }) {
  // A deal nobody has said who brought is claimed for neither side: its line is left out.
  const broughtBy = deal.broughtBy === 'unset' ? null : deal.broughtBy === 'us' ? companyName : shared.partnerName;
  return (
    <DealRowAnchor dealId={deal.id} className="grid gap-0.5 px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="min-w-0 text-sm break-words">
          <span className="font-medium">{deal.customer}</span>
          {deal.name && <span className="text-ink-2"> · {deal.name}</span>}
          {deal.value !== null && <span className="text-ink-2"> · {valueOf(deal.value, shared.currency)}</span>}
        </p>
        <p className="text-sm font-medium">{stageLine(deal, shared, companyName)}</p>
      </div>
      <div className="flex flex-wrap gap-x-3 text-xs text-ink-3">
        {broughtBy !== null && <p>{COPY.SHARED_BROUGHT_BY(broughtBy)}</p>}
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
  // Where the stages and values come from and how old they are: the CRM's name and the time of the last read, never a
  // stage's name from the CRM, a link into it, or a way to read it (the person at the partner asks for none).
  const crm = shared.crm === null ? null : CRM_NAMES[shared.crm.kind];
  return (
    <>
      {crm !== null && (
        <p className="mb-4 text-xs text-ink-3">
          {shared.crm?.lastReadAt ? COPY.CRM_LAST_READ(crm, timeIn(shared.crm.lastReadAt, shared.timeZone)) : COPY.CRM_NOT_READ(crm)}
        </p>
      )}
      <DealFlows shared={shared} companyName={companyName} level={level} />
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
