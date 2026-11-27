// The Mutual Action Plan in the one view (`/p/plan`, `/p/plan/{mapId}`, partner access part 2): the plan link's own page
// (`LinkMapPage`, through `PlanInViewPage`), with the view's save and Present, read for the session's person through
// `readPlanInView`. One plan shows in place; two or more are listed by partner type. `forbidden` ends the session; a
// plan no longer shared says so in the frame; a file that can't be used says the plan can't be reached, and the session
// stays.
import { ownerToday, readPlanInView, type PlanInView, type PlanInViewResult } from '@partner-desk/commands';
import type { IsoDate } from '@partner-desk/core';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { PresentView } from '@/maps/present/present-view';
import { PrintButton } from '@/maps/present/print-button';
import { snapshotOf } from '@/maps/remote';
import { linkMapPath } from '@/server/map-session';
import { planPath, planPresentPath, VIEW_PATHS } from '@/server/partner-session';
import { currentLinkHolder, pauseMapForAuth } from '@/server/runtime';
import { buttonVariants } from '@/ui/button';
import { cn } from '@/ui/cn';
import { PlanInViewPage } from './plan-in-view';
import { BackLink, endIfForbidden, guarded, NotShared, ViewFrame, ViewNote, type ViewRead } from './view';

type Ready = Extract<ViewRead, { kind: 'ready' }>;

/**
 * The plan of `mapId` as the person may see it now, or the note in its place. `forbidden` ends the session and goes to
 * `/p?access=off`. [builder's call] (decision 5) A plan the view doesn't recognize, in a browser that holds that plan's own
 * session, goes to the plan link's page `/m/{mapId}`, where the plan link still works. Costs if wrong: one redirect.
 * [builder's call] A malformed address reads as a plan no longer shared, never an error page. Costs if wrong: one case.
 */
export async function readPlanFor(read: Ready, mapId: string): Promise<{ kind: 'ready'; plan: PlanInView; today: IsoDate } | { kind: 'note'; note: ReactNode }> {
  const { person } = read;
  const out: PlanInViewResult<PlanInView> = await guarded(() => readPlanInView(person.deps, person.actor, { mapId }));
  if (out.ok) return { kind: 'ready', plan: out.value, today: await ownerToday(person.deps, person.actor.userId) };
  await endIfForbidden(read, out);
  if (out.error === 'not_found' || out.error === 'invalid') {
    if ((await currentLinkHolder(mapId)).kind === 'active') redirect(linkMapPath(mapId));
    return { kind: 'note', note: <ViewNote title={PARTNER_VIEW_LABELS.plan} text={COPY.PARTNER_PLAN_GONE} /> };
  }
  // The owner's Google access is broken on the plan's own file: that MAP's emails pause and its owner is told, once (as
  // the plan link's page). Only for the MAP the command names (`pauseMapId`), which it gives for a plan it has shown to
  // be the person's: the address can name any company's plan, and an `auth` from the person's own check names none.
  if (out.pauseMapId) pauseMapForAuth(out.pauseMapId);
  return { kind: 'note', note: <ViewNote title={PARTNER_VIEW_LABELS.plan} text={COPY.LINK_MAP_UNAVAILABLE} /> };
}

/**
 * The plan of `mapId` in the view: the plan link's page, keyed by the read's own time so a fresh read replaces what a
 * page kept alive holds. The person's side and name are their plan link's and the MAP's People's, as on `/m`. For a
 * person in two or more plans, the way back to their list is above the plan and above its note, as for a case or a
 * summary; with one plan, the plan is the list's page itself.
 */
export async function PlanOfMap({ read, mapId }: { read: Ready; mapId: string }): Promise<ReactNode> {
  const back = read.view.plans.length > 1 ? <BackLink href={VIEW_PATHS.plan}>{COPY.PARTNER_BACK_PLANS}</BackLink> : null;
  const found = await readPlanFor(read, mapId);
  if (found.kind === 'note') return back ? <>{back}{found.note}</> : found.note;
  const { plan, today } = found;
  const page = (
    <PlanInViewPage
      key={plan.readAt}
      mapId={mapId}
      initial={snapshotOf(plan.read)}
      today={today}
      actor={{ kind: 'link', personId: plan.personId, side: 'partner', name: plan.name }}
      ownerName={read.person.ownerName}
      ourName={read.person.ourName}
      readOnly={plan.read.record.stage === 'exit'}
      presentHref={planPresentPath(mapId)}
    />
  );
  return back ? <>{back}{page}</> : page;
}

/** `/p/plan`: the one plan in place, or, for a person in two partner types' plans, one row per partner type. */
export async function PlanBody({ read }: { read: Ready }): Promise<ReactNode> {
  const { plans } = read.view;
  if (plans.length === 1) return PlanOfMap({ read, mapId: plans[0]!.mapId });
  return (
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{COPY.PARTNER_PLANS_TITLE}</h1>
      <ul className="mt-4 divide-y divide-line rounded-lg border border-line bg-surface">
        {plans.map((plan) => (
          <li key={plan.mapId} className="relative px-3 py-2 hover:bg-surface-2">
            <Link href={planPath(plan.mapId)}
              className="w-fit rounded text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:underline focus-visible:ring-2 focus-visible:ring-brand">
              {PARTNER_TYPE_LABELS[plan.partnerType]}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * `/p/plan/{mapId}/present`: the plan read only, as the plan link's present view shows it. It answers as the plan's page
 * does: a person whose menu has no plan gets the not-shared note in the frame (never the plan's own answers or the
 * redirect to `/m`), else `readPlanFor`, whose notes show in the frame too. [builder's call] No view frame around the plan itself, as the plan link's present
 * view has no banner, so it prints clean; its Back link returns to the plan in the view. Costs if wrong: the frame's one
 * header row.
 */
export async function PlanPresent({ read, mapId }: { read: Ready; mapId: string }): Promise<ReactNode> {
  if (!read.view.kinds.includes('plan')) return <NotShared view={read.view} kind="plan" />;
  const found = await readPlanFor(read, mapId);
  // A note goes inside the frame, as the plan's page shows it (`KindPage`).
  if (found.kind === 'note') return <ViewFrame view={read.view} current="plan">{found.note}</ViewFrame>;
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
