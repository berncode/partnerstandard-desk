'use client';

// The Overview's period, at the top right of its header row (plan decision 6): This quarter, Last quarter, Last 12
// months. It lives in the address, so a link, Back and a reload keep it; a choice replaces the address, as the Partners
// filters do, and the page reads the Overview again for it.
import { OVERVIEW_PERIODS, type OverviewPeriod } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useOptimistic, useTransition } from 'react';
import { cn } from '@/ui/cn';
import { controlClass } from '@/ui/control';
import { overviewAddress, periodOf } from './overview-links';

export function PeriodSelect({ period }: { period: OverviewPeriod }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // The choice shows while the page reads the Overview again, then the address's period. One select throughout, so
  // the focus stays on it: Next.js keeps the page across a change of the address's period.
  const [shown, setShown] = useOptimistic(period);
  return (
    <select value={shown} aria-label={COPY.OVERVIEW_PERIOD} aria-busy={pending || undefined}
      className={cn(controlClass, 'w-auto max-w-full')}
      onChange={(e) => {
        const next = periodOf(e.target.value) ?? 'quarter';
        startTransition(() => {
          setShown(next);
          router.replace(overviewAddress(next));
        });
      }}>
      {OVERVIEW_PERIODS.map((p) => <option key={p} value={p}>{COPY.OVERVIEW_PERIOD_CHOICES[p]}</option>)}
    </select>
  );
}
