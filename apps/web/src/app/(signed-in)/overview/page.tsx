import { COPY } from '@partner-desk/copy';
import { LayoutDashboard } from 'lucide-react';
import { Suspense } from 'react';
import { OverviewLoader } from './overview-loader';
import { periodOf } from '@/overview/overview-links';
import { PeriodSelect } from '@/overview/period-select';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_OVERVIEW };
// Its block reads the CRM's totals and saves them to Google, which can take a while (Recruitment's rule for every page
// that saves).
export const maxDuration = 60;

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
    <div>
      <PageHeader
        icon={<LayoutDashboard className="h-3.5 w-3.5" />}
        title={COPY.NAV_OVERVIEW}
        subtitle={COPY.OVERVIEW_SUBTITLE}
        actions={(
          <Suspense fallback={null}>
            <Period searchParams={props.searchParams} />
          </Suspense>
        )}
      />
      <Suspense fallback={<StackLoading count={4} />}>
        <WithStorage><OverviewLoader searchParams={props.searchParams} /></WithStorage>
      </Suspense>
    </div>
  );
}
