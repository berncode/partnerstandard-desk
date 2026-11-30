import { COPY } from '@partner-desk/copy';
import { BriefcaseBusiness, Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { buttonVariants } from '@/ui/button';
import { CasesLoader } from './cases-loader';
import { CardsLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { NotForViewer } from '@/not-for-viewer';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_BUSINESS_CASES };
// Copy and Delete write to Google, which can take a while (Recruitment's rule for every page that saves).
export const maxDuration = 60;

/** Every business case of the company (spec 6), like Programs. The session is read only inside the Suspense child. */
export default function BusinessCasesPage() {
  return (
    <div>
      <PageHeader
        icon={<BriefcaseBusiness className="h-3.5 w-3.5" />}
        title={COPY.NAV_BUSINESS_CASES}
        subtitle={COPY.CASES_PAGE_SUBTITLE}
        actions={(
          <NotForViewer>
            <Link href="/business-cases/new" className={buttonVariants({ variant: 'primary', size: 'sm' })}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {COPY.NEW_CASE}
            </Link>
          </NotForViewer>
        )}
      />
      <Suspense fallback={<CardsLoading />}>
        <WithStorage><CasesLoader /></WithStorage>
      </Suspense>
    </div>
  );
}
