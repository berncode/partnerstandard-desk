'use client';

// This week's list of registrations that wait for the company's answer: one line each with the partner and the customer,
// and when the answer is due, in the owner's time zone. A line opens that registration on the Deals page, where it is
// answered. The lines are dense rows, like the other sections'.
import type { WeekRegistration } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { ChevronRight } from 'lucide-react';
import { timeIn } from '@/ui/dates';
import { AppLink } from '@/ui/preview';

const LINE = 'group -mx-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-[5px] px-2 py-2 text-[13px] outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-brand';

export function RegistrationLines({ lines, limit, timeZone }: { lines: readonly WeekRegistration[]; limit: number; timeZone: string }) {
  return (
    <ul className="divide-y divide-line">
      {lines.slice(0, limit).map((line) => {
        const when = timeIn(line.answerBy, timeZone);
        return (
          <li key={line.registrationId}>
            <AppLink href={`/deals?registration=${line.registrationId}`} className={LINE}>
              <span className="min-w-0 font-medium text-ink break-words">{line.partnerName} · {line.customer}</span>
              <span className={`inline-flex items-center gap-1.5 text-xs tabular-nums ${line.late ? 'text-warn' : 'text-ink-3'}`}>
                <span>{line.late ? COPY.WEEK_ANSWER_LATE(when) : COPY.WEEK_ANSWER_BY(when)}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-3/70 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-2" aria-hidden />
              </span>
            </AppLink>
          </li>
        );
      })}
    </ul>
  );
}
