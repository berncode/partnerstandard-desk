// The present view of the plan in the one view: the plan read only, to hold a meeting or print, as the plan link's
// present view (`/m/{mapId}/present`) shows it. Outside the app's frame: no sidebar, no Google sign-in.
import { COPY } from '@partner-desk/copy';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { LinkFrame } from '@/app/c/link-frame';
import { BlockLoading } from '@/ui/loading';
import { PlanPresent } from '../../../plan-body';
import { readView, ViewUnavailable } from '../../../view';

export const metadata: Metadata = { title: COPY.MAP_PRESENT, robots: { index: false, follow: false } };

export default function PartnerPlanPresentPage({ params }: PageProps<'/p/plan/[mapId]/present'>) {
  return (
    <LinkFrame wide>
      <Suspense fallback={<BlockLoading className="mx-auto w-full max-w-5xl" />}>
        <PlanPresentLoader params={params} />
      </Suspense>
    </LinkFrame>
  );
}

/** The person's own read (`readView`), then the plan's present view as the plan's page would answer (`PlanPresent`). */
async function PlanPresentLoader({ params }: { params: Promise<{ mapId: string }> }) {
  const { mapId } = await params;
  const read = await readView();
  if (read.kind === 'unavailable') return <ViewUnavailable />;
  return PlanPresent({ read, mapId });
}
