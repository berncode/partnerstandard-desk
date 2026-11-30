import { COPY } from '@partner-desk/copy';
import { Copy, Plus, Store } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';
import { buttonVariants } from '@/ui/button';
import { MarketsLoader } from './markets-loader';
import { CardsLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { NotForViewer } from '@/not-for-viewer';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.MARKETS_PAGE_TITLE };
// Archiving writes nothing to Google, but the page shares the saving pages' limit (Recruitment's rule).
export const maxDuration = 60;

// The session and the address are read only inside the Suspense child, so the page itself stays a static shell.
export default function MarketsPage(props: PageProps<'/markets'>) {
  return (
    <div>
      <PageHeader
        icon={<Store className="h-3.5 w-3.5" />}
        title={COPY.MARKETS_PAGE_TITLE}
        subtitle={COPY.MARKETS_PAGE_SUBTITLE}
        actions={(
          <NotForViewer>
            <Link href="/markets/copy" className={buttonVariants({ size: 'sm' })}>
              <Copy className="h-3.5 w-3.5" aria-hidden />
              {COPY.COPY_FROM_ANOTHER_MARKET}
            </Link>
            <Link href="/markets/new" className={buttonVariants({ variant: 'primary', size: 'sm' })}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {COPY.NEW_MARKET}
            </Link>
          </NotForViewer>
        )}
      />
      <Suspense fallback={<CardsLoading />}>
        <WithStorage><MarketsLoader searchParams={props.searchParams} /></WithStorage>
      </Suspense>
    </div>
  );
}
