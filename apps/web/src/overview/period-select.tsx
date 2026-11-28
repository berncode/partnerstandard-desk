'use client';

// The Overview's period, at the top right of its header row (plan decision 6): This quarter, Last quarter, Last 12
// months. It lives in the address, so a link, Back and a reload keep it; a choice replaces the address, as the Partners
// filters do, and the page reads the Overview again for it.
import { OVERVIEW_PERIODS, type OverviewPeriod } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { cn } from '@/ui/cn';
import { controlClass } from '@/ui/control';
import { overviewAddress, periodOf } from './overview-links';

export function PeriodSelect({ period }: { period: OverviewPeriod }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Uncontrolled, so the choice shows while the page reads again; a new period from the address starts it afresh.
  return (
    <select key={period} defaultValue={period} aria-label={COPY.OVERVIEW_PERIOD} aria-busy={pending || undefined}
      className={cn(controlClass, 'w-auto max-w-full')}
      onChange={(e) => {
        const next = periodOf(e.target.value) ?? 'quarter';
        startTransition(() => router.replace(overviewAddress(next)));
      }}>
      {OVERVIEW_PERIODS.map((p) => <option key={p} value={p}>{COPY.OVERVIEW_PERIOD_CHOICES[p]}</option>)}
    </select>
  );
}
