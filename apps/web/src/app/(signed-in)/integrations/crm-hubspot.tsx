'use client';

// HubSpot's side panel on Integrations, its own steps (design-hubspot-connection, "Connecting"): the key, the field (Desk's, the account's
// own dropdown, or a new one the admin names), the pipelines that hold partner deals with the one new deals go to, the
// stages of those only, and the partners matched to the account's own choices. The panel (crm-panel.tsx) keeps the state
// and calls the commands; these draw HubSpot's parts with the panel's own components and look.
import type { CrmCandidates } from '@partner-desk/commands';
import { pipelineOf, type CrmChoice, type CrmPipeline, type CrmSetup, type CrmStage } from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import { useId } from 'react';
import { Field, fieldControl } from '@/markets/fields';

type Partner = CrmCandidates['partners'][number];

/** The key: HubSpot needs no address, only a Service Key. */
export function HubSpotKeyField({ value, error, onChange }: { value: string; error?: string; onChange: (key: string) => void }) {
  return (
    <Field label={COPY.HUBSPOT_KEY_LABEL} hint={COPY.HUBSPOT_KEY_HINT} {...(error ? { error } : {})}>
      {(describedBy) => (
        <input className={fieldControl} type="password" value={value} autoComplete="off" aria-describedby={describedBy}
          onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

/** With the account's own dropdown labeled Partner: use it, or make a new field. */
export type FieldPick = 'use' | 'make';
/** What "Add to HubSpot" sends as `field`: the account's dropdown by its internal name, or a new field with this label. */
export type FieldInput = { use: string } | { make: string };

/** The name box shows where the admin names a new field: beside a field of another kind, or in place of the account's dropdown. */
export const namesField = (setup: CrmSetup, pick: FieldPick): boolean =>
  setup.partnerLink === 'wrong_type' || (setup.partnerLink === 'theirs' && pick === 'make');

/** The field "Add to HubSpot" sets up: Desk's own named Partner when none is there; null while the name box is empty. */
export function fieldInputOf(setup: CrmSetup, pick: FieldPick, name: string): FieldInput | null {
  if (setup.partnerLink === 'theirs' && pick === 'use' && setup.partnerField) return { use: setup.partnerField.name };
  if (!namesField(setup, pick)) return { make: COPY.HUBSPOT_FIELD_LABEL };
  const typed = name.trim();
  return typed === '' ? null : { make: typed };
}

/** The field step, before "Add to HubSpot": what Desk adds, or the choice beside a field labeled Partner that is there. No Lost: HubSpot has it in every pipeline. */
export function HubSpotFieldStep({ setup, pick, name, error, onPick, onName }: {
  setup: CrmSetup; pick: FieldPick; name: string;
  /** HubSpot's refusal at the field (a name taken, a right the key lacks), under the name box. */
  error?: string;
  onPick: (pick: FieldPick) => void; onName: (name: string) => void;
}) {
  const leadId = useId();
  const nameBox = (
    <div className="grid max-w-md gap-3">
      <Field label={COPY.HUBSPOT_FIELD_NAME} {...(error ? { error } : {})}>
        {(describedBy) => (
          <input className={fieldControl} value={name} maxLength={100} autoComplete="off" aria-describedby={describedBy}
            aria-invalid={error ? true : undefined} onChange={(e) => onName(e.target.value)} />
        )}
      </Field>
    </div>
  );
  if (setup.partnerLink === 'theirs') {
    return (
      <>
        <p id={leadId} className="text-sm text-ink-2">{COPY.HUBSPOT_FIELD_THEIRS}</p>
        <fieldset className="grid gap-1.5" aria-labelledby={leadId}>
          {(['use', 'make'] as const).map((option) => (
            <label key={option} className="flex cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="crm-hubspot-field" className="accent-brand" checked={pick === option} onChange={() => onPick(option)} />
              {option === 'use' ? COPY.HUBSPOT_FIELD_USE : COPY.HUBSPOT_FIELD_MAKE}
            </label>
          ))}
          {pick === 'make' && <div className="pl-6">{nameBox}</div>}
        </fieldset>
      </>
    );
  }
  if (setup.partnerLink === 'wrong_type') {
    return (
      <>
        <p className="text-sm text-ink-2">{COPY.HUBSPOT_FIELD_OTHER_KIND}</p>
        {nameBox}
      </>
    );
  }
  return (
    <>
      <h3 className="text-sm font-medium">{COPY.CRM_PREVIEW_TITLE(CRM_NAMES.hubspot)}</h3>
      <p className="text-sm text-ink-2">{COPY.HUBSPOT_PREVIEW_FIELD(COPY.HUBSPOT_FIELD_LABEL)}</p>
    </>
  );
}

/** The ticked pipelines, in the CRM's order, and the one new deals from Desk go to. */
export interface PipelinePick {
  ticked: string[];
  forNew: string | null;
}

/**
 * Ticks or unticks a pipeline [builder's call]: a pipeline ticked while none takes the new deals takes them; unticking
 * the one that takes them gives them to the first still ticked. Costs if wrong: the admin picks the pipeline for new
 * deals again.
 */
export function tickPipeline(pipelines: readonly CrmPipeline[], now: PipelinePick, id: string, on: boolean): PipelinePick {
  const ticked = pipelines.map((p) => p.id).filter((p) => (p === id ? on : now.ticked.includes(p)));
  const forNew = now.forNew !== null && ticked.includes(now.forNew) ? now.forNew : on && now.forNew === null ? id : ticked[0] ?? null;
  return { ticked, forNew };
}

/** Ready to save: a pipeline at least, and one of the ticked for new deals. */
export const pipelinesReady = (pick: PipelinePick): boolean => pick.forNew !== null && pick.ticked.includes(pick.forNew);

/** The ticked pipelines as the match takes them, with their labels as HubSpot has them now. */
export const pipelinesInput = (pipelines: readonly CrmPipeline[], pick: PipelinePick) =>
  pipelines.filter((p) => pick.ticked.includes(p.id)).map((p) => ({ crmId: p.id, crmName: p.label, forNew: p.id === pick.forNew }));

/** The pipeline a stage is in: as the CRM says, else by its value; none for Twenty's. */
const pipelineOfStage = (stage: CrmStage): string | null => stage.pipelineId ?? pipelineOf(stage.value);

/**
 * The stages to match, each group under its pipeline: Twenty's, all in one group with no pipeline (`pipelines` null);
 * HubSpot's, those of the ticked pipelines only, under each one's label.
 */
export function stageGroups(stages: readonly CrmStage[], pipelines: readonly CrmPipeline[] | null, ticked: readonly string[]): { pipeline: CrmPipeline | null; stages: CrmStage[] }[] {
  if (pipelines === null) return [{ pipeline: null, stages: [...stages] }];
  return pipelines.filter((p) => ticked.includes(p.id)).map((pipeline) => ({ pipeline, stages: stages.filter((s) => pipelineOfStage(s) === pipeline.id) }));
}

/** The pipelines, one row each: ticked when it holds partner deals, and "New deals go here" among the ticked ones. */
export function HubSpotPipelines({ pipelines, pick, error, onTick, onForNew }: {
  pipelines: readonly CrmPipeline[]; pick: PipelinePick; error?: string | null;
  onTick: (id: string, on: boolean) => void; onForNew: (id: string) => void;
}) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-2">
      <h3 id={`${id}-heading`} className="text-sm font-medium">{COPY.HUBSPOT_PIPELINES_TITLE}</h3>
      <p className="text-[13px] text-ink-3">{COPY.HUBSPOT_PIPELINES_INTRO}</p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {pipelines.map((pipeline, i) => {
          const on = pick.ticked.includes(pipeline.id);
          return (
            <li key={pipeline.id} className="flex min-h-11 items-center justify-between gap-3 px-3 py-1.5 text-sm">
              <label className="flex min-w-0 cursor-pointer items-center gap-2">
                <input type="checkbox" className="accent-brand" checked={on} onChange={(e) => onTick(pipeline.id, e.target.checked)} />
                <span id={`${id}-${i}`} className="min-w-0 truncate">{pipeline.label}</span>
              </label>
              {on && (
                <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[13px] text-ink-2">
                  <input type="radio" name={`${id}-for-new`} className="accent-brand" checked={pick.forNew === pipeline.id} aria-describedby={`${id}-${i}`}
                    onChange={() => onForNew(pipeline.id)} />
                  {COPY.HUBSPOT_PIPELINE_FOR_NEW}
                </label>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </section>
  );
}

/**
 * The partners as the match sends them for the account's own dropdown: each with the choice picked, or a new one (its
 * own account id as the value, which Desk adds as a choice).
 */
export function choicePartners(partners: readonly Partner[], choices: readonly CrmChoice[], picked: Readonly<Record<string, string>>) {
  return partners.map((p) => {
    const choice = choices.find((c) => c.value === (picked[p.accountId] ?? ''));
    return choice ? { crmCompanyId: choice.value, crmName: choice.label, accountId: p.accountId } : { crmCompanyId: p.accountId, crmName: '', accountId: p.accountId };
  });
}

/**
 * The partner step by the field: Desk's own keeps its choices itself (no list); the account's own dropdown, one select
 * per partner, New choice first, then the account's choices in their order ('' picks New choice).
 */
export function HubSpotPartners({ step, label, partners, choices, picked, error, onPick }: {
  step: 'none' | 'choices';
  /** The field's label in HubSpot. */
  label: string;
  partners: readonly Partner[]; choices: readonly CrmChoice[]; picked: Readonly<Record<string, string>>;
  /** The match's refusal at the partners (a choice HubSpot has by that name, a partner gone). */
  error?: string | null;
  onPick: (accountId: string, value: string) => void;
}) {
  if (step === 'none') return <p className="text-[13px] text-ink-3">{COPY.HUBSPOT_PARTNERS_OURS(label)}</p>;
  return (
    <>
      <p className="text-[13px] text-ink-3">{COPY.HUBSPOT_PARTNERS_INTRO}</p>
      <p className="text-[13px] text-ink-3">{COPY.HUBSPOT_PARTNERS_SHARED}</p>
      {partners.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {partners.map((p) => (
            <li key={p.accountId} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
              <span className="min-w-0 truncate">{p.company}</span>
              <select aria-label={p.company} className={`${fieldControl} h-8 max-w-64 py-0`} value={picked[p.accountId] ?? ''}
                onChange={(e) => onPick(p.accountId, e.target.value)}>
                <option value="">{COPY.HUBSPOT_NEW_CHOICE}</option>
                {choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
    </>
  );
}
