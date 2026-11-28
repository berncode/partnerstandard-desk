// The question a partner category asks of each review area (operating models, decision 9): one short line right under
// the area's title, in the prep, the held review and the present view. Never in a summary and never on /p; nothing for
// Other, which has no model.
//
// [builder's call] The component takes the category as a prop, not from `useReview()`: the present view is rendered
// outside the review page's context. Cost: each caller passes `read.category`, which is what its scorecard reads too.
import { COPY } from '@partner-desk/copy';
import { OPERATING_MODELS, type ModelReviewArea } from '@partner-desk/method';
import type { PartnerCategory } from '@partner-desk/method';
import { cn } from '@/ui/cn';

export function ReviewQuestion({ category, area, large }: { category: PartnerCategory | null; area: ModelReviewArea; large?: boolean }) {
  if (!category) return null;
  return (
    <p role="note" aria-label={COPY.REVIEW_QUESTION_LABEL} className={cn(large ? 'mt-2 text-base text-ink-2' : 'mb-3 text-[13px] text-ink-2')}>
      {OPERATING_MODELS[category].questions[area]}
    </p>
  );
}
