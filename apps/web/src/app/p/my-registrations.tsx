import type { MyRegistration, PartnerPage } from '@partner-desk/commands';
import { dayLabel, formatMoney } from '@partner-desk/core';
import { COPY, DEAL_STAGE_LABELS, DECLINE_REASON_LABELS, REGISTRATION_STATE_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { timeWithZoneIn } from '@/ui/dates';
import { DealRowAnchor } from './deal-row-anchor';
import { MY_REGISTRATIONS_HEADING_ID } from './focus-after-read';
import { NextStepLine } from './next-step';
import { WithdrawRegistration } from './withdraw-registration';

/** What a row needs of its read besides itself: the currency, the owner's zone and the read's own clock. */
export type RegistrationContext = Pick<PartnerPage, 'currency' | 'timeZone' | 'now'>;

/**
 * What the state reads: "Accepted · Demo" while the accepted registration's deal is open, else the state alone. [builder's call]
 * (plan decision 10) Costs if wrong: one copy function and the condition here.
 */
function stateText(row: MyRegistration): string {
  const stage = row.state === 'accepted' && row.deal?.status === 'open' ? row.deal.stage : null;
  return stage ? COPY.MY_REGISTRATION_ACCEPTED_AT(DEAL_STAGE_LABELS[stage]) : REGISTRATION_STATE_LABELS[row.state];
}

/**
 * What a registration says of where it stands. Everything here is a field of the page's answer, and no one's name. The
 * deal's id is never shown on screen. As `NextStepLine`'s prop (for its Change), as `DealRowAnchor`'s, and in
 * `RegisterPage`'s `page` (every accepted registration with a deal, closed ones too), it reaches the browser only for the
 * person who registered the deal, or for one who already has every shared deal's id as a row key (See all shared deals,
 * decision 11). The server's checks are the guard (pre-flight 10).
 */
function Standing({ row, page, today }: { row: MyRegistration; page: RegistrationContext; today: string }) {
  if (row.state === 'waiting') {
    const when = timeWithZoneIn(row.answerBy, page.timeZone);
    // The page's own clock (the command's `now`), so what the server shows and the browser shows agree.
    return <p className="text-xs text-ink-3">{row.answerBy > page.now ? COPY.MY_REGISTRATION_ANSWER_BY(when) : COPY.MY_REGISTRATION_ANSWER_LATE(when)}</p>;
  }
  if (row.state === 'accepted') {
    const { deal } = row;
    // Won or lost: the day takes the protection's place, which the command no longer answers.
    if (deal && deal.status !== 'open') {
      // [builder's call] A closed deal with no Closed on (the command never answers one) shows nothing. Costs if wrong: one condition.
      const day = deal.closedOn && dayLabel(deal.closedOn);
      return day ? <p className="text-xs text-ink-3">{deal.status === 'won' ? COPY.MY_REGISTRATION_WON_ON(day) : COPY.MY_REGISTRATION_LOST_ON(day)}</p> : null;
    }
    const until = row.protectedUntil;
    return (
      <>
        {until && (
          // The last day is still protected: it ended once today is past it.
          <p className="text-xs text-ink-3">{until < today ? COPY.PROTECTION_ENDED(dayLabel(until), row.extended) : COPY.PROTECTED_UNTIL(dayLabel(until), row.extended)}</p>
        )}
        {/* Null where the page doesn't show it (the company's list: the deal's own row has it), so the line is only ever in
            the person's own list, under its heading. */}
        {deal && deal.nextStep !== null && (
          <NextStepLine dealId={deal.id} nextStep={deal.nextStep} mayChange={deal.mayChangeNextStep} listHeadingId={MY_REGISTRATIONS_HEADING_ID} />
        )}
      </>
    );
  }
  if (row.state === 'declined') {
    return (
      <>
        {row.reason && <p className="text-xs text-ink-2">{DECLINE_REASON_LABELS[row.reason]}</p>}
        {row.note && <p className="text-xs text-ink-2">{row.note}</p>}
      </>
    );
  }
  return null;
}

/**
 * One registration as a row: the customer, the deal and the value, its state, when it was registered and where it stands.
 * `who` takes the place of the "Registered" line where the row names who registered it (all shared deals). In the
 * person's own list (no `who`) the row of an accepted registration with its deal is that deal's row, which takes the
 * focus after a refusal of its next step, whatever the deal now shows.
 */
export function RegistrationRow({ row, page, today, who }: { row: MyRegistration; page: RegistrationContext; today: string; who?: string }) {
  const content = (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm">
          <span className="font-medium">{row.customer}</span>
          {row.name && <span className="text-ink-2"> · {row.name}</span>}
          {row.value !== null && page.currency && <span className="text-ink-2"> · {formatMoney(row.value, page.currency)}</span>}
          {row.value !== null && !page.currency && <span className="text-ink-2"> · {row.value.toLocaleString('en-US')}</span>}
        </p>
        <p className="text-sm font-medium">{stateText(row)}</p>
      </div>
      <p className="text-xs text-ink-3">{who ?? COPY.REGISTERED_ON(dayLabel(row.registeredOn))}</p>
      <Standing row={row} page={page} today={today} />
      {/* Only the person's own rows, while they wait: those carry their stamp, in their own list and in the company-wide
          list that takes its place (ruling F3); no other row has one. */}
      {row.state === 'waiting' && row.updatedAt !== undefined && <WithdrawRegistration id={row.id} updatedAt={row.updatedAt} />}
    </>
  );
  const ROW = 'grid gap-0.5 px-3 py-2';
  return row.deal && who === undefined
    ? <DealRowAnchor dealId={row.deal.id} className={ROW}>{content}</DealRowAnchor>
    : <li className={ROW}>{content}</li>;
}

function List({ rows, page, today }: { rows: MyRegistration[]; page: PartnerPage; today: string }) {
  if (rows.length === 0) return <p className="mt-2 text-sm text-ink-2">{COPY.MY_REGISTRATIONS_EMPTY}</p>;
  return (
    <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-surface">
      {rows.map((row) => <RegistrationRow key={row.id} row={row} page={page} today={today} />)}
    </ul>
  );
}

/**
 * "Your registrations": the person's own, newest first, with where each stands. With two or more partner types signed, a
 * heading per type. `today` is the owner's date, so what the server shows and what the browser shows agree.
 */
export function MyRegistrations({ page, registrations, today }: { page: PartnerPage; registrations: MyRegistration[]; today: string }) {
  // A type is shown when it takes registrations or has a row: every row the command answered is shown, and a closed type
  // (never signed, so 'ended') with nothing of the person's is no empty heading.
  const shown = page.partnerTypes.filter((type) => type.block === null || registrations.some((row) => row.partnerId === type.partnerId));
  return (
    <section className="mt-8">
      {/* Focusable for the focus's place after a refusal, when the deal is gone from the fresh read. */}
      <h2 id={MY_REGISTRATIONS_HEADING_ID} tabIndex={-1} className="text-sm font-semibold outline-none">{COPY.MY_REGISTRATIONS}</h2>
      {shown.length < 2 ? (
        <List rows={registrations} page={page} today={today} />
      ) : (
        shown.map((type) => (
          <div key={type.partnerId} role="group" aria-labelledby={`registrations-${type.partnerId}`} className="mt-3">
            <h3 id={`registrations-${type.partnerId}`} className="text-xs font-medium text-ink-3">{PARTNER_TYPE_LABELS[type.partnerType]}</h3>
            <List rows={registrations.filter((row) => row.partnerId === type.partnerId)} page={page} today={today} />
          </div>
        ))
      )}
    </section>
  );
}
