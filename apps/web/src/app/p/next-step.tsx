'use client';

// A deal's next step on the page of a person at the partner (joint pipeline, decision 12): "Next step: ..." for everyone
// the company shares the deal with, and Change beside it for the deal's owner at the partner, while the deal is open and
// their partnership runs (`mayChange`, which the command decides by the rule its write checks). The server-rendered lists
// hold it (`SharedDealsList`, `RegistrationRow`). The deal's id is never shown: it travels to the browser as this line's
// prop, in the page's server payload, as every shared deal's id already does (decision 11), and the server's check that
// the deal is theirs, open and of a partnership that runs is the guard (pre-flight 10).
import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Field } from '@/programs/field';
import { PARTNER_PATH } from '@/server/partner-session';
import { Button } from '@/ui/button';
import { controlClass } from '@/ui/control';
import { changeNextStep } from './actions';

/** Refusals that mean the page is out of date or the person can't go on here: said, and the page read again. */
const READ_AGAIN = new Set(['conflict', 'not_found', 'nothing_shared', 'session_ended']);
/**
 * The `invalid`s about the deal itself, which changed since the page read it (it closed, has another owner at the partner,
 * or its partnership ended): said, and the page read again, which shows the line without Change. Any other `invalid`
 * (too many changes at once, a body the server can't use) keeps the editor and what was typed, so nothing typed is lost.
 * [builder's call] Told apart by the command's own words for them, the copy's constants. Costs if wrong: a new reason
 * about the deal needs its words added here, else its refusal keeps the editor open (the person still reads why).
 */
const DEAL_CHANGED: ReadonlySet<string> = new Set([COPY.PARTNER_NEXT_STEP_NOT_YOURS, COPY.PARTNER_NEXT_STEP_CLOSED, COPY.PARTNER_NEXT_STEP_NOT_RUNNING]);

/**
 * The deal whose line takes the focus when it mounts again after a refusal read the page again. The fresh read replaces
 * the lists (they are keyed by the read's clock), so the Change that had the focus is gone and the browser puts it on the
 * page's body. [builder's call] One deal at a time, taken by that deal's next mount, and only while nothing else holds
 * the focus: a person who moved on keeps their place. Costs if wrong: a refusal leaves the focus on the page's body.
 */
let focusAfterRead: string | null = null;

/**
 * The line, and for `mayChange` its Change. Save sends the text as typed and the text it replaces (the conflict check is
 * on the text, core trims it); after a save the line shows the stored text the answer carries. A field's own error stays
 * at the field with what was typed. [builder's call] Any other refusal is said in a toast, as the company's deal row says
 * one, and the page is read again when it is about the deal or the person's session: the fresh read replaces the list (it
 * is keyed by the read's clock), so a message in the line would go with it, and the deal's line takes the focus once it is
 * back. Costs if wrong: where the message shows. A file that can't be used, a save that never answered, or an `invalid`
 * that is not about the deal keeps the editor and what was typed, so the person can try again. `forbidden` (the access is
 * off, the cookie gone) takes the person to /p?access=off, as the register form does.
 */
export function NextStepLine({ dealId, nextStep, mayChange }: { dealId: string; nextStep: string; mayChange: boolean }) {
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
  // What takes the focus after a fresh read: Change, or the line where there is none.
  const focusTarget = useRef<HTMLElement | null>(null);
  const lineId = useId();
  const shown = saved !== null && saved.over === nextStep ? saved.text : nextStep;

  useEffect(() => {
    if (focusAfterRead !== dealId) return;
    focusAfterRead = null;
    const held = document.activeElement;
    if (held && held !== document.body && held.isConnected) return;
    focusTarget.current?.focus();
  }, [dealId]);

  if (!mayChange) {
    // [builder's call] The line reuses `SHARED_NEXT_STEP` ("Next step: ..."), as the company's list does: one word for one
    // thing. Costs if wrong: one copy function.
    return shown ? <p ref={(el) => { focusTarget.current = el; }} tabIndex={-1} className="text-xs text-ink-2 break-words outline-none">{COPY.SHARED_NEXT_STEP(shown)}</p> : null;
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
      const answer = await changeNextStep({ dealId, nextStep: text, expectedNextStep: shown });
      if (answer.ok) {
        setSaved({ over: nextStep, text: answer.nextStep });
        close();
      } else if (answer.error === 'forbidden') {
        router.replace(`${PARTNER_PATH}?access=off`);
      } else if (answer.fieldErrors?.nextStep) {
        setError(answer.fieldErrors.nextStep);
      } else {
        toast.error(answer.message);
        if (READ_AGAIN.has(answer.error) || (answer.error === 'invalid' && DEAL_CHANGED.has(answer.message))) {
          close();
          focusAfterRead = dealId;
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
            focusTarget.current = el;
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
