'use client';

// The partner page's header, after the Recruitment app's: the partner type joins the website under the name; signing and the exit join the close area.
import { COPY } from '@partner-desk/copy';
import { operatingModelOf } from '@partner-desk/method';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EndArea } from './end-area';
import { usePartner } from './partner-context';
import { partnerRecommendation, showsRecommendation } from './partner-model';
import { RecommendationChip } from './recommendation-chip';
import { StageStepper } from './stage-stepper';

/** The open partner type: the advice, the stepper, and closing, signing or the exit. `remove`: Remove partner type, at the end of the last row. */
export function Header({ remove }: { remove?: ReactNode } = {}) {
  const { partner } = usePartner();
  const recommendation = showsRecommendation(partner) ? partnerRecommendation(partner) : null;
  const model = operatingModelOf(partner.partnerType);
  return (
    <div data-testid="type-header" className="grid gap-2.5 rounded-lg border border-line bg-surface p-3.5">
      {/* [builder's call] plan decision 1: the link to the model starts the first row and the chip ends it; the row shows when
          either is there. Cost if wrong: moving the link is one line here and in the tests. It shows read only too (it only reads). */}
      {(model || recommendation) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {model ? (
            <Link href={`/operating-models/${model.category}`}
              className="rounded text-xs font-medium text-brand-strong underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-brand">
              {COPY.OPERATING_MODEL_NAME(model.title)}
            </Link>
          ) : <span />}
          {recommendation && <RecommendationChip recommendation={recommendation} />}
        </div>
      )}
      <StageStepper />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-56"><EndArea /></div>
        {remove}
      </div>
    </div>
  );
}
