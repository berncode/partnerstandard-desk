import { COPY } from '@partner-desk/copy';
import { Suspense } from 'react';
import { OverviewLoader } from './overview-loader';
import { periodOf } from '@/overview/overview-links';
import { PeriodSelect } from '@/overview/period-select';
import { StackLoading } from '@/ui/loading';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_OVERVIEW };

/** The period the address names, in the header row: read only inside its Suspense child, as the loader reads it. */
async function Period({ searchParams }: { searchParams: PageProps<'/overview'>['searchParams'] }) {
  const { period } = await searchParams;
  return <PeriodSelect period={periodOf(period) ?? 'quarter'} />;
}

/**
 * The Overview, Strategy's first page: all the company's partners at once, for the period at the top right. The
 * session, the address and the clock are read only inside the Suspense children, so the page stays a static shell.
 */
export default function OverviewPage(props: PageProps<'/overview'>) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-xl font-semibold tracking-tight">{COPY.NAV_OVERVIEW}</h1>
          <p className="mt-1 text-sm text-ink-3">{COPY.OVERVIEW_SUBTITLE}</p>
        </div>
        <Suspense fallback={null}>
          <Period searchParams={props.searchParams} />
        </Suspense>
      </div>
      <Suspense fallback={<StackLoading count={4} />}>
        <WithStorage><OverviewLoader searchParams={props.searchParams} /></WithStorage>
      </Suspense>
    </div>
  );
}
