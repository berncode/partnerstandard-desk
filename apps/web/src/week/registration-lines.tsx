'use client';

// This week's list of registrations that wait for the company's answer: one line each with the partner and the customer,
// and when the answer is due, in the owner's time zone. A line opens that registration on the Deals page, where it is
// answered. The lines are dense rows, like the other sections'.
import type { WeekRegistration } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { timeIn } from '@/ui/dates';
import { WeekLink } from './week-link';

export function RegistrationLines({ lines, limit, timeZone }: { lines: readonly WeekRegistration[]; limit: number; timeZone: string }) {
  return (
    <ul className="divide-y divide-line">
      {lines.slice(0, limit).map((line) => {
        const when = timeIn(line.answerBy, timeZone);
        return (
          <li key={line.registrationId}>
            <WeekLink
              href={`/deals?registration=${line.registrationId}`}
              name={`${line.partnerName} · ${line.customer}`}
              detail={line.late ? <span className="font-medium text-warn">{COPY.WEEK_ANSWER_LATE(when)}</span> : COPY.WEEK_ANSWER_BY(when)}
            />
          </li>
        );
      })}
    </ul>
  );
}
