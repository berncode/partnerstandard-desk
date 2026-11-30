import { COPY } from '@partner-desk/copy';
import { ListChecks } from 'lucide-react';
import { Suspense } from 'react';
import { PlansLoader } from './plans-loader';
import { CardsLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_PLANS };

/**
 * Every MAP of the company (spec 5.1, 6), like the MAP app's dashboard: plans that need attention first. The session is
 * read only inside the Suspense child.
 */
export default function PlansPage() {
  return (
    <div>
      <PageHeader
        icon={<ListChecks className="h-3.5 w-3.5" />}
        title={COPY.NAV_PLANS}
        subtitle={COPY.PLANS_SUBTITLE}
      />
      <Suspense fallback={<CardsLoading />}>
        <WithStorage><PlansLoader /></WithStorage>
      </Suspense>
    </div>
  );
}
