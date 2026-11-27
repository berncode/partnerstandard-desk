// The present view of the plan in the one view: the plan read only, to hold a meeting or print, as the plan link's
// present view (`/m/{mapId}/present`) shows it. Outside the app's frame: no sidebar, no Google sign-in.
import { COPY } from '@partner-desk/copy';
import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { LinkFrame } from '@/app/c/link-frame';
import { PresentView } from '@/maps/present/present-view';
import { PrintButton } from '@/maps/present/print-button';
import { planPath } from '@/server/partner-session';
import { buttonVariants } from '@/ui/button';
import { cn } from '@/ui/cn';
import { BlockLoading } from '@/ui/loading';
import { readPlanFor } from '../../../plan-body';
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

/**
 * The same reads as the plan's page (`readView`, then `readPlanFor`), so a person signed out, with access gone or with a
 * plan no longer shared ends up where the plan's page sends them. [builder's call] No view frame around it, as the plan
 * link's present view has no banner, so it prints clean; its Back link returns to the plan in the view. Costs if wrong:
 * the frame's one header row.
 */
async function PlanPresentLoader({ params }: { params: Promise<{ mapId: string }> }) {
  const { mapId } = await params;
  const read = await readView();
  if (read.kind === 'unavailable') return <ViewUnavailable />;
  const found = await readPlanFor(read, mapId);
  if (found.kind === 'note') return found.note;
  const { plan, today } = found;
  const { person } = read;
  return (
    <>
      <div className="mx-auto mb-6 flex w-full max-w-5xl flex-wrap items-center gap-2 print:hidden">
        <Link href={planPath(mapId)} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-ml-2')}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          {COPY.MAP_BACK_TO_MAP}
        </Link>
        <div className="ml-auto"><PrintButton /></div>
      </div>
      <PresentView
        plan={{ ...plan.read.value, info: plan.read.info }} today={today} lastEventAt={plan.read.lastProgressAt}
        ourName={person.ourName} ownerName={person.ownerName}
      />
    </>
  );
}
