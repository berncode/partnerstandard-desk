'use client';

// The section "Deals" (the joint pipeline, part 2): the partner type's open deals by name with their stage, since, next
// step and owners, marked against the copy kept at the last review, then the deals won or lost since. In prep an open
// line changes its stage and next step through the same Stage control and next step as the deal's row on the partner type,
// saved on the deal (`dealChange`); a held review shows the copy it kept, as text. The lines are never written here: closing
// the review keeps them.
import { liveDealLines, stageChoicePatch, type Deal, type DealLine, type StageChoice } from '@partner-desk/core';
import type { ReviewRead } from '@partner-desk/commands';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { Pair, STAGE_OPTIONS, type DealPatch } from '@/deals/deal-row';
import type { RemoteFailure } from '@/editor/remote';
import { PillSelect, Section } from '@/maps/pieces';
import { checkDealPatch, type ChangeDeal } from '@/partner/deals-area';
import { cn } from '@/ui/cn';
import { InlineText, type CommitOutcome } from '@/ui/inline-text';
import { dealLineTexts } from './deal-line-marks';
import { DEAL_LINE_ITEM_CLASS, DealLinesList, LineTitle, OwnerPairs } from './deal-lines-list';
import { useReview } from './review-context';

const FAILED: RemoteFailure = { ok: false, error: 'unavailable', message: COPY.ACTION_FAILED };
/** A refusal that means what is on screen is out of date: the page is read again. */
const STALE = new Set(['conflict', 'not_found']);

type Field = 'stage' | 'nextStep';

export function ReviewDealsArea({ change }: { change: ChangeDeal }) {
  const { read, trackDealSave } = useReview();
  const router = useRouter();
  const section = read.deals;
  // The deals as the last save answered them, for the read they came from: a new read replaces them.
  const [saved, setSaved] = useState<{ deals: Deal[]; on: ReviewRead } | null>(null);
  // The lines whose save runs: each waits for its own answer, with no queue [builder's call: costs if wrong, a person
  // waits a moment before the next change to the same line].
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Readonly<Record<string, Readonly<Record<string, string>>>>>({});
  const root = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<{ id: string; field: Field } | null>(null);

  // After a line's answer its controls are back, and focus goes to where the person was: the control they used, else the
  // line itself (a deal that moved to the won or lost list). Without it a keyboard user loses their place after every pick.
  useLayoutEffect(() => {
    const target = focusAfter.current;
    // Not before the line is enabled again, and the answer's deals are in place (the line may have moved lists).
    if (!target || busy.has(target.id)) return;
    focusAfter.current = null;
    const line = root.current?.querySelector<HTMLElement>(`[data-deal="${target.id}"]`);
    if (!line) return;
    // Only where the person's place was lost: focus on the page's body (where a browser puts it once the control is
    // disabled), or still in this line. Focus they put elsewhere meanwhile (another line's next step, a commitment,
    // Decisions) stays, so what they are typing there is never left, and saved, half done.
    const active = document.activeElement;
    if (active !== null && active !== document.body && !line.contains(active)) return;
    const control = line.querySelector<HTMLElement>(`[data-focus="${target.field}"] ${target.field === 'stage' ? 'select' : 'button'}`);
    (control ?? line).focus();
  });

  if (section.kind === 'none') return null;

  const deals = saved?.on === read ? saved.deals : section.kind === 'live' ? section.deals : [];
  const lines = section.kind === 'live' ? liveDealLines({ ...section, deals }) : null;

  const save = (line: DealLine, patch: DealPatch, field: Field): CommitOutcome => {
    if (section.kind !== 'live') return { ok: false, message: COPY.GONE };
    const before = deals.find((d) => d.id === line.dealId);
    if (!before || busy.has(before.id)) return { ok: false, message: COPY.GONE };
    // What core's rules refuse is said before anything is sent, as on the deal's row: a next step keeps its text in its
    // box and says why there.
    const checked = checkDealPatch(before, patch, section.crmOff, section.crmKind === null ? undefined : CRM_NAMES[section.crmKind]);
    if (!checked.ok) return checked;
    const id = before.id;
    setBusy((all) => new Set(all).add(id));
    setErrors((all) => ({ ...all, [id]: {} }));
    trackDealSave(1);
    void (async () => {
      // A call that throws, at once or later, is a failure; the running count is always undone, so Close never waits for ever.
      let answer: Awaited<ReturnType<ChangeDeal>>;
      try {
        answer = await change({ id, patch, expectedUpdatedAt: before.updatedAt });
      } catch {
        answer = FAILED;
      } finally {
        trackDealSave(-1);
      }
      focusAfter.current = { id, field };
      // The line is enabled last, so focus is put back once the answer's deals are on screen.
      const enable = () => setBusy((all) => new Set([...all].filter((other) => other !== id)));
      if (answer.ok) {
        const book = answer.snapshot.value.deals.filter((d) => d.partnerId === section.partnerId);
        setSaved({ deals: book, on: read });
        // Won, Lost or open again changes what the scorecard offers (the deals won, the open ones): read the page again.
        // A move between open stages changes none of it [builder's call: costs if wrong, one review read per Won or Lost].
        const after = book.find((d) => d.id === id);
        if (after && after.status !== before.status) router.refresh();
        enable();
        return;
      }
      // Refused: the line shows what is stored, and the field says why. A line that is out of date or gone is read again.
      const own = Object.fromEntries(Object.entries(answer.fieldErrors ?? {}).filter(([key]) => key in before));
      if (Object.keys(own).length > 0 && !STALE.has(answer.error)) {
        setErrors((all) => ({ ...all, [id]: own }));
        enable();
        return;
      }
      toast.error(answer.message);
      if (STALE.has(answer.error)) router.refresh();
      enable();
    })();
    return { ok: true };
  };

  const open = (line: DealLine): ReactNode => {
    const error = errors[line.dealId] ?? {};
    const { day } = dealLineTexts(line);
    // A deal from the CRM: its stage is the CRM's, so it shows as text with where it changes, never a control that core
    // always refuses (final review, C4). Its next step is Desk's, and stays a control.
    // A deal the connected CRM holds: its stage changes there, by the CRM's name.
    const heldIn = section.kind === 'live' && section.crmKind !== null && deals.find((d) => d.id === line.dealId)?.crmId != null ? CRM_NAMES[section.crmKind] : null;
    const held = heldIn !== null;
    const stageLabel = STAGE_OPTIONS.find(([choice]) => choice === line.stage)?.[1] ?? '';
    // Two columns only where the line is wide enough for the Stage control and its "since" side by side in one of them:
    // the line's own width, not the window's, as the sidebar takes its share from a tablet up [builder's call: costs if
    // wrong, the line takes one column (one row more) in a window narrower than about 1040 px]. The focus anchor around
    // the control takes no box (`contents`), so the control can shrink in its place as on the deal's row.
    return (
      <li key={line.dealId} data-deal={line.dealId} tabIndex={-1} className={cn(DEAL_LINE_ITEM_CLASS, '@container')}>
        <fieldset disabled={busy.has(line.dealId)} className="grid min-w-0 gap-1">
          <LineTitle line={line} />
          <dl className="grid gap-x-4 gap-y-1 @min-[44rem]:grid-cols-2">
            <Pair label={COPY.DEAL_FIELD_STAGE} error={error.status ?? error.stage}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {held ? <span className="pt-0.5">{stageLabel}</span> : (
                  <span data-focus="stage" className="contents">
                    <PillSelect label={COPY.DEAL_FIELD_STAGE} value={line.stage} options={STAGE_OPTIONS} className="h-7"
                      onChange={(choice) => save(line, stageChoicePatch(choice as StageChoice), 'stage')} />
                  </span>
                )}
                {day !== null && <span className="text-xs text-ink-3">{day}</span>}
              </div>
              {heldIn !== null && <p className="mt-0.5 text-xs text-ink-3">{COPY.CRM_HELD(heldIn)}</p>}
            </Pair>
            <Pair label={COPY.DEAL_FIELD_NEXT_STEP} error={error.nextStep}>
              <div data-focus="nextStep">
                <InlineText value={line.nextStep} label={COPY.DEAL_FIELD_NEXT_STEP} field="nextStep" placeholder={COPY.CLICK_TO_WRITE}
                  className="text-sm text-ink-2" onCommit={(value) => save(line, { nextStep: value.trim() }, 'nextStep')} />
              </div>
            </Pair>
            <OwnerPairs line={line} />
          </dl>
        </fieldset>
      </li>
    );
  };

  return (
    <Section title={COPY.REVIEW_AREA_DEALS}
      {...(section.kind === 'live' ? { description: COPY.REVIEW_DEALS_TEXT } : section.kind === 'kept' ? { description: COPY.REVIEW_DEALS_KEPT_TEXT } : {})}>
      <div ref={root}>
        {lines && <DealLinesList lines={lines} renderOpen={open} />}
        {section.kind === 'kept' && <DealLinesList lines={section.lines} />}
        {section.kind === 'noLines' && <p className="text-sm text-ink-3">{COPY.REVIEW_DEALS_NOT_KEPT}</p>}
        {section.kind === 'unavailable' && <p className="text-sm text-ink-3">{COPY.REVIEW_DEALS_UNAVAILABLE}</p>}
      </div>
    </Section>
  );
}
