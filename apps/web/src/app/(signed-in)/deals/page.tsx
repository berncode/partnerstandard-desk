import { COPY } from '@partner-desk/copy';
import { Suspense } from 'react';
import { DealsLoader } from './deals-loader';
import { DEALS_HEADING_ID } from '@/deals/deals-heading';
import { StackLoading } from '@/ui/loading';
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
    <div className="grid gap-4">
      <div className="min-w-0">
        <h1 id={DEALS_HEADING_ID} tabIndex={-1} className="text-xl font-semibold tracking-tight outline-none">{COPY.NAV_DEALS}</h1>
        <p className="mt-1 text-sm text-ink-3">{COPY.DEALS_SUBTITLE}</p>
      </div>
      <Suspense fallback={<StackLoading count={2} />}>
        <WithStorage><DealsLoader /></WithStorage>
      </Suspense>
    </div>
  );
}
