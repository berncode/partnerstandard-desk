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
    <div>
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
