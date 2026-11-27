'use client';

// This week's list of registrations that wait for the company's answer: one line each with the partner and the customer,
// and when the answer is due, in the owner's time zone. A line opens that registration on the Deals page, where it is
// answered. The lines are dense rows, like the other sections'.
import type { WeekRegistration } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { timeIn } from '@/ui/dates';
import { AppLink } from '@/ui/preview';

const LINE = 'flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded py-2.5 outline-none hover:text-brand-strong focus-visible:ring-2 focus-visible:ring-brand';

export function RegistrationLines({ lines, limit, timeZone }: { lines: readonly WeekRegistration[]; limit: number; timeZone: string }) {
  return (
    <ul className="divide-y divide-line">
      {lines.slice(0, limit).map((line) => {
        const when = timeIn(line.answerBy, timeZone);
        return (
          <li key={line.registrationId}>
            <AppLink href={`/deals?registration=${line.registrationId}`} className={LINE}>
              <span className="min-w-0 font-medium break-words">{line.partnerName} · {line.customer}</span>
              <span className={line.late ? 'text-sm text-warn' : 'text-sm text-ink-3'}>
                {line.late ? COPY.WEEK_ANSWER_LATE(when) : COPY.WEEK_ANSWER_BY(when)}
              </span>
            </AppLink>
          </li>
        );
      })}
    </ul>
  );
}
