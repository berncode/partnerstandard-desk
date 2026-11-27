// One review summary in the one view, by its MAP and review ids (never a token), as its summary link shows it. Outside
// the app's frame: no sidebar, no Google sign-in.
import { COPY } from '@partner-desk/copy';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LinkFrame } from '../../../../c/link-frame';
import { KindPage } from '../../../kinds';
import { SummaryOfReview } from '../../../reviews-body';

// The title names the PDF the browser saves, as the summary link's page does.
export const metadata: Metadata = { title: COPY.SUMMARY_TITLE, robots: { index: false, follow: false } };

export default function PartnerSummaryPage({ params }: PageProps<'/p/reviews/[mapId]/[reviewId]'>) {
  return (
    <LinkFrame wide>
      <Suspense fallback={<div className="h-48" aria-busy="true" />}>
        {/* The address is read inside the Suspense child (cache components), with the person's own read. */}
        <KindPage kind="reviews" body={async ({ read }) => {
          const { mapId, reviewId } = await params;
          return SummaryOfReview({ read, mapId, reviewId });
        }} />
      </Suspense>
    </LinkFrame>
  );
}
