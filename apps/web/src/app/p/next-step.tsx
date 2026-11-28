'use client';

// A deal's next step on the page of a person at the partner (joint pipeline, decision 12): "Next step: ..." for everyone
// the company shares the deal with, and Change beside it for the deal's owner at the partner, while the deal is open and
// their partnership runs (`mayChange`, which the command decides by the rule its write checks). The server-rendered lists
// hold it (`SharedDealsList`, `RegistrationRow`). The deal's id stays in the component, never in the page's markup.
import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/programs/field';
import { PARTNER_PATH } from '@/server/partner-session';
import { Button } from '@/ui/button';
import { controlClass } from '@/ui/control';
import { changeNextStep, type ChangeNextStepResult } from './actions';

/** Refusals that mean the page is out of date or the person can't go on here: said, and the page read again. */
const READ_AGAIN = new Set(['conflict', 'invalid', 'not_found', 'nothing_shared', 'session_ended']);

/**
 * The line, and for `mayChange` its Change. Save sends the text as typed and the text it replaces (the conflict check is
 * on the text, core trims it); after a save the line shows the stored text the answer carries. A field's own error stays
 * at the field with what was typed. [builder's call] Any other refusal is said in a toast, as the company's deal row says
 * one, and the page is read again: the fresh read replaces the list (it is keyed by the read's clock), so a message in the
 * line would go with it. Costs if wrong: where the message shows. A file that can't be used, or a save that never
 * answered, keeps the editor and what was typed, so the person can try again. `forbidden` (the access is off, the cookie
 * gone) takes the person to /p?access=off, as the register form does.
 */
export function NextStepLine({ dealId, nextStep, mayChange, change }: {
  dealId: string; nextStep: string; mayChange: boolean; change?: (input: unknown) => Promise<ChangeNextStepResult>;
}) {
  const router = useRouter();
  // The stored text a save answered, over the `nextStep` it replaced: a fresh read with another text wins.
  const [saved, setSaved] = useState<{ over: string; text: string } | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // A second press before the first answer: the state above only changes on the next render, this does not.
  const busy = useRef(false);
  // Set when the editor closes, so Change takes the focus once it is back.
  const refocus = useRef(false);
  const lineId = useId();
  const shown = saved !== null && saved.over === nextStep ? saved.text : nextStep;

  if (!mayChange) {
    // [builder's call] The line reuses `SHARED_NEXT_STEP` ("Next step: ..."), as the company's list does: one word for one
    // thing. Costs if wrong: one copy function.
    return shown ? <p className="text-xs text-ink-2 break-words">{COPY.SHARED_NEXT_STEP(shown)}</p> : null;
  }

  const close = () => {
    refocus.current = true;
    setDraft(null);
    setError(null);
  };

  async function save(text: string) {
    if (busy.current) return;
    if (text.trim() === shown.trim()) return close();
    busy.current = true;
    setSending(true);
    setError(null);
    try {
      const answer = await (change ?? changeNextStep)({ dealId, nextStep: text, expectedNextStep: shown });
      if (answer.ok) {
        setSaved({ over: nextStep, text: answer.nextStep });
        close();
      } else if (answer.error === 'forbidden') {
        router.replace(`${PARTNER_PATH}?access=off`);
      } else if (answer.fieldErrors?.nextStep) {
        setError(answer.fieldErrors.nextStep);
      } else {
        toast.error(answer.message);
        if (READ_AGAIN.has(answer.error)) {
          close();
          router.refresh();
        }
      }
    } catch {
      toast.error(COPY.SOMETHING_WRONG);
    } finally {
      busy.current = false;
      setSending(false);
    }
  }

  if (draft === null) {
    return (
      <div className="flex flex-wrap items-center gap-x-2">
        <p id={lineId} className="min-w-0 text-xs break-words text-ink-2">{shown ? COPY.SHARED_NEXT_STEP(shown) : COPY.PARTNER_NEXT_STEP_NONE}</p>
        <Button
          variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-brand-strong" aria-describedby={lineId}
          ref={(el) => {
            if (el && refocus.current) {
              refocus.current = false;
              el.focus();
            }
          }}
          onClick={() => { setDraft(shown); setError(null); }}
        >
          {COPY.PARTNER_NEXT_STEP_CHANGE}
        </Button>
      </div>
    );
  }

  return (
    <form noValidate className="mt-1 grid max-w-xl gap-1.5" onSubmit={(event) => { event.preventDefault(); void save(draft); }}>
      <Field label={COPY.DEAL_FIELD_NEXT_STEP} error={error ?? undefined}>
        {(described) => (
          <input
            autoFocus autoComplete="off" className={controlClass} value={draft} aria-invalid={error ? true : undefined} aria-describedby={described}
            onChange={(event) => { setDraft(event.target.value); setError(null); }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                close();
              }
            }}
          />
        )}
      </Field>
      <div className="flex items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={sending} aria-busy={sending}>{COPY.SAVE}</Button>
        <Button variant="ghost" size="sm" onClick={close}>{COPY.CANCEL}</Button>
      </div>
    </form>
  );
}
