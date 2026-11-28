'use client';

// The partner page's header, after the Recruitment app's: the partner type joins the website under the name; signing and the exit join the close area.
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
  return (
    <div data-testid="type-header" className="grid gap-3 rounded-xl border border-line bg-surface p-4">
      {recommendation && (
        <div className="flex justify-end">
          <RecommendationChip recommendation={recommendation} />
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
