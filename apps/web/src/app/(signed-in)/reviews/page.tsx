import { COPY } from '@partner-desk/copy';
import { CalendarCheck } from 'lucide-react';
import { Suspense } from 'react';
import { ReviewsLoader } from './reviews-loader';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_REVIEWS };

/**
 * Every partner review of the company (reviews spec 6): the ones coming up first, then prep started, then the held
 * ones. The session is read only inside the Suspense child.
 */
export default function ReviewsPage() {
  return (
    <div>
      <PageHeader
        icon={<CalendarCheck className="h-3.5 w-3.5" />}
        title={COPY.NAV_REVIEWS}
        subtitle={COPY.REVIEWS_SUBTITLE}
      />
      <Suspense fallback={<StackLoading count={2} />}>
        <WithStorage><ReviewsLoader /></WithStorage>
      </Suspense>
    </div>
  );
}
