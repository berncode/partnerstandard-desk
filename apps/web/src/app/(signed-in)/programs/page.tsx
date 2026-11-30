import { COPY } from '@partner-desk/copy';
import { Layers, Plus } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { buttonVariants } from '@/ui/button';
import { ProgramsLoader } from './programs-loader';
import { CardsLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { NotForViewer } from '@/not-for-viewer';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_PROGRAMS };
// Copy and Delete write to Google, which can take a while (Recruitment's rule for every page that saves).
export const maxDuration = 60;

/** The company's programs (owner, 2026-10-30), like Markets. The session is read only inside the Suspense child. */
export default function ProgramsPage() {
  return (
    <div>
      <PageHeader
        icon={<Layers className="h-3.5 w-3.5" />}
        title={COPY.NAV_PROGRAMS}
        subtitle={COPY.PROGRAMS_PAGE_SUBTITLE}
        actions={(
          <NotForViewer>
            <Link href="/programs/new" className={buttonVariants({ variant: 'primary', size: 'sm' })}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {COPY.NAV_ADD_PROGRAM}
            </Link>
          </NotForViewer>
        )}
      />
      <Suspense fallback={<CardsLoading />}>
        <WithStorage><ProgramsLoader /></WithStorage>
      </Suspense>
    </div>
  );
}
