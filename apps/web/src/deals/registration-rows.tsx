'use client';

// The registrations of the people at the partners, as rows on the Deals page: the ones that wait for the company's
// answer (on top, with Accept and Decline) and the declined ones (under the filter Declined). A registration is never a
// deal row: a deal exists only once it was accepted. Dense rows, like the page's deal rows.
import { dayLabel, type Currency, type Registration } from '@partner-desk/core';
import { COPY, DECLINE_REASON_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import type { Ref } from 'react';
import { dealValue } from '@/deals/deal-row';
import type { DealPartner } from '@/deals/deals-page';
import { Button } from '@/ui/button';

export type DealPerson = { id: string; name: string };

/** Who registered it and when, in the owner's words; the person may be gone from People since. */
export function registeredBy(row: Registration, people: readonly DealPerson[]): string {
  const person = people.find((p) => p.id === row.registeredById);
  const date = dayLabel(row.registeredOn);
  return person ? COPY.REGISTERED_BY(person.name, date) : COPY.REGISTERED_BY_GONE(date);
}

/** The partner's name and type, or the removed-partner words. */
function Partner({ partner }: { partner: DealPartner | undefined }) {
  return partner ? (
    <p className="break-words"><span className="font-medium">{partner.company}</span> <span className="text-xs text-ink-3">{PARTNER_TYPE_LABELS[partner.partnerType]}</span></p>
  ) : (
    <p className="font-medium text-ink-3">{COPY.DEALS_REMOVED_PARTNER}</p>
  );
}

function Customer({ row, currency }: { row: Registration; currency: Currency | null }) {
  return (
    <div className="min-w-0">
      <p className="font-medium break-words">{row.customer}</p>
      {row.name && <p className="text-xs text-ink-3 break-words">{row.name}</p>}
      {row.value !== null && <p className="text-xs tabular-nums text-ink-2">{dealValue(row.value, currency)}</p>}
    </div>
  );
}

const LIST = 'divide-y divide-line rounded-xl border border-line bg-surface';
const ROW = 'grid items-start gap-x-4 gap-y-1 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_auto]';

/** Registrations that wait, the earlier answer first. Accept and Decline open the answer of that registration. */
export function WaitingRegistrations({ rows, partners, people, currency, canAnswer, onAnswer, headingRef }: {
  rows: readonly Registration[]; partners: readonly DealPartner[]; people: readonly DealPerson[]; currency: Currency | null;
  /** False for a viewer: the rows show, with no way to answer. */
  canAnswer: boolean; onAnswer: (id: string) => void;
  /** The group's heading, where focus goes once an answer took a row away. */
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => a.answerBy.localeCompare(b.answerBy));
  return (
    <section className="grid gap-1.5">
      <h2 ref={headingRef} tabIndex={-1} className="text-sm font-semibold outline-none">{COPY.REGISTRATIONS_WAITING}</h2>
      <ul aria-label={COPY.REGISTRATIONS_WAITING} className={LIST}>
        {sorted.map((row) => (
          <li key={row.id} className={ROW}>
            <Customer row={row} currency={currency} />
            <div className="min-w-0">
              <Partner partner={partners.find((p) => p.id === row.partnerId)} />
              <p className="text-xs text-ink-3">{registeredBy(row, people)}</p>
              <p className="text-ink-2 break-words">{COPY.REGISTRATION_WORK(row.workDone)}</p>
            </div>
            {canAnswer && (
              <div className="flex items-start gap-2 sm:justify-end">
                <Button size="sm" variant="primary" onClick={() => onAnswer(row.id)}>{COPY.REGISTRATION_ACCEPT}</Button>
                <Button size="sm" onClick={() => onAnswer(row.id)}>{COPY.REGISTRATION_DECLINE}</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Declined registrations with their reason, the company's line and the day. Nothing to do on a row. */
export function DeclinedRegistrations({ rows, partners, people, currency }: {
  rows: readonly Registration[]; partners: readonly DealPartner[]; people: readonly DealPerson[]; currency: Currency | null;
}) {
  if (rows.length === 0) return <p className="text-sm text-ink-3">{COPY.REGISTRATIONS_DECLINED_EMPTY}</p>;
  const sorted = [...rows].sort((a, b) => (b.answeredOn ?? '').localeCompare(a.answeredOn ?? ''));
  return (
    <ul aria-label={COPY.DEALS_FILTER_DECLINED} className={LIST}>
      {sorted.map((row) => (
        <li key={row.id} className={ROW}>
          <Customer row={row} currency={currency} />
          <div className="min-w-0">
            <Partner partner={partners.find((p) => p.id === row.partnerId)} />
            <p className="text-xs text-ink-3">{registeredBy(row, people)}</p>
          </div>
          <div className="min-w-0 sm:text-right">
            {row.reason && <p className="break-words">{DECLINE_REASON_LABELS[row.reason]}</p>}
            {row.note && <p className="text-ink-2 break-words">{row.note}</p>}
            {row.answeredOn && <p className="text-xs text-ink-3">{COPY.DECLINED_ON(dayLabel(row.answeredOn))}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
