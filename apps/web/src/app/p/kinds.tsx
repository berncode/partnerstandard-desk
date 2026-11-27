// The pages of the one view, kind by kind.
import type { ViewKind } from '@partner-desk/core';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { CasesBody } from './cases-body';
import { DealsBody } from './deals-body';
import { PlanBody } from './plan-body';
import { ReviewsBody } from './reviews-body';
import { readView, ViewFrame, ViewUnavailable, type ViewRead } from './view';

/** A kind's page under the frame, read for the person `read` holds. */
export type KindBody = (props: { read: Extract<ViewRead, { kind: 'ready' }> }) => Promise<ReactNode>;

export const KIND_BODIES: Partial<Record<ViewKind, KindBody>> = { deals: DealsBody, plan: PlanBody, cases: CasesBody, reviews: ReviewsBody };

/**
 * One page of the view, as the Suspense child inside `LinkFrame wide` (cookies are read here): the frame, and the kind's
 * body (`body`, else `KIND_BODIES[kind]`), or the not-shared note in the frame for a kind the person may not open now.
 * That note never shows another person's data and is never an error page or a redirect (decision 6).
 */
export async function KindPage({ kind, body }: { kind: ViewKind; body?: KindBody }): Promise<ReactNode> {
  const read = await readView();
  if (read.kind === 'unavailable') return <ViewUnavailable />;
  if (!read.view.kinds.includes(kind)) {
    return (
      <ViewFrame view={read.view} current={kind}>
        <h1 className="text-xl font-semibold tracking-tight">{PARTNER_VIEW_LABELS[kind]}</h1>
        <p className="mt-2 text-ink-2">{COPY.PARTNER_VIEW_NOT_SHARED}</p>
      </ViewFrame>
    );
  }
  const Body = body ?? KIND_BODIES[kind];
  // A kind with no page yet has no address either: Next.js answers not found.
  if (!Body) notFound();
  return <ViewFrame view={read.view} current={kind}>{await Body({ read })}</ViewFrame>;
}
