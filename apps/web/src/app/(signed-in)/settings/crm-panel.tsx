'use client';

// Settings, "CRM" (design-crm-connection, "Connecting"; design-hubspot-connection for HubSpot): pick the CRM, connect,
// preview what is added to it, match the pipelines (HubSpot), the stages and the partners, then a summary. Every call
// goes through a server action; the key is typed once and never comes back. Every text names the CRM picked or
// connected; HubSpot's own steps are drawn by crm-hubspot.tsx.
import { COPY, CRM_NAMES, crmUnreachable, DEAL_STAGE_CHOICE_LABELS } from '@partner-desk/copy';
import type { CrmCandidates, CrmFirstRead } from '@partner-desk/commands';
import type { CrmChoice, CrmCompany, CrmKind, CrmPipeline, CrmSetup } from '@partner-desk/core';
import { Search } from 'lucide-react';
import { useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Field, fieldControl } from '@/markets/fields';
import { Button } from '@/ui/button';
import { ConfirmDialog } from '@/ui/confirm-dialog';
import { crmCandidatesAction, crmConnectAction, crmDisconnectAction, crmMatchAction, crmSearchCompaniesAction, crmSetUpAction, crmSyncAction } from './crm-actions';
import type { CrmPanelConnection } from './crm-data';
import {
  choicePartners, fieldInputOf, HubSpotFieldStep, HubSpotKeyField, HubSpotPartners, HubSpotPipelines, namesField, pipelinesInput, pipelinesReady,
  stageGroups, tickPipeline, type FieldPick, type PipelinePick,
} from './crm-hubspot';

const DESK_STAGES = Object.keys(DEAL_STAGE_CHOICE_LABELS) as (keyof typeof DEAL_STAGE_CHOICE_LABELS)[];
/** The CRMs an admin picks from, Twenty first. */
const KINDS: readonly CrmKind[] = ['twenty', 'hubspot'];

type Step = 'form' | 'loading' | 'preview' | 'match' | 'matched';
type Failure = { error: string; message: string };
type Partner = CrmCandidates['partners'][number];

/** A command's refusal in the panel's words: an unavailable answer that isn't the CRM's own unreachable text reads as too slow. */
function say(failure: Failure, kind: CrmKind): string {
  return failure.error === 'unavailable' && failure.message !== crmUnreachable(kind) ? COPY.CRM_TOO_SLOW(CRM_NAMES[kind]) : failure.message;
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
  /** The CRM: the connection's, else the one picked on the form (Twenty first). Every text names it. */
  const [kind, setKind] = useState<CrmKind>(connection?.kind ?? 'twenty');
  const name = CRM_NAMES[kind];
  const hub = kind === 'hubspot';
  /** The CRM of the connection there is, refused or disconnected too: Disconnect and the line that it is off name it, whichever the form picks. */
  const [connectedKind, setConnectedKind] = useState<CrmKind | null>(connection?.kind ?? null);
  const connectedName = CRM_NAMES[connectedKind ?? kind];
  /** Disconnected: the form says so, with the address filled, and connects again (the matches stay). */
  const [off, setOff] = useState(startsOff);
  /**
   * The key was refused: the form, with Disconnect beside Connect (ruling F5), so a Twenty that is gone or a key that
   * can't be had again is no dead end. A key that works, or the Disconnect, ends it.
   */
  const [refused, setRefused] = useState(needsKey);
  const [confirming, setConfirming] = useState(false);
  /** Twenty's address, as typed. */
  const [baseUrl, setBaseUrl] = useState(connection?.kind === 'twenty' ? connection.baseUrl : '');
  /** HubSpot's address: where the account opens, as its Connect answered it (none is typed); '' when not known. */
  const [home, setHome] = useState(connection?.kind === 'hubspot' ? connection.baseUrl : '');
  const [key, setKey] = useState('');
  const [last4, setLast4] = useState(connection?.keyLast4 ?? '');
  const [errors, setErrors] = useState<{ baseUrl?: string; key?: string }>({});
  const [setup, setSetup] = useState<CrmSetup | null>(null);
  const [lostStage, setLostStage] = useState(false);
  const [byHand, setByHand] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; message: string } | null>(needsKey ? { ok: false, message: COPY.CRM_KEY_REFUSED(name) } : null);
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
  /** HubSpot's field step: the account's own dropdown or a new field, the new field's name, and HubSpot's refusal at it. */
  const [fieldPick, setFieldPick] = useState<FieldPick>('use');
  const [fieldName, setFieldName] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  /** HubSpot's pipelines, those ticked with the one for new deals, and a refusal at them. */
  const [pipelines, setPipelines] = useState<CrmPipeline[]>([]);
  const [pipelinePick, setPipelinePick] = useState<PipelinePick>({ ticked: [], forNew: null });
  const [pipelinesError, setPipelinesError] = useState<string | null>(null);
  /** How the partners are matched: Twenty's companies, or HubSpot's choices (the account's own) or none (Desk's own field). */
  const [partnerStep, setPartnerStep] = useState<CrmCandidates['partnerStep']>('companies');
  const [choices, setChoices] = useState<CrmChoice[]>([]);
  const [partnersError, setPartnersError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const started = useRef(false);
  /** The Lost stage was offered (or the match is being changed): the preview doesn't come back for it. */
  const lostAsked = useRef(false);
  /** Changing the match: the stage choices start from what is saved, not from the proposals. */
  const prefill = useRef(false);
  /**
   * The preview is for a missing or wrong field, or (Twenty) for the Lost stage while it has not been offered. HubSpot
   * has Lost in every pipeline: its preview is for the field only.
   */
  const needsPreview = (found: CrmSetup) => found.partnerLink !== 'present' || (!hub && !found.lostStage && !lostAsked.current);
  /**
   * The deal field Desk uses, by its name (fix wave F5): Twenty's Partner; HubSpot's as its last look found it, else
   * the one Desk makes (the panel hasn't looked at HubSpot yet, as when it opens on the summary).
   */
  const fieldLabel = (of: CrmKind) => (of === 'hubspot' ? setup?.partnerField?.label || COPY.HUBSPOT_FIELD_LABEL : COPY.TWENTY_FIELD_LABEL);
  /** The stages to match, by pipeline: HubSpot's of the ticked pipelines only. */
  const groups = stageGroups(stages, hub ? pipelines : null, pipelinePick.ticked);
  const shownStages = groups.flatMap((group) => group.stages);

  const fail = (failure: Failure) => setNote({ ok: false, message: say(failure, kind) });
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
      // HubSpot: the pipelines as saved, else as proposed (its own pipeline ticked and for new deals); the step its field
      // asks for.
      setPipelines(out.pipelines);
      setPipelinePick(out.pipelines.length > 0 ? out.current.pipelines : { ticked: [], forNew: null });
      setPipelinesError(null);
      setPartnerStep(out.partnerStep);
      setChoices(out.choices);
      setPartnersError(null);
    }
    setPartners((current) => [...current, ...out.partners.filter((p) => !current.some((c) => c.accountId === p.accountId))]);
    // Each from its proposal: the saved match, else the company (or the choice) with the partner's name; none is New choice.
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
    if (!hub && baseUrl.trim() === '') return void setErrors({ baseUrl: COPY.CRM_ADDRESS });
    setErrors({});
    setNote(null);
    startBusy(async () => {
      try {
        const out = await crmConnectAction(hub ? { kind: 'hubspot', key } : { kind: 'twenty', baseUrl: baseUrl.trim(), key });
        if (!out.ok) {
          const at = out.fieldErrors ?? {};
          if (at.baseUrl || at.key) return void setErrors({ ...(at.baseUrl ? { baseUrl: at.baseUrl } : {}), ...(at.key ? { key: at.key } : {}) });
          return fail(out);
        }
        setLast4(key.trim().slice(-4));
        setKey('');
        setSetup(out.setup);
        setConnectedKind(kind);
        if (hub) setHome(out.home ?? '');
        setOff(false);
        setRefused(false);
        setFieldPick('use');
        setFieldName('');
        setFieldError(null);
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
    setFieldError(null);
    // HubSpot: the field picked or named; a new one needs its name before anything is asked.
    const field = hub && setup ? fieldInputOf(setup, fieldPick, fieldName) : undefined;
    if (field === null) return void setFieldError(COPY.REQUIRED(COPY.HUBSPOT_FIELD_NAME));
    try {
      const out = await crmSetUpAction(hub ? { lostStage: false, field } : { lostStage });
      if (!out.ok) {
        // HubSpot: no steps to do by hand (each choice carries Desk's own id); a refusal at the field shows under its name.
        if (hub) {
          const at = out.fieldErrors?.field;
          if (at && setup && namesField(setup, fieldPick)) return void setFieldError(at);
          return fail(out);
        }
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

  /** HubSpot: a pipeline ticked or not, and the one for new deals among the ticked. */
  const tick = (id: string, on: boolean) => {
    setPipelinesError(null);
    setPipelinePick((now) => tickPipeline(pipelines, now, id, on));
  };
  const pickForNew = (id: string) => {
    setPipelinesError(null);
    setPipelinePick((now) => ({ ...now, forNew: id }));
  };

  /** The stages can be saved: HubSpot's pipelines first, then every stage shown matched. Says what is missing where. */
  const stagesReady = (): boolean => {
    if (hub && !pipelinesReady(pipelinePick)) {
      setPipelinesError(COPY.HUBSPOT_PIPELINES_NONE);
      return false;
    }
    if (shownStages.some((s) => !stageChoice[s.value])) {
      setNote({ ok: false, message: COPY.CRM_STAGES_MISSING });
      return false;
    }
    return true;
  };

  const saveStages = () => {
    if (!stagesReady()) return;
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

  /** The partners as the match sends them, by the step: Twenty's companies, the account's choices, or none. */
  const partnersInput = () => {
    if (partnerStep === 'none') return [];
    if (partnerStep === 'choices') return choicePartners(partners, choices, partnerChoice);
    // Only the partners loaded here, each with its choice; "No match yet" is an empty id, which clears that match.
    // The partners not loaded keep their saved match: the command changes only the accounts named.
    return partners.map((p) => {
      const picked = choicesOf(p).find((c) => c.id === partnerChoice[p.accountId]);
      return { crmCompanyId: picked?.id ?? '', crmName: picked?.name ?? '', accountId: p.accountId };
    });
  };

  const savePartners = () => startBusy(async () => {
    setNote(null);
    setPipelinesError(null);
    setPartnersError(null);
    if (!stagesReady()) return;
    try {
      const out = await crmMatchAction({
        stages: shownStages.map((s) => ({ crmValue: s.value, crmLabel: s.label, desk: stageChoice[s.value] })),
        partners: partnersInput(),
        ...(hub ? { pipelines: pipelinesInput(pipelines, pipelinePick) } : {}),
      });
      if (!out.ok) {
        // HubSpot: a refusal at the pipelines or the partners shows there.
        const at = out.fieldErrors ?? {};
        if (hub && at.pipelines) return void setPipelinesError(at.pipelines);
        if (hub && at.partners) return void setPartnersError(at.partners);
        return fail(out);
      }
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
      setNote(out.ok ? { ok: true, message: COPY.CRM_READ_DONE } : { ok: false, message: say(out, kind) });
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
      toast.success(COPY.CRM_DISCONNECTED(connectedName));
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
    <ConfirmDialog open={confirming} onOpenChange={setConfirming} busy={busy} title={COPY.CRM_DISCONNECT_TITLE(connectedName)} text={COPY.CRM_DISCONNECT_TEXT(connectedName, fieldLabel(connectedKind ?? kind))}
      action={COPY.CRM_DISCONNECT} onConfirm={disconnect} />
  );

  const message = note && <p role={note.ok ? 'status' : 'alert'} className={note.ok ? 'text-sm text-ink-2' : 'text-sm text-danger'}>{note.message}</p>;

  if (step === 'loading') return <p role="status" className="text-sm text-ink-3">{COPY.CRM_LOADING(name)}</p>;

  if (step === 'matched') {
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-2">{COPY.CRM_CONNECTED(name)}</p>
        {firstRead && <p role="status" className="text-sm text-ink-2">{COPY.CRM_FIRST_READ(name, firstRead.deals, firstRead.problems)}</p>}
        <p className="flex flex-wrap gap-x-2 text-[13px] text-ink-3">
          {/* HubSpot's address is where the account opens: a link to it. Twenty's is the address typed, as text. */}
          {hub ? home !== '' && <a href={home} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">{home}</a> : <span>{baseUrl}</span>}
          <span>{COPY.CRM_KEY_SHOWN(last4)}</span>
        </p>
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

  if (step === 'preview' && hub && setup) {
    return (
      <div className="space-y-3">
        <HubSpotFieldStep setup={setup} pick={fieldPick} name={fieldName} {...(fieldError ? { error: fieldError } : {})}
          onPick={(pick) => { setFieldPick(pick); setFieldError(null); }} onName={(typed) => { setFieldName(typed); setFieldError(null); }} />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="primary" disabled={busy} aria-busy={busy} onClick={addToCrm}>{COPY.CRM_SET_UP(name)}</Button>
          {message}
        </div>
      </div>
    );
  }

  if (step === 'preview') {
    const wrongType = setup?.partnerLink === 'wrong_type';
    return (
      <div className="space-y-3">
        <h3 className="text-sm font-medium">{COPY.CRM_PREVIEW_TITLE(name)}</h3>
        {wrongType ? (
          <p className="text-sm text-ink-2">{COPY.CRM_FIELD_WRONG}</p>
        ) : (
          <>
            <p className="text-sm text-ink-2">{setup?.partnerLink === 'present' ? COPY.CRM_FIELD_THERE(name, fieldLabel(kind)) : COPY.CRM_PREVIEW_FIELD}</p>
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
          {!wrongType && !byHand && <Button type="button" variant="primary" disabled={busy} aria-busy={busy} onClick={addToCrm}>{COPY.CRM_SET_UP(name)}</Button>}
          {(wrongType || byHand) && <Button type="button" variant="secondary" disabled={busy} aria-busy={busy} onClick={checkAgain}>{COPY.CRM_CHECK_AGAIN}</Button>}
          {message}
        </div>
      </div>
    );
  }

  if (step === 'match') {
    return (
      <div className="space-y-4">
        <p className="text-[13px] text-ink-3">{COPY.CRM_FIELD_THERE(name, fieldLabel(kind))}</p>
        {hub && <HubSpotPipelines pipelines={pipelines} pick={pipelinePick} error={pipelinesError} onTick={tick} onForNew={pickForNew} />}
        <section aria-labelledby="crm-stages-heading" className="space-y-2">
          <h3 id="crm-stages-heading" className="text-sm font-medium">{COPY.CRM_STAGES_TITLE}</h3>
          <p className="text-[13px] text-ink-3">{COPY.CRM_STAGES_INTRO(name)}</p>
          {groups.map(({ pipeline, stages: own }) => (
            <div key={pipeline?.id ?? ''} className="space-y-1">
              {/* HubSpot: each ticked pipeline's stages under its name; a stage is named with its pipeline's (two may share a name). */}
              {pipeline && <h4 id={`crm-pipeline-${pipeline.position}`} className="text-xs font-medium text-ink-3">{pipeline.label}</h4>}
              <ul className="divide-y divide-line rounded-lg border border-line">
                {own.map((stage) => (
                  <li key={stage.value} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
                    <span id={pipeline ? `crm-stage-${stage.position}` : undefined}>{stage.label}</span>
                    <select className={`${fieldControl} h-8 max-w-48 py-0`} value={stageChoice[stage.value] ?? ''}
                      {...(pipeline ? { 'aria-labelledby': `crm-pipeline-${pipeline.position} crm-stage-${stage.position}` } : { 'aria-label': stage.label })}
                      onChange={(e) => setStageChoice({ ...stageChoice, [stage.value]: e.target.value })}>
                      <option value="">{COPY.CRM_PICK_ONE}</option>
                      {DESK_STAGES.map((desk) => <option key={desk} value={desk}>{DEAL_STAGE_CHOICE_LABELS[desk]}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {!stagesSaved && <Button type="button" variant="primary" size="sm" onClick={saveStages}>{COPY.CRM_STAGES_SAVE}</Button>}
        </section>
        {stagesSaved && (
          <section aria-labelledby="crm-partners-heading" className="space-y-2">
            <h3 id="crm-partners-heading" className="text-sm font-medium">{COPY.CRM_PARTNERS_TITLE}</h3>
            {partnerStep === 'companies' ? (
              <>
                <p className="text-[13px] text-ink-3">{COPY.CRM_PARTNERS_INTRO(name)}</p>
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
                          <input type="search" name="query" aria-label={COPY.CRM_FIND(name)} aria-describedby={`crm-partner-${p.accountId}`} placeholder={COPY.CRM_FIND(name)}
                            maxLength={100} autoComplete="off" className={`${fieldControl} h-7 max-w-64 py-0 text-[13px]`} />
                          <Button type="submit" variant="ghost" size="sm" className="h-7 px-2" disabled={busy} aria-label={COPY.CRM_FIND(name)}>
                            <Search className="h-4 w-4" aria-hidden />
                          </Button>
                        </form>
                        {foundNone.has(p.accountId) && <p role="status" className="text-right text-xs text-ink-3">{COPY.CRM_FIND_NONE(name)}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <HubSpotPartners step={partnerStep} label={setup?.partnerField?.label || COPY.HUBSPOT_FIELD_LABEL} partners={partners} choices={choices}
                picked={partnerChoice} error={partnersError} onPick={(accountId, value) => setPartnerChoice({ ...partnerChoice, [accountId]: value })} />
            )}
            {slow && <p role="alert" className="text-sm text-danger">{COPY.CRM_TOO_SLOW(name)}</p>}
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
      {/* Disconnected: HubSpot's own words, a Service Key of the same account; Twenty's, its address (fix wave F6). */}
      <p className="text-sm text-ink-2">{off ? (connectedKind === 'hubspot' ? COPY.HUBSPOT_OFF : COPY.CRM_OFF(connectedName)) : COPY.CRM_INTRO}</p>
      {message}
      <div className="grid max-w-md gap-3">
        <fieldset className="grid content-start gap-1">
          <legend className="mb-1 text-xs font-medium text-ink-3">{COPY.CRM_KIND_LABEL}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {KINDS.map((option) => (
              <label key={option} className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name="crm-kind" value={option} className="accent-brand" checked={kind === option} disabled={busy}
                  onChange={() => { setKind(option); setKey(''); setErrors({}); }} />
                {CRM_NAMES[option]}
              </label>
            ))}
          </div>
        </fieldset>
        {hub ? (
          <HubSpotKeyField value={key} {...(errors.key ? { error: errors.key } : {})} onChange={setKey} />
        ) : (
          <>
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
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {/* Again: the CRM that was disconnected. The other one picked instead is a first connect. */}
        <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>{off && kind === connectedKind ? COPY.CRM_CONNECT_AGAIN : COPY.CRM_CONNECT}</Button>
        {refused && !off && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirming(true)}>{COPY.CRM_DISCONNECT}</Button>}
      </div>
      {refused && !off && askDisconnect}
    </form>
  );
}
