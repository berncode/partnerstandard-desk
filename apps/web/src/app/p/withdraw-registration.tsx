'use client';

// "Withdraw" on a waiting registration of the person's own, in their own list or the company-wide one (ruling F3): it
// asks in the row first (no dialog), then takes the registration back. The row leaves with the page read again, which is
// how every change on this page shows.
import { COPY } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { PARTNER_PATH } from '@/server/partner-session';
import { Button } from '@/ui/button';
import { withdrawMyRegistration } from './actions';

/**
 * `updatedAt` is the row's stamp as the page read it: a row the company answered since is refused, not withdrawn. Any
 * refusal is said in a toast and the page read again, which shows the row as it is now. `forbidden` (the access is off, the
 * cookie gone) takes the person to /p?access=off, as the register form does. A save that never answered says something
 * went wrong and keeps the question, so the person can try again.
 */
export function WithdrawRegistration({ id, updatedAt }: { id: string; updatedAt: string | null }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  // A second press before the first answer: the state above only changes on the next render, this does not.
  const busy = useRef(false);

  async function withdraw() {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      const answer = await withdrawMyRegistration({ id, expectedUpdatedAt: updatedAt });
      if (answer.ok) {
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
      busy.current = false;
      setSending(false);
    }
  }

  if (!asking) {
    return <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-brand-strong" onClick={() => setAsking(true)}>{COPY.MY_REGISTRATION_WITHDRAW}</Button>;
  }
  return (
    <div role="group" aria-label={COPY.MY_REGISTRATION_WITHDRAW} className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <p className="text-xs text-ink-2">{COPY.MY_REGISTRATION_WITHDRAW_ASK}</p>
      <Button variant="primary" size="sm" disabled={sending} aria-busy={sending} onClick={() => void withdraw()}>{COPY.MY_REGISTRATION_WITHDRAW}</Button>
      <Button variant="ghost" size="sm" disabled={sending} onClick={() => setAsking(false)}>{COPY.MY_REGISTRATION_WITHDRAW_KEEP}</Button>
    </div>
  );
}
