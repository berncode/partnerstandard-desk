'use client';

// Settings, "CRM" (design-crm-connection, "Connecting"): connect, preview what is added to the CRM, match the stages,
// match the partners, then a summary. Every call goes through a server action; the key is typed once and never comes back.
import { COPY, CRM_NAMES, DEAL_STAGE_CHOICE_LABELS } from '@partner-desk/copy';
import type { CrmCandidates, CrmFirstRead } from '@partner-desk/commands';
import type { CrmCompany, CrmSetup } from '@partner-desk/core';
import { Search } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Field, fieldControl } from '@/markets/fields';
import { Button } from '@/ui/button';
import { ConfirmDialog } from '@/ui/confirm-dialog';
import { crmCandidatesAction, crmConnectAction, crmDisconnectAction, crmMatchAction, crmSearchCompaniesAction, crmSetUpAction, crmSyncAction } from './crm-actions';
import type { CrmPanelConnection } from './crm-data';

const NAME = CRM_NAMES.twenty;
const DESK_STAGES = Object.keys(DEAL_STAGE_CHOICE_LABELS) as (keyof typeof DEAL_STAGE_CHOICE_LABELS)[];

type Step = 'form' | 'loading' | 'preview' | 'match' | 'matched';
type Failure = { error: string; message: string };
type Partner = CrmCandidates['partners'][number];

/** A command's refusal in the panel's words: an unavailable answer that isn't one of the CRM's own texts reads as too slow. */
function say(failure: Failure): string {
  return failure.error === 'unavailable' && failure.message !== COPY.CRM_UNREACHABLE(NAME) ? COPY.CRM_TOO_SLOW(NAME) : failure.message;
}

/** The CRM panel. Only an admin changes it; everyone else is told who does. */
export function CrmPanel({ admin, connection }: { admin: boolean; connection: CrmPanelConnection | null }) {
  if (!admin) return <p className="text-[13px] text-ink-3">{COPY.SETTINGS_ADMIN_ONLY}</p>;
  return <CrmPanelBody connection={connection} />;
}

function CrmPanelBody({ connection }: { connection: CrmPanelConnection | null }) {
  const needsKey = connection?.status === 'needs_key';
  const startsOff = connection?.status === 'off';
  const startsMatching = connection !== null && !needsKey && !startsOff && !connection.matched;
  const [step, setStep] = useState<Step>(connection === null || needsKey || startsOff ? 'form' : connection.matched ? 'matched' : 'loading');
  /** Disconnected: the form says so, with the address filled, and connects again (the matches stay). */
  const [off, setOff] = useState(startsOff);
  /**
   * The key was refused: the form, with Disconnect beside Connect (ruling F5), so a Twenty that is gone or a key that
   * can't be had again is no dead end. A key that works, or the Disconnect, ends it.
   */
  const [refused, setRefused] = useState(needsKey);
  const [confirming, setConfirming] = useState(false);
  const [baseUrl, setBaseUrl] = useState(connection?.baseUrl ?? '');
  const [key, setKey] = useState('');
  const [last4, setLast4] = useState(connection?.keyLast4 ?? '');
  const [errors, setErrors] = useState<{ baseUrl?: string; key?: string }>({});
  const [setup, setSetup] = useState<CrmSetup | null>(null);
  const [lostStage, setLostStage] = useState(false);
  const [byHand, setByHand] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(needsKey ? { ok: false, message: COPY.CRM_KEY_REFUSED(NAME) } : null);
  const [stages, setStages] = useState<CrmCandidates['stages']>([]);
  const [stageChoice, setStageChoice] = useState<Record<string, string>>({});
  const [stagesSaved, setStagesSaved] = useState(false);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerChoice, setPartnerChoice] = useState<Record<string, string>>({});
  const [more, setMore] = useState(false);
  const [slow, setSlow] = useState(false);
  /** What a partner row's search found, by account: added to that row's choices (final review, C5). */
  const [searched, setSearched] = useState<Record<string, CrmCompany[]>>({});
  /** The rows whose last search found nothing. */
  const [foundNone, setFoundNone] = useState<ReadonlySet<string>>(new Set());
  /** What the first read after the match brought: shown once, right after it (C6). */
  const [firstRead, setFirstRead] = useState<CrmFirstRead | null>(null);
  const [busy, startBusy] = useTransition();
  const started = useRef(false);
  /** The Lost stage was offered (or the match is being changed): the preview doesn't come back for it. */
  const lostAsked = useRef(false);
  /** Changing the match: the stage choices start from what is saved, not from the proposals. */
  const prefill = useRef(false);
  /** The preview is for a missing or wrong field, or for the Lost stage while it has not been offered. */
  const needsPreview = (found: CrmSetup) => found.partnerLink !== 'present' || (!found.lostStage && !lostAsked.current);

  const fail = (failure: Failure) => setNote({ ok: false, message: say(failure) });
  const wrong = () => setNote({ ok: false, message: COPY.SETTINGS_WRONG });

  /** Looks at the CRM: its stages with a proposal each, its partners one page at a time. `after` asks for the next page. */
  const look = async (after?: string) => {
    const out = await crmCandidatesAction(after === undefined ? {} : { after });
    if (!out.ok) {
      if (after === undefined) setStep('form');
      return fail(out);
    }
    setSetup(out.setup);
    // The field is there now, made by Desk or by hand: the steps to do by hand are done (final review, C1).
    if (out.setup.partnerLink === 'present') setByHand(false);
    if (needsPreview(out.setup)) {
      setStep('preview');
      return;
    }
    setNote(null);
    if (after === undefined) {
      setStages(out.stages);
      setStageChoice(Object.fromEntries(out.stages.map((s) => [s.value, (prefill.current ? out.current.stages[s.value] : out.proposed[s.value]) ?? ''])));
      setStagesSaved(false);
      setPartners([]);
      setPartnerChoice({});
      setSearched({});
      setFoundNone(new Set());
    }
    setPartners((current) => [...current, ...out.partners.filter((p) => !current.some((c) => c.accountId === p.accountId))]);
    setPartnerChoice((current) => ({ ...Object.fromEntries(out.partners.map((p) => [p.accountId, p.proposal?.id ?? ''])), ...current }));
    setMore(out.more);
    // A page with no partner at all but more to come: the CRM was too slow for even one lookup. Stop; the person asks again.
    setSlow(out.more && out.partners.length === 0);
    setStep('match');
  };

  // A connection that is there but not matched: look at the CRM once, to know where the setup stands.
  useEffect(() => {
    if (!startsMatching || started.current) return;
    started.current = true;
    void look().catch(wrong);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connect = () => {
    if (baseUrl.trim() === '') return void setErrors({ baseUrl: COPY.CRM_ADDRESS });
    setErrors({});
    setNote(null);
    startBusy(async () => {
      try {
        const out = await crmConnectAction({ kind: 'twenty', baseUrl: baseUrl.trim(), key });
        if (!out.ok) {
          const at = out.fieldErrors ?? {};
          if (at.baseUrl || at.key) return void setErrors({ ...(at.baseUrl ? { baseUrl: at.baseUrl } : {}), ...(at.key ? { key: at.key } : {}) });
          return fail(out);
        }
        setLast4(key.trim().slice(-4));
        setKey('');
        setSetup(out.setup);
        setOff(false);
        setRefused(false);
        // A new key at the same address keeps the connection and its match (final review, B-C1): the summary again.
        // Another address is a new connection, set up and matched from the start.
        if (out.matched) setStep('matched');
        else if (needsPreview(out.setup)) setStep('preview');
        else await look();
      } catch {
        wrong();
      }
    });
  };

  const addToCrm = () => startBusy(async () => {
    setNote(null);
    try {
      const out = await crmSetUpAction({ lostStage });
      if (!out.ok) {
        if (out.error === 'forbidden') return void setByHand(true);
        return fail(out);
      }
      setByHand(false);
      lostAsked.current = true;
      await look();
    } catch {
      wrong();
    }
  });

  const checkAgain = () => startBusy(async () => {
    setNote(null);
    // After the steps by hand, the stage Lost was offered already (in the preview): once the field is there, the stages
    // come next, as after a setup Desk made, and the preview never comes back for Lost (final review, C1).
    if (byHand) lostAsked.current = true;
    try {
      await look();
    } catch {
      wrong();
    }
  });

  const changeMatch = () => startBusy(async () => {
    setNote(null);
    setFirstRead(null);
    setStep('loading');
    prefill.current = true;
    lostAsked.current = true;
    try {
      await look();
    } catch {
      wrong();
    }
  });

  const saveStages = () => {
    if (stages.some((s) => !stageChoice[s.value])) return void setNote({ ok: false, message: COPY.CRM_STAGES_MISSING });
    setNote(null);
    setStagesSaved(true);
  };

  const morePartners = () => startBusy(async () => {
    setNote(null);
    try {
      await look(partners[partners.length - 1]?.accountId);
    } catch {
      wrong();
    }
  });

  /** A partner row's choices: the proposal, the candidates, then what its search found, each company once. */
  const choicesOf = (p: Partner): CrmCompany[] => {
    const all = [p.proposal, ...p.candidates, ...(searched[p.accountId] ?? [])].filter((c): c is CrmCompany => c !== null);
    return all.filter((c, i) => all.findIndex((other) => other.id === c.id) === i);
  };

  /** Looks for a row's company in the CRM by name (C5): 2 characters at least, as the command takes. */
  const find = (accountId: string, query: string) => {
    const text = query.trim();
    if (text.length < 2) return;
    startBusy(async () => {
      setNote(null);
      try {
        const out = await crmSearchCompaniesAction({ query: text });
        if (!out.ok) return fail(out);
        setSearched((all) => ({ ...all, [accountId]: [...(all[accountId] ?? []), ...out.companies] }));
        setFoundNone((all) => {
          const next = new Set(all);
          if (out.companies.length === 0) next.add(accountId);
          else next.delete(accountId);
          return next;
        });
      } catch {
        wrong();
      }
    });
  };

  const savePartners = () => startBusy(async () => {
    setNote(null);
    if (stages.some((s) => !stageChoice[s.value])) return void setNote({ ok: false, message: COPY.CRM_STAGES_MISSING });
    try {
      const out = await crmMatchAction({
        stages: stages.map((s) => ({ crmValue: s.value, crmLabel: s.label, desk: stageChoice[s.value] })),
        // Only the partners loaded here, each with its choice; "No match yet" is an empty id, which clears that match.
        // The partners not loaded keep their saved match: the command changes only the accounts named.
        partners: partners.map((p) => {
          const picked = choicesOf(p).find((c) => c.id === partnerChoice[p.accountId]);
          return { crmCompanyId: picked?.id ?? '', crmName: picked?.name ?? '', accountId: p.accountId };
        }),
      });
      if (!out.ok) return fail(out);
      setFirstRead(out.firstRead);
      setStep('matched');
    } catch {
      wrong();
    }
  });

  const readNow = () => startBusy(async () => {
    setNote(null);
    // The first read's line is of the match; a read of its own replaces it.
    setFirstRead(null);
    try {
      const out = await crmSyncAction();
      setNote(out.ok ? { ok: true, message: COPY.CRM_READ_DONE } : { ok: false, message: say(out) });
    } catch {
      wrong();
    }
  });

  // Disconnect never asks the CRM (T6 M2): a refusal is said in the command's own words, never as the CRM too slow, and
  // a call that never answered says the server couldn't be reached.
  const disconnect = () => startBusy(async () => {
    setNote(null);
    try {
      const out = await crmDisconnectAction();
      if (!out.ok) {
        setConfirming(false);
        return void setNote({ ok: false, message: out.message || COPY.ACTION_FAILED });
      }
      setConfirming(false);
      toast.success(COPY.CRM_DISCONNECTED(NAME));
      // The address stays in the form; the key is gone, here as in our records.
      setKey('');
      setLast4('');
      setFirstRead(null);
      setOff(true);
      setRefused(false);
      setStep('form');
    } catch {
      setConfirming(false);
      setNote({ ok: false, message: COPY.ACTION_FAILED });
    }
  });
  const askDisconnect = (
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} busy={busy} title={COPY.CRM_DISCONNECT_TITLE(NAME)} text={COPY.CRM_DISCONNECT_TEXT(NAME)}
      action={COPY.CRM_DISCONNECT} onConfirm={disconnect} />
  );

  const message = note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'text-sm text-ink-2' : 'text-sm text-danger'}>{note.message}</p>;

  if (step === 'loading') return <p role="status" className="text-sm text-ink-3">{COPY.CRM_LOADING(NAME)}</p>;

  if (step === 'matched') {
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-2">{COPY.CRM_CONNECTED(NAME)}</p>
        {firstRead && <p role="status" className="text-sm text-ink-2">{COPY.CRM_FIRST_READ(NAME, firstRead.deals, firstRead.problems)}</p>}
        <p className="flex flex-wrap gap-x-2 text-[13px] text-ink-3"><span>{baseUrl}</span><span>{COPY.CRM_KEY_SHOWN(last4)}</span></p>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" disabled={busy} aria-busy={busy} onClick={readNow}>{COPY.CRM_READ_NOW}</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={changeMatch}>{COPY.CRM_MATCH_AGAIN}</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(true)}>{COPY.CRM_DISCONNECT}</Button>
          {message}
        </div>
        {askDisconnect}
      </div>
    );
  }

  if (step === 'preview') {
    const wrongType = setup?.partnerLink === 'wrong_type';
    return (
      <div className="space-y-3">
        <h3 className="text-sm font-medium">{COPY.CRM_PREVIEW_TITLE(NAME)}</h3>
        {wrongType ? (
          <p className="text-sm text-ink-2">{COPY.CRM_FIELD_WRONG}</p>
        ) : (
          <>
            <p className="text-sm text-ink-2">{setup?.partnerLink === 'present' ? COPY.CRM_FIELD_THERE(NAME) : COPY.CRM_PREVIEW_FIELD}</p>
            {!setup?.lostStage && (
              <label className="flex items-center gap-2 text-sm text-ink-2">
                <input type="checkbox" checked={lostStage} onChange={(e) => setLostStage(e.target.checked)} />
                {COPY.CRM_PREVIEW_LOST}
              </label>
            )}
          </>
        )}
        {byHand && <p role="alert" className="text-sm text-ink-2">{COPY.CRM_BY_HAND}</p>}
        <div className="flex flex-wrap items-center gap-3">
          {!wrongType && !byHand && <Button type="button" variant="primary" disabled={busy} aria-busy={busy} onClick={addToCrm}>{COPY.CRM_SET_UP(NAME)}</Button>}
          {(wrongType || byHand) && <Button type="button" variant="secondary" disabled={busy} aria-busy={busy} onClick={checkAgain}>{COPY.CRM_CHECK_AGAIN}</Button>}
          {message}
        </div>
      </div>
    );
  }

  if (step === 'match') {
    return (
      <div className="space-y-4">
        <p className="text-[13px] text-ink-3">{COPY.CRM_FIELD_THERE(NAME)}</p>
        <section aria-labelledby="crm-stages-heading" className="space-y-2">
          <h3 id="crm-stages-heading" className="text-sm font-medium">{COPY.CRM_STAGES_TITLE}</h3>
          <p className="text-[13px] text-ink-3">{COPY.CRM_STAGES_INTRO(NAME)}</p>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {stages.map((stage) => (
              <li key={stage.value} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
                <span>{stage.label}</span>
                <select aria-label={stage.label} className={`${fieldControl} h-8 max-w-48 py-0`} value={stageChoice[stage.value] ?? ''}
                  onChange={(e) => setStageChoice({ ...stageChoice, [stage.value]: e.target.value })}>
                  <option value="">{COPY.CRM_PICK_ONE}</option>
                  {DESK_STAGES.map((desk) => <option key={desk} value={desk}>{DEAL_STAGE_CHOICE_LABELS[desk]}</option>)}
                </select>
              </li>
            ))}
          </ul>
          {!stagesSaved && <Button type="button" variant="primary" size="sm" onClick={saveStages}>{COPY.CRM_STAGES_SAVE}</Button>}
        </section>
        {stagesSaved && (
          <section aria-labelledby="crm-partners-heading" className="space-y-2">
            <h3 id="crm-partners-heading" className="text-sm font-medium">{COPY.CRM_PARTNERS_TITLE}</h3>
            <p className="text-[13px] text-ink-3">{COPY.CRM_PARTNERS_INTRO(NAME)}</p>
            {partners.length > 0 && (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {partners.map((p) => (
                  <li key={p.accountId} className="grid gap-1 px-3 py-1.5 text-sm">
                    <div className="flex items-center justify-between gap-3">
                      <span id={`crm-partner-${p.accountId}`} className="min-w-0 truncate">{p.company}</span>
                      <select aria-label={p.company} className={`${fieldControl} h-8 max-w-64 py-0`} value={partnerChoice[p.accountId] ?? ''}
                        onChange={(e) => setPartnerChoice({ ...partnerChoice, [p.accountId]: e.target.value })}>
                        <option value="">{COPY.CRM_NO_MATCH}</option>
                        {choicesOf(p).map((c) => <option key={c.id} value={c.id}>{c.website ? `${c.name} (${c.website})` : c.name}</option>)}
                      </select>
                    </div>
                    {/* A company with another website and another name in the CRM: found by its name there (C5). */}
                    <form className="flex items-center justify-end gap-1"
                      onSubmit={(event) => {
                        event.preventDefault();
                        find(p.accountId, String(new FormData(event.currentTarget).get('query') ?? ''));
                      }}>
                      <input type="search" name="query" aria-label={COPY.CRM_FIND(NAME)} aria-describedby={`crm-partner-${p.accountId}`} placeholder={COPY.CRM_FIND(NAME)}
                        maxLength={100} autoComplete="off" className={`${fieldControl} h-7 max-w-64 py-0 text-[13px]`} />
                      <Button type="submit" variant="ghost" size="sm" className="h-7 px-2" disabled={busy} aria-label={COPY.CRM_FIND(NAME)}>
                        <Search className="h-4 w-4" aria-hidden />
                      </Button>
                    </form>
                    {foundNone.has(p.accountId) && <p role="status" className="text-right text-xs text-ink-3">{COPY.CRM_FIND_NONE(NAME)}</p>}
                  </li>
                ))}
              </ul>
            )}
            {slow && <p role="alert" className="text-sm text-danger">{COPY.CRM_TOO_SLOW(NAME)}</p>}
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="primary" size="sm" disabled={busy} aria-busy={busy} onClick={savePartners}>{COPY.CRM_PARTNERS_SAVE}</Button>
              {more && <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={morePartners}>{COPY.CRM_PARTNERS_MORE}</Button>}
            </div>
          </section>
        )}
        {message}
      </div>
    );
  }

  return (
    <form noValidate className="space-y-3" onSubmit={(event) => { event.preventDefault(); connect(); }}>
      <p className="text-sm text-ink-2">{off ? COPY.CRM_OFF(NAME) : COPY.CRM_INTRO}</p>
      {message}
      <div className="grid max-w-md gap-3">
        <Field label={COPY.CRM_KIND_LABEL}>
          {() => <select className={fieldControl} value="twenty" onChange={() => undefined}><option value="twenty">{NAME}</option></select>}
        </Field>
        <Field label={COPY.CRM_ADDRESS_LABEL} hint={COPY.CRM_ADDRESS_HINT} {...(errors.baseUrl ? { error: errors.baseUrl } : {})}>
          {(describedBy) => (
            <input className={fieldControl} value={baseUrl} inputMode="url" autoComplete="off" aria-describedby={describedBy}
              onChange={(e) => setBaseUrl(e.target.value)} />
          )}
        </Field>
        <Field label={COPY.CRM_KEY_LABEL} hint={COPY.CRM_KEY_HINT} {...(errors.key ? { error: errors.key } : {})}>
          {(describedBy) => (
            <input className={fieldControl} type="password" value={key} autoComplete="off" aria-describedby={describedBy}
              onChange={(e) => setKey(e.target.value)} />
          )}
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>{off ? COPY.CRM_CONNECT_AGAIN : COPY.CRM_CONNECT}</Button>
        {refused && !off && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(true)}>{COPY.CRM_DISCONNECT}</Button>}
      </div>
      {refused && !off && askDisconnect}
    </form>
  );
}
