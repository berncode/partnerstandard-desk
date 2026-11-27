'use client';

// One person's access at the partner: the ticks, Send link, Copy link and Turn off (the MAP Share dialog's rows, as one
// dense panel under the person). A link's token is never kept here: Copy link writes the address to the clipboard at
// once, and it stays in this state only when the browser blocked the clipboard, until the next action.
import { OFFERED_ACCESS, startingAccess, type PartnerAccess, type Person } from '@partner-desk/core';
import { COPY, PARTNER_ACCESS_LABELS } from '@partner-desk/copy';
import type { PersonLinkView } from '@partner-desk/commands';
import { Link2, Mail, UserX } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { partnerAccessCopy, partnerAccessRead, partnerAccessSend, partnerAccessSet, partnerAccessTurnOff } from '@/app/(signed-in)/actions/partner-access';
import { Button } from '@/ui/button';
import { ConfirmDialog } from '@/ui/confirm-dialog';
import { CopyButton } from '@/ui/copy-button';
import { dayIn, DEFAULT_TIME_ZONE } from '@/ui/dates';


/** What each tick says under its name. */
const HINTS: Record<PartnerAccess, string> = {
  registerDeals: COPY.ACCESS_REGISTER_HINT, sharedDeals: COPY.ACCESS_SHARED_DEALS_HINT, businessCase: COPY.ACCESS_CASE_HINT,
  reviewSummaries: COPY.ACCESS_REVIEWS_HINT,
};

type Note = { ok: boolean; message: string };

export function PersonAccess({ person, link, mail, readOnly, timeZone = DEFAULT_TIME_ZONE, onChanged }: {
  person: Person;
  link: PersonLinkView | null;
  mail: boolean;
  readOnly: boolean;
  /** The owner's time zone (Settings): the days the link was made and last used, as every other day on screen. */
  timeZone?: string;
  onChanged: (link: PersonLinkView | null) => void;
}) {
  const dayOf = (iso: string) => dayIn(iso, timeZone);
  const id = useId();
  /** The ticks the person changed on screen and the server has not kept yet; null shows the link's, or the role's. */
  const [touched, setTouched] = useState<PartnerAccess[] | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  /** The address of a new link, only while the browser blocked the clipboard. */
  const [handUrl, setHandUrl] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The first way to give access again: where focus goes once Turn off took its own button away. */
  const firstAction = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  // [builder's call] After Turn off, focus lands on Send link (Copy link without email), not on the page: the button that
  // opened the confirmation is gone. Costs if wrong: one ref to point at another control.
  useEffect(() => {
    if (!refocus.current || confirming || busy) return;
    refocus.current = false;
    firstAction.current?.focus();
  }, [confirming, busy]);
  // [builder's call] Nothing is stored before Send link or Copy link: until then the ticks come from the role.
  const ticks = touched ?? link?.access ?? startingAccess(person.role);
  const body = { accountId: person.accountId, personId: person.id };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setHandUrl(null);
    try {
      await work();
    } catch {
      setNote({ ok: false, message: COPY.SOMETHING_WRONG });
    } finally {
      setBusy(false);
    }
  };

  /**
   * What the server holds of this person's link now: after a failure that may have changed it. A link found shows its
   * stored ticks, not the ones changed on screen: a Send or Copy never changes the ticks of a link that exists, so after
   * one the stored ticks are the truth. With none found, the ticks on screen stay for the next try.
   */
  const readAgain = async () => {
    // Its own failure is not worth a message: the reason of the first failure stays on screen.
    try {
      const out = await partnerAccessRead({ accountId: person.accountId });
      if (!out.ok) return;
      const found = out.links.find((item) => item.personId === person.id) ?? null;
      if (found) setTouched(null);
      onChanged(found);
    } catch {
      // keep what is shown
    }
  };

  const toggle = (kind: PartnerAccess, on: boolean) => {
    const next = OFFERED_ACCESS.filter((item) => (item === kind ? on : ticks.includes(item)));
    setNote(null);
    setHandUrl(null);
    setTouched([...next]);
    if (!link) return;
    // A live link saves each tick at once; the tick shows at once and goes back if the server says no.
    void run(async () => {
      const out = await partnerAccessSet({ ...body, access: next });
      setTouched(null);
      if (out.ok) return onChanged(out.link);
      setNote({ ok: false, message: out.message });
      // A refusal may mean the link is off already (the sweep after a change of address): show what the server holds.
      await readAgain();
    });
  };

  /** A first link needs one tick: said here, before the server is asked. */
  const noTick = () => {
    if (ticks.length > 0) return false;
    setNote({ ok: false, message: COPY.ACCESS_TICK_ONE });
    return true;
  };

  const send = () => {
    if (noTick()) return;
    setNote(null);
    void run(async () => {
      let sent = false;
      try {
        const out = await partnerAccessSend({ ...body, access: ticks });
        if (!out.ok) return setNote({ ok: false, message: out.message });
        sent = true;
        setTouched(null);
        onChanged(out.link);
        setNote({ ok: true, message: out.message });
      } finally {
        // Any other outcome, a thrown action too, may have made the link: show what the server holds.
        if (!sent) await readAgain();
      }
    });
  };

  const copy = () => {
    if (noTick()) return;
    setNote(null);
    void run(async () => {
      let made = false;
      let url = '';
      try {
        const out = await partnerAccessCopy({ ...body, access: ticks });
        if (!out.ok) return setNote({ ok: false, message: out.message });
        made = true;
        url = out.url;
        setTouched(null);
        onChanged(out.link);
      } finally {
        // As after Send: any other outcome, a thrown action too, may have made the link: show what the server holds.
        if (!made) await readAgain();
      }
      try {
        await navigator.clipboard.writeText(url);
        setNote({ ok: true, message: COPY.ACCESS_COPIED });
      } catch {
        setHandUrl(url);
      }
    });
  };

  const turnOff = () => run(async () => {
    let off = false;
    try {
      const out = await partnerAccessTurnOff(body);
      setNote({ ok: out.ok, message: out.message });
      if (out.ok) {
        off = true;
        setTouched(null);
        onChanged(null);
        refocus.current = true;
      }
    } finally {
      setConfirming(false);
      // The personal link may be off already when the rest failed: never show a dead link as active.
      if (!off) await readAgain();
    }
  });

  return (
    <div className="mt-2 grid gap-2 rounded-lg bg-surface-2/60 p-3 text-sm" aria-label={COPY.ACCESS_FOR(person.name)} role="group">
      <p className="text-xs text-ink-3">{COPY.ACCESS_TEXT(person.name)}</p>
      <ul className="grid gap-1">
        {OFFERED_ACCESS.map((kind) => (
          <li key={kind}>
            <label className="inline-flex items-center gap-2">
              <input type="checkbox" checked={ticks.includes(kind)} disabled={readOnly || busy} aria-describedby={`${id}-${kind}`}
                className="h-4 w-4 accent-brand-strong" onChange={(e) => toggle(kind, e.target.checked)} />
              {PARTNER_ACCESS_LABELS[kind]}
            </label>
            <p id={`${id}-${kind}`} className="ml-6 text-xs text-ink-3">{HINTS[kind]}</p>
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink-3">{COPY.ACCESS_LINKS_STAY}</p>
      <p className="flex flex-wrap gap-x-2 text-xs text-ink-3">
        {!link && <span>{COPY.ACCESS_NO_LINK_YET}</span>}
        {link?.state === 'expired' && <span>{COPY.ACCESS_EXPIRED}</span>}
        {link?.state === 'active' && <span>{COPY.ACCESS_SENT_ON(dayOf(link.issuedAt))}</span>}
        {link?.state === 'active' && link.lastUsedAt && <span>{COPY.ACCESS_LAST_USED(dayOf(link.lastUsedAt))}</span>}
      </p>
      {!readOnly && (
        <>
          <div className="flex flex-wrap gap-1">
            {mail && (
              <Button ref={firstAction} size="sm" disabled={busy} onClick={send}>
                <Mail className="h-3.5 w-3.5" aria-hidden />
                {COPY.MAP_SEND_LINK}
              </Button>
            )}
            <Button ref={mail ? undefined : firstAction} size="sm" disabled={busy} onClick={copy}>
              <Link2 className="h-3.5 w-3.5" aria-hidden />
              {COPY.MAP_COPY_LINK}
            </Button>
            {link && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
                <UserX className="h-3.5 w-3.5" aria-hidden />
                {COPY.ACCESS_TURN_OFF}
              </Button>
            )}
          </div>
          {!mail && <p className="text-xs text-ink-3">{COPY.ACCESS_NO_MAIL}</p>}
          {link && <p className="text-xs text-ink-3">{COPY.ACCESS_REPLACES}</p>}
        </>
      )}
      {handUrl && (
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`${id}-url`} className="sr-only">{COPY.MAP_LINK_FOR(person.name)}</label>
          <input id={`${id}-url`} readOnly value={handUrl} onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-2 py-1.5 font-mono text-xs text-ink-2" />
          <CopyButton text={handUrl}>{COPY.MAP_COPY}</CopyButton>
        </div>
      )}
      {note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'text-xs text-ink-2' : 'text-xs text-danger'}>{note.message}</p>}
      <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={COPY.ACCESS_TURN_OFF_TITLE(person.name)}
        text={COPY.ACCESS_TURN_OFF_TEXT(person.name)} action={COPY.ACCESS_TURN_OFF} busy={busy} onConfirm={() => void turnOff()} />
    </div>
  );
}
