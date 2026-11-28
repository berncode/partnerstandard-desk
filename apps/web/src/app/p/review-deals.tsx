// A held review's deal lines below its summary on the page of a person at the partner (the joint pipeline, part 2,
// decision 9): for a person with See all shared deals, the deals the review listed, as they stood when it was closed. Read
// only. Everything shown is a field of `readReviewDealsInView`'s answer, which holds no value; each line has the look of
// a shared deal's row (`shared-deals.tsx`), and its mark and day are the company's page's words (`dealLineTexts`). The
// summary's own link never shows these lines. No directive: it renders on the server, below `SummaryPage`.
import type { CommandResult, SharedReviewDealLine, SharedReviewDeals } from '@partner-desk/commands';
import { COPY, DEAL_STAGE_CHOICE_LABELS, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import { dealLineTexts, DealMark } from '@/reviews/deal-line-marks';
import { LIST } from './by-type';

const TITLE_ID = 'review-deals-title';

/**
 * One line, from the partner's side: both owners by their company's name, as on the shared deals; a line with nothing to
 * say is left out. The stage on the right, "since" below it. [builder's call] A won or lost line says its day in the
 * stage's place instead ("Won on …"), as the company's page does. Costs if wrong: the stage, then the day below it, as
 * on an open line (one branch).
 */
function LineItem({ line, companyName, partnerName }: { line: SharedReviewDealLine; companyName: string; partnerName: string }) {
  const { mark, day } = dealLineTexts(line);
  const closed = line.stage === 'won' || line.stage === 'lost';
  return (
    <li className="grid gap-0.5 px-3 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
          <p className="min-w-0 text-sm break-words">
            <span className="font-medium">{line.customer}</span>
            {line.name && <span className="text-ink-2"> · {line.name}</span>}
          </p>
          {mark && <DealMark text={mark} />}
        </div>
        <p className="text-sm font-medium">{closed && day !== null ? day : DEAL_STAGE_CHOICE_LABELS[line.stage]}</p>
      </div>
      {!closed && day !== null && <p className="text-xs text-ink-3">{day}</p>}
      {line.ourOwner && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_OWNER_LINE(companyName, line.ourOwner)}</p>}
      {line.partnerOwner && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_OWNER_LINE(partnerName, line.partnerOwner)}</p>}
      {line.nextStep && <p className="text-xs text-ink-2 break-words">{COPY.SHARED_NEXT_STEP(line.nextStep)}</p>}
    </li>
  );
}

function Lines({ title, lines, empty, companyName, partnerName }: {
  title: string; lines: SharedReviewDealLine[]; empty: string; companyName: string; partnerName: string;
}) {
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {lines.length === 0
        ? <p className="mt-2 text-sm text-ink-2">{empty}</p>
        : <ul className={LIST}>{lines.map((line) => <LineItem key={line.dealId} line={line} companyName={companyName} partnerName={partnerName} />)}</ul>}
    </div>
  );
}

/**
 * "Deals at this review" below the summary: the open deals, then those won or lost since the review before. [builder's
 * call] Its heading has the size of the summary's own section headings (`summary-view.tsx`), so it reads as one more part
 * of the same page. Costs if wrong: one class. Null (no See
 * all shared deals, or no line kept) shows nothing. [builder's call] A review that kept no line shows nothing either,
 * not the company's "No deals were listed at this review." (carried note, Task 4): the summary stands on its own, and
 * under every summary held before lines were kept the line would say nothing the person can use. Costs if wrong: one
 * branch in the command and one line here. A read that failed says it can't be shown, in the section's place, and the
 * summary above stays. [builder's call] (decision 9) Not on paper (`print:hidden`): a summary printed from the page is
 * the page its link prints. Costs if wrong: one class.
 */
export function ReviewDealsBelow({ answer, companyName, partnerName }: {
  answer: CommandResult<SharedReviewDeals | null>; companyName: string; partnerName: string;
}) {
  const lines = answer.ok ? answer.value : 'unavailable';
  if (lines === null) return null;
  return (
    <section aria-labelledby={TITLE_ID} className="mx-auto mt-10 w-full max-w-3xl border-t border-line pt-6 print:hidden">
      <h2 id={TITLE_ID} className="text-lg font-semibold tracking-tight">{COPY.PARTNER_REVIEW_DEALS_TITLE}</h2>
      {lines === 'unavailable' ? <p role="alert" className="mt-2 text-sm text-ink-2">{COPY.PARTNER_VIEW_UNAVAILABLE}</p> : (
        <>
          <p className="mt-1 text-sm text-ink-2">{COPY.PARTNER_REVIEW_DEALS_TEXT}</p>
          <Lines title={COPY.REVIEW_DEALS_OPEN} lines={lines.open} empty={COPY.DEALS_FILTER_EMPTY(DEAL_STATUS_LABELS.open)}
            companyName={companyName} partnerName={partnerName} />
          <Lines title={COPY.REVIEW_DEALS_CLOSED} lines={lines.closed} empty={COPY.REVIEW_DEALS_NONE_CLOSED}
            companyName={companyName} partnerName={partnerName} />
        </>
      )}
    </section>
  );
}
