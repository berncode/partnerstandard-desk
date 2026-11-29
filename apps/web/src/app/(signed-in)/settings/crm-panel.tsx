'use client';

// Settings, "CRM" (design-crm-connection, "Connecting"): connect, preview what is added to the CRM, match the stages,
// match the partners, then a summary. Every call goes through a server action; the key is typed once and never comes back.
import { COPY, CRM_NAMES, DEAL_STAGE_CHOICE_LABELS } from '@partner-desk/copy';
import type { CrmCandidates } from '@partner-desk/commands';
import type { CrmSetup } from '@partner-desk/core';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Field, fieldControl } from '@/markets/fields';
import { Button } from '@/ui/button';
import { crmCandidatesAction, crmConnectAction, crmMatchAction, crmSetUpAction, crmSyncAction } from './crm-actions';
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
  const startsMatching = connection !== null && !needsKey && !connection.matched;
  const [step, setStep] = useState<Step>(connection === null || needsKey ? 'form' : connection.matched ? 'matched' : 'loading');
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
  const [busy, startBusy] = useTransition();
  const started = useRef(false);
  /** Whether this connection was matched before: a new key then never overwrites that match. */
  const wasMatched = useRef(connection?.matched === true);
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
        // A new key for a connection that was matched keeps its match.
        if (wasMatched.current) setStep('matched');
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
    try {
      await look();
    } catch {
      wrong();
    }
  });

  const changeMatch = () => startBusy(async () => {
    setNote(null);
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

  const savePartners = () => startBusy(async () => {
    setNote(null);
    if (stages.some((s) => !stageChoice[s.value])) return void setNote({ ok: false, message: COPY.CRM_STAGES_MISSING });
    try {
      const out = await crmMatchAction({
        stages: stages.map((s) => ({ crmValue: s.value, crmLabel: s.label, desk: stageChoice[s.value] })),
        // Only the partners loaded here, each with its choice; "No match yet" is an empty id, which clears that match.
        // The partners not loaded keep their saved match: the command changes only the accounts named.
        partners: partners.map((p) => {
          const picked = [p.proposal, ...p.candidates].find((c) => c && c.id === partnerChoice[p.accountId]);
          return { crmCompanyId: picked?.id ?? '', crmName: picked?.name ?? '', accountId: p.accountId };
        }),
      });
      if (!out.ok) return fail(out);
      setStep('matched');
    } catch {
      wrong();
    }
  });

  const readNow = () => startBusy(async () => {
    setNote(null);
    try {
      const out = await crmSyncAction();
      setNote(out.ok ? { ok: true, message: COPY.CRM_READ_DONE } : { ok: false, message: say(out) });
    } catch {
      wrong();
    }
  });

  const message = note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'text-sm text-ink-2' : 'text-sm text-danger'}>{note.message}</p>;

  if (step === 'loading') return <p role="status" className="text-sm text-ink-3">{COPY.CRM_LOADING}</p>;

  if (step === 'matched') {
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-2">{COPY.CRM_CONNECTED(NAME)}</p>
        <p className="flex flex-wrap gap-x-2 text-[13px] text-ink-3"><span>{baseUrl}</span><span>{COPY.CRM_KEY_SHOWN(last4)}</span></p>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" disabled={busy} aria-busy={busy} onClick={readNow}>{COPY.CRM_READ_NOW}</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={changeMatch}>{COPY.CRM_MATCH_AGAIN}</Button>
          {message}
        </div>
      </div>
    );
  }

  if (step === 'preview') {
    const wrongType = setup?.partnerLink === 'wrong_type';
    return (
      <div className="space-y-3">
        <h3 className="text-sm font-medium">{COPY.CRM_PREVIEW_TITLE}</h3>
        {wrongType ? (
          <p className="text-sm text-ink-2">{COPY.CRM_FIELD_WRONG}</p>
        ) : (
          <>
            <p className="text-sm text-ink-2">{setup?.partnerLink === 'present' ? COPY.CRM_FIELD_THERE : COPY.CRM_PREVIEW_FIELD}</p>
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
          {!wrongType && !byHand && <Button type="button" variant="primary" disabled={busy} aria-busy={busy} onClick={addToCrm}>{COPY.CRM_SET_UP}</Button>}
          {(wrongType || byHand) && <Button type="button" variant="secondary" disabled={busy} aria-busy={busy} onClick={checkAgain}>{COPY.CRM_CHECK_AGAIN}</Button>}
          {message}
        </div>
      </div>
    );
  }

  if (step === 'match') {
    return (
      <div className="space-y-4">
        <p className="text-[13px] text-ink-3">{COPY.CRM_FIELD_THERE}</p>
        <section aria-labelledby="crm-stages-heading" className="space-y-2">
          <h3 id="crm-stages-heading" className="text-sm font-medium">{COPY.CRM_STAGES_TITLE}</h3>
          <p className="text-[13px] text-ink-3">{COPY.CRM_STAGES_INTRO}</p>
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
            <p className="text-[13px] text-ink-3">{COPY.CRM_PARTNERS_INTRO}</p>
            {partners.length > 0 && (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {partners.map((p) => {
                  const choices = p.proposal && !p.candidates.some((c) => c.id === p.proposal?.id) ? [p.proposal, ...p.candidates] : p.candidates;
                  return (
                    <li key={p.accountId} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
                      <span className="min-w-0 truncate">{p.company}</span>
                      <select aria-label={p.company} className={`${fieldControl} h-8 max-w-64 py-0`} value={partnerChoice[p.accountId] ?? ''}
                        onChange={(e) => setPartnerChoice({ ...partnerChoice, [p.accountId]: e.target.value })}>
                        <option value="">{COPY.CRM_NO_MATCH}</option>
                        {choices.map((c) => <option key={c.id} value={c.id}>{c.website ? `${c.name} (${c.website})` : c.name}</option>)}
                      </select>
                    </li>
                  );
                })}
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
      <p className="text-sm text-ink-2">{COPY.CRM_INTRO}</p>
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
      <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>{COPY.CRM_CONNECT}</Button>
    </form>
  );
}
