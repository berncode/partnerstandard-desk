import { COPY } from '@partner-desk/copy';
import { Handshake } from 'lucide-react';
import { Suspense } from 'react';
import { DealsLoader } from './deals-loader';
import { DEALS_HEADING_ID } from '@/deals/deals-heading';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.NAV_DEALS };
// Removing a deal saves to Google, which can take a while (Recruitment's rule for every page that saves).
export const maxDuration = 60;

/**
 * Every deal of every partner (the deals list's spec). The session is read only inside the Suspense child, as on the
 * Plans page.
 */
export default function DealsPage() {
  return (
    <div>
      <PageHeader
        icon={<Handshake className="h-3.5 w-3.5" />}
        title={COPY.NAV_DEALS}
        subtitle={COPY.DEALS_SUBTITLE}
        headingId={DEALS_HEADING_ID}
      />
      <Suspense fallback={<StackLoading count={2} />}>
        <WithStorage><DealsLoader /></WithStorage>
      </Suspense>
    </div>
  );
}
