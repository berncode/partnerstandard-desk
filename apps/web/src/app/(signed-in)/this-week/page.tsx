import { COPY } from '@partner-desk/copy';
import { CalendarDays } from 'lucide-react';
import { Suspense } from 'react';
import { ThisWeekLoader } from './this-week-loader';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_THIS_WEEK };

/**
 * The home page after sign-in (reviews spec 4.1): reviews coming up, partnerships that need you, activities due and
 * partners waiting in Recruitment. The session and the clock are read only inside the Suspense child, so the page
 * around it is a static shell (cache components).
 */
export default function ThisWeekPage() {
  return (
    <div className="-mx-4 -my-5 min-h-[calc(100%+2.5rem)] bg-work-area px-4 py-5 sm:-mx-7 sm:px-7 print:m-0 print:min-h-0 print:p-0">
      <PageHeader
        icon={<CalendarDays className="h-3.5 w-3.5" />}
        title={COPY.NAV_THIS_WEEK}
        subtitle={COPY.WEEK_SUBTITLE}
      />
      <Suspense fallback={<StackLoading count={4} />}>
        <WithStorage><ThisWeekLoader /></WithStorage>
      </Suspense>
    </div>
  );
}
