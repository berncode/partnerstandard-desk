// One Mutual Action Plan in the one view, by its address (a person in two partner types' plans opens each from the
// list). Outside the app's frame: no sidebar, no Google sign-in.
import { COPY } from '@partner-desk/copy';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LinkFrame } from '../../../c/link-frame';
import { KindPage } from '../../kinds';
import { PlanOfMap } from '../../plan-body';

export const metadata: Metadata = { title: COPY.PARTNER_PAGE_TITLE, robots: { index: false, follow: false } };

export default function PartnerPlanOfMapPage({ params }: PageProps<'/p/plan/[mapId]'>) {
  return (
    <LinkFrame wide>
      <Suspense fallback={<div className="h-48" aria-busy="true" />}>
        {/* The address is read inside the Suspense child (cache components), with the person's own read. */}
        <KindPage kind="plan" body={async ({ read }) => PlanOfMap({ read, mapId: (await params).mapId })} />
      </Suspense>
    </LinkFrame>
  );
}
