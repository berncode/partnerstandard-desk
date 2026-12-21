'use client';

// The paper partnership watch on This week: a signed partner with nothing for 90 days, and three buttons that do one step on
// the spot. A line goes at once, as Mark done's does, and each save gets the MAP's Undo toast. The saves are the MAP's own
// change (`mapChange`) and the partner's own (`partnerChange`); this file adds no way to write.
import { ACTIVITY_TITLE_MAX, addDays, type IsoDate, type QuietLine } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS, STAGE_LABELS } from '@partner-desk/method';
import { useState, type FormEvent } from 'react';
import { formatMapDate } from '@/maps/format';
import { sonnerNotify } from '@/maps/notify';
import { Field, fieldControl } from '@/maps/pieces';
import { partnerHref } from '@/partner/partner-model';
import { Button, buttonVariants } from '@/ui/button';
import { ConfirmDialog } from '@/ui/confirm-dialog';
import { AppLink } from '@/ui/preview';

/** What the buttons need to know of an answer: the MAP's and the partner's both fit it. */
export type QuietAnswer = { ok: true; entityId?: string | null; undoToken?: string | null } | { ok: false; error: string; message: string };
export type QuietChangeMap = (input: { mapId: string; change: unknown; undo?: { token: string } }) => Promise<QuietAnswer>;
export type QuietChangePartner = (change: unknown) => Promise<QuietAnswer>;

/** An Undo sends its save's token, when the save answered one: the server then puts the MAP's date back. Without a token it sends none. */
const undoOf = (answer: Extract<QuietAnswer, { ok: true }>): { undo?: { token: string } } => (answer.undoToken ? { undo: { token: answer.undoToken } } : {});

/** [builder's call] Both date fields start 14 days ahead (the plan's decision 9). Costs if wrong: one click on the date field to move it. */
const AHEAD_DAYS = 14;

const factsOf = (line: QuietLine, today: IsoDate): string => [
  COPY.WEEK_QUIET_SIGNED(formatMapDate(line.signedDate, today)),
  line.mapChangedOn === null ? COPY.WEEK_QUIET_NO_MAP : COPY.WEEK_QUIET_MAP(formatMapDate(line.mapChangedOn, today)),
  line.lastDealOn === null ? COPY.WEEK_QUIET_NO_DEALS : COPY.WEEK_QUIET_DEAL(formatMapDate(line.lastDealOn, today)),
  line.lastReviewOn === null ? COPY.WEEK_QUIET_NO_REVIEW : COPY.WEEK_QUIET_REVIEW(formatMapDate(line.lastReviewOn, today)),
].join(' ');

type Form = 'step' | 'review' | null;

function QuietRow({ line, today, readOnly, busy, onStep, onReview, onExit }: {
  line: QuietLine; today: IsoDate; readOnly: boolean; busy: boolean;
  onStep: (line: QuietLine, title: string, dueDate: IsoDate | null) => void;
  onReview: (line: QuietLine, date: IsoDate) => void;
  onExit: (line: QuietLine) => void;
}) {
  const [form, setForm] = useState<Form>(null);
  const [asking, setAsking] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState<string>(addDays(today, AHEAD_DAYS));
  // [builder's call] Opening one form closes the other (one `form` state). Costs if wrong: a typed step is lost on a click of
  // "Schedule a business review".
  const toggle = (next: Exclude<Form, null>) => {
    setForm((now) => (now === next ? null : next));
    setDate(addDays(today, AHEAD_DAYS));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    // [builder's call] Save is disabled for an empty step or date (below), and this guard says the same. Costs if wrong: no message
    // says why Save is grey; the field itself is the cue.
    if (form === 'step' && title.trim()) onStep(line, title.trim(), date || null);
    if (form === 'review' && date) onReview(line, date);
  };
  const typeLabel = PARTNER_TYPE_LABELS[line.partnerType];
  const plan = partnerHref(line.accountId, line.partnerType, 'plan');
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <AppLink href={plan} className="min-w-0 rounded text-[13px] font-medium text-ink break-words outline-none hover:underline focus-visible:desk-focus">{line.name}</AppLink>
        <span className="text-xs text-ink-3">{typeLabel}</span>
      </div>
      <p className="mt-0.5 text-xs break-words text-ink-3">{factsOf(line, today)}</p>
      {!readOnly && (
        <div className="mt-2 flex flex-wrap gap-1.5 *:min-h-9 md:*:min-h-7">
          {line.mapId === null ? (
            <AppLink href={plan} aria-label={COPY.WEEK_QUIET_START_MAP_FOR(line.name)} className={buttonVariants({ size: 'xs' })}>{COPY.WEEK_QUIET_START_MAP}</AppLink>
          ) : (
            <>
              <Button size="xs" aria-label={COPY.WEEK_QUIET_ADD_STEP_FOR(line.name)} aria-expanded={form === 'step'} onClick={() => toggle('step')}>{COPY.WEEK_QUIET_ADD_STEP}</Button>
              <Button size="xs" aria-label={COPY.WEEK_QUIET_SCHEDULE_FOR(line.name)} aria-expanded={form === 'review'} onClick={() => toggle('review')}>{COPY.WEEK_QUIET_SCHEDULE}</Button>
            </>
          )}
          <Button size="xs" aria-label={COPY.WEEK_QUIET_EXIT_FOR(line.name)} onClick={() => setAsking(true)}>{COPY.WEEK_QUIET_EXIT}</Button>
        </div>
      )}
      {!readOnly && form !== null && (
        <form onSubmit={submit} className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_11rem]">
          {form === 'step' && (
            <Field label={COPY.MAP_ACTIVITY}>
              <input autoFocus value={title} maxLength={ACTIVITY_TITLE_MAX} placeholder={COPY.MAP_ACTIVITY_PLACEHOLDER}
                onChange={(e) => setTitle(e.target.value)} className={fieldControl} />
            </Field>
          )}
          <Field label={form === 'step' ? COPY.MAP_DUE_DATE : COPY.REVIEW_DATE}>
            <input type="date" autoFocus={form === 'review'} value={date} onChange={(e) => setDate(e.target.value)} className={fieldControl} />
          </Field>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" variant="primary" size="sm" disabled={busy || (form === 'step' ? !title.trim() : !date)}>{COPY.SAVE}</Button>
            <Button size="sm" variant="ghost" onClick={() => setForm(null)}>{COPY.CANCEL}</Button>
          </div>
          {form === 'step' && <p className="text-xs text-ink-3 sm:col-span-2">{COPY.WEEK_QUIET_STEP_HINT}</p>}
        </form>
      )}
      <ConfirmDialog open={asking} onOpenChange={setAsking} title={COPY.WEEK_QUIET_EXIT_QUESTION(typeLabel, line.name)} text={COPY.WEEK_QUIET_EXIT_TEXT} action={COPY.WEEK_QUIET_EXIT}
        busy={busy} onConfirm={() => { setAsking(false); onExit(line); }} />
    </li>
  );
}

/**
 * The lines, at most `limit`. `gone` are the partners saved here: out of the list at once, back when the save is refused
 * or undone. `onReconnect` is Google asking for a new sign-in; the line stays.
 */
export function QuietLines({ lines, today, limit, readOnly, change, partner, onGone, onReconnect, refresh }: {
  lines: QuietLine[]; today: IsoDate; limit: number; readOnly: boolean;
  change: QuietChangeMap; partner: QuietChangePartner;
  onGone: (partnerId: string, gone: boolean) => void; onReconnect: () => void; refresh: () => void;
}) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const setBusyOf = (id: string, on: boolean) => setBusy((prev) => {
    const next = new Set(prev);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  });

  const refused = (result: Extract<QuietAnswer, { ok: false }>) => {
    // [builder's call] An `auth` refusal shows Reconnect Google and the line stays; Mark done doesn't do this. Costs if wrong: a
    // reconnect banner on a page whose lines did not change.
    if (result.error === 'auth') onReconnect();
    else if (result.error === 'conflict') {
      sonnerNotify.info(result.message);
      refresh();
    } else {
      // Plan decision 9: a refusal shows the action's message and the page reads again, as a conflict does.
      sonnerNotify.error(result.message);
      refresh();
    }
  };

  /** The one flow of the three buttons: the line goes, the save runs, and on success an Undo toast. */
  const save = async (line: QuietLine, send: () => Promise<QuietAnswer>, toast: string, undo: (answer: Extract<QuietAnswer, { ok: true }>) => (() => Promise<QuietAnswer>) | null) => {
    if (busy.has(line.partnerId)) return;
    setBusyOf(line.partnerId, true);
    onGone(line.partnerId, true);
    let result: QuietAnswer;
    try {
      result = await send();
    } catch {
      setBusyOf(line.partnerId, false);
      onGone(line.partnerId, false);
      sonnerNotify.error(COPY.SAVE_OFFLINE);
      return;
    }
    setBusyOf(line.partnerId, false);
    if (!result.ok) {
      onGone(line.partnerId, false);
      refused(result);
      return;
    }
    const back = undo(result);
    if (back === null) {
      sonnerNotify.info(toast);
      refresh();
      return;
    }
    sonnerNotify.undo(toast, async () => {
      const answer = await back().catch(() => null);
      if (answer?.ok) {
        // An Undo of a save leaves the MAP as it was, its "last saved" date included, so the partner is quiet again.
        onGone(line.partnerId, false);
        refresh();
      } else if (answer) refused(answer);
      else sonnerNotify.error(COPY.SAVE_OFFLINE);
    });
  };

  const addStep = (line: QuietLine, title: string, dueDate: IsoDate | null) => void save(
    line,
    () => change({ mapId: line.mapId!, change: { kind: 'add', entity: 'activity', values: { title, side: 'us', ...(dueDate ? { dueDate } : {}) } } }),
    COPY.MAP_CHANGED.activityAdded,
    // [builder's call] A save that answers no id for the new step gets no Undo (it cannot be named). Costs if wrong: the step stays until deleted on the MAP page.
    (answer) => (answer.entityId ? () => change({ mapId: line.mapId!, change: { kind: 'delete', entity: 'activity', id: answer.entityId! }, ...undoOf(answer) }) : null),
  );
  const schedule = (line: QuietLine, nextReviewDate: IsoDate) => void save(
    line,
    () => change({ mapId: line.mapId!, change: { kind: 'updateInfo', patch: { nextReviewDate } } }),
    COPY.REVIEW_DATE_CHANGED,
    (answer) => () => change({ mapId: line.mapId!, change: { kind: 'updateInfo', patch: { nextReviewDate: line.nextReviewDate } }, ...undoOf(answer) }),
  );
  const exit = (line: QuietLine) => void save(
    line,
    () => partner({ kind: 'setStage', partnerId: line.partnerId, to: 'exit' }),
    COPY.MOVED_TO(STAGE_LABELS.exit),
    () => () => partner({ kind: 'setStage', partnerId: line.partnerId, to: line.stage }),
  );

  return (
    <>
      <p className="pt-2 pb-1 text-xs text-ink-3">{COPY.WEEK_QUIET_TEXT}</p>
      <ul className="divide-y divide-line">
        {lines.slice(0, limit).map((line) => (
          <QuietRow key={line.partnerId} line={line} today={today} readOnly={readOnly} busy={busy.has(line.partnerId)}
            onStep={addStep} onReview={schedule} onExit={exit} />
        ))}
      </ul>
    </>
  );
}
