'use client';

// "Withdraw" on a waiting registration of the person's own, in their own list or the company-wide one (ruling F3): it
// asks in the row first (no dialog), then takes the registration back. The row leaves with the page read again, which is
// how every change on this page shows.
import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { PARTNER_PATH } from '@/server/partner-session';
import { Button } from '@/ui/button';
import { withdrawMyRegistration } from './actions';

/**
 * `updatedAt` is the row's stamp as the page read it: a row the company answered since is refused, not withdrawn. Any
 * refusal is said in a toast and the page read again, which shows the row as it is now. `forbidden` (the access is off, the
 * cookie gone) takes the person to /p?access=off, as the register form does. A save that never answered says something
 * went wrong and keeps the question, so the person can try again. The question takes the focus at its first button when
 * it opens (T8), and Keep it gives it back to Withdraw [builder's call: so a keyboard keeps its place. Costs if wrong:
 * none]. After a success the buttons stay off until the page has read again (T8): the row leaves with that read.
 */
export function WithdrawRegistration({ id, updatedAt }: { id: string; updatedAt: string | null }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  // A second press before the first answer: the state above only changes on the next render, this does not.
  const busy = useRef(false);
  const first = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  /** Keep it was pressed: the focus goes back to Withdraw once it shows again. */
  const kept = useRef(false);

  useEffect(() => {
    if (asking) first.current?.focus();
    else if (kept.current) trigger.current?.focus();
    kept.current = false;
  }, [asking]);

  async function withdraw() {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    let done = false;
    try {
      const answer = await withdrawMyRegistration({ id, expectedUpdatedAt: updatedAt });
      if (answer.ok) {
        done = true;
        toast.success(COPY.MY_REGISTRATION_WITHDRAWN);
        router.refresh();
      } else if (answer.error === 'forbidden') {
        router.replace(`${PARTNER_PATH}?access=off`);
      } else {
        toast.error(answer.message);
        if (answer.error !== 'unavailable') {
          setAsking(false);
          router.refresh();
        }
      }
    } catch {
      toast.error(COPY.SOMETHING_WRONG);
    } finally {
      // Withdrawn: nothing more to send, and the page's read takes the row away.
      if (!done) {
        busy.current = false;
        setSending(false);
      }
    }
  }

  if (!asking) {
    return (
      <Button ref={trigger} variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-brand-strong" onClick={() => setAsking(true)}>
        {COPY.MY_REGISTRATION_WITHDRAW}
      </Button>
    );
  }
  return (
    <div role="group" aria-label={COPY.MY_REGISTRATION_WITHDRAW} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <p className="text-xs text-ink-2">{COPY.MY_REGISTRATION_WITHDRAW_ASK}</p>
      <Button ref={first} variant="primary" size="sm" disabled={sending} aria-busy={sending} onClick={() => void withdraw()}>{COPY.MY_REGISTRATION_WITHDRAW}</Button>
      <Button variant="ghost" size="sm" disabled={sending} onClick={() => { kept.current = true; setAsking(false); }}>{COPY.MY_REGISTRATION_WITHDRAW_KEEP}</Button>
    </div>
  );
}
