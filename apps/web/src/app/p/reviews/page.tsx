// Review summaries in the one view of a person at a partner: the summaries sent to their company. Outside the app's
// frame: no sidebar, no Google sign-in.
import { COPY } from '@partner-desk/copy';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LinkFrame } from '../../c/link-frame';
import { KindPage } from '../kinds';

export const metadata: Metadata = { title: COPY.PARTNER_PAGE_TITLE, robots: { index: false, follow: false } };

export default function PartnerReviewsPage() {
  return (
    <LinkFrame wide>
      <Suspense fallback={<div className="h-48" aria-busy="true" />}>
        <KindPage kind="reviews" />
      </Suspense>
    </LinkFrame>
  );
}
