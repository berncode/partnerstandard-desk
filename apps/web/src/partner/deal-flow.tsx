'use client';

// The deal-flow agreement atop a partner's Deals section (operating models, point 12, answer D): who leads each of its
// deals' four stages, as one line with the labels beside the values. Edit opens the four choices in place; each pick saves
// all four at once, and the four wait for the answer. The section reads and saves it (DealsArea); this line only shows it.
import { DEAL_LEADS, DEAL_STAGES, leadsOf, type DealBook, type DealFlow, type DealFlowLeads, type DealLead, type DealStage } from '@partner-desk/core';
import { COPY, DEAL_LEAD_LABELS, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { useEffect, useId, useRef, useState } from 'react';
import { Pair } from '@/deals/deal-row';
import type { RemoteOutcome } from '@/editor/remote';
import { PillSelect } from '@/maps/pieces';
import { Button } from '@/ui/button';

/** A stage's four choices: not set, then the three leads. */
const CHOICES = [['', COPY.DEAL_FLOW_NOT_SET] as const, ...DEAL_LEADS.map((lead) => [lead, DEAL_LEAD_LABELS[lead]] as const)];

/** A stage's lead in words: "Partner leads", or "Not set". */
const leadWords = (lead: DealLead | null): string => (lead === null ? COPY.DEAL_FLOW_NOT_SET : DEAL_LEAD_LABELS[lead]);

/**
 * The four stages in columns by the line's own width, as a deal row's fields: one below 44rem, two from there, four from
 * 62rem (a label and "Partner leads" each).
 */
const STAGES = 'grid gap-x-4 gap-y-1 @min-[44rem]:grid-cols-2 @min-[62rem]:grid-cols-4';

/**
 * [builder's call] (operating models, decision 16) One line atop the section, the labels beside the values; Edit opens
 * the four selects in place, each pick saves at once and the four wait for its answer. Costs if wrong: four saves to set
 * four. Nothing agreed (no row, or all four cleared) is one line, "Nothing agreed yet.", with no help line. The selects
 * show the agreement as the section last read or saved it (`flow`), the pick only while it is on its way. A refusal for
 * a stage says why at that stage; any other the section says (a toast, and a stale one reads the list again). Done or
 * Escape closes the choices, the focus back on Edit; opening them puts it on the first [builder's call: costs if wrong,
 * a focus].
 */
export function DealFlowLine({ flow, partnerName, readOnly, onSave }: {
  flow: DealFlow | null;
  /** The partner's company, as the page names it. */
  partnerName: string;
  /** The line as text, no Edit: for a viewer and a page that needs a new sign-in. */
  readOnly: boolean;
  /**
   * Saves all four leads with `base`, the Updated of the agreement they were built from (null: none yet), so a set that
   * waits behind other saves is still checked against what the person saw.
   */
  onSave: (leads: DealFlowLeads, base: string | null) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>>;
}) {
  const titleId = useId();
  const [editing, setEditing] = useState(false);
  // The leads on their way, shown in place of the agreement until the answer.
  const [pending, setPending] = useState<DealFlowLeads | null>(null);
  const [errors, setErrors] = useState<Partial<Record<DealStage, string>>>({});
  const editRef = useRef<HTMLButtonElement>(null);
  const stagesRef = useRef<HTMLDListElement>(null);
  // The stage whose pick is on its way: its select is disabled meanwhile (so the focus drops), and takes the focus back once the answer is in.
  const refocus = useRef<DealStage | null>(null);
  const firstRef = useRef<HTMLDivElement>(null);
  // Where the focus goes once the choices open or close: set by the press, used once the line has drawn.
  const focusNext = useRef<'first' | 'edit' | null>(null);
  useEffect(() => {
    if (focusNext.current === 'first') firstRef.current?.querySelector('select')?.focus();
    if (focusNext.current === 'edit') editRef.current?.focus();
    focusNext.current = null;
  }, [editing]);

  useEffect(() => {
    if (pending !== null || refocus.current === null) return;
    const label = COPY.DEAL_FLOW_STAGE(DEAL_STAGE_LABELS[refocus.current]);
    refocus.current = null;
    [...(stagesRef.current?.querySelectorAll('select') ?? [])].find((el) => el.getAttribute('aria-label') === label)?.focus();
  }, [pending]);

  const agreed = leadsOf(flow);
  const shown = pending ?? agreed;
  const open = editing && !readOnly;
  const nothing = DEAL_STAGES.every((stage) => agreed[stage] === null);
  const title = COPY.DEAL_FLOW_TITLE(partnerName);

  const openChoices = () => {
    focusNext.current = 'first';
    setEditing(true);
    // A refusal that came after Done or Escape belongs to that edit, not this one (final review C7).
    setErrors({});
  };
  const close = () => {
    focusNext.current = 'edit';
    setEditing(false);
    setErrors({});
  };
  const pick = async (stage: DealStage, value: string) => {
    if (pending) return;
    const leads: DealFlowLeads = { ...agreed, [stage]: value === '' ? null : value as DealLead };
    refocus.current = stage;
    setPending(leads);
    setErrors({});
    const answer = await onSave(leads, flow?.updatedAt ?? null).catch(() => null);
    setPending(null);
    if (answer && !answer.ok && answer.fieldErrors) {
      setErrors(Object.fromEntries(DEAL_STAGES.flatMap((s) => (answer.fieldErrors?.[s] ? [[s, answer.fieldErrors[s]]] : []))));
    }
  };

  const edit = !readOnly && !open && (
    <Button ref={editRef} variant="ghost" size="sm" className="h-7 text-ink-3" aria-label={COPY.DEAL_FLOW_EDIT} onClick={openChoices}>{COPY.EDIT}</Button>
  );

  if (nothing && !open) {
    return (
      <div role="group" aria-labelledby={titleId} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line px-3 py-2">
        <h3 id={titleId} className="text-sm font-medium">{title}</h3>
        <p className="min-w-0 flex-1 text-sm text-ink-3">{COPY.DEAL_FLOW_NONE}</p>
        {edit}
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby={titleId} className="@container mb-3 grid gap-2 rounded-lg border border-line px-3 py-2"
      onKeyDown={(e) => { if (open && e.key === 'Escape') close(); }}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 id={titleId} className="text-sm font-medium">{title}</h3>
        {edit}
        {open && <Button size="sm" className="h-7" onClick={close}>{COPY.DONE}</Button>}
      </div>
      <dl ref={stagesRef} className={STAGES}>
        {DEAL_STAGES.map((stage, index) => (
          <Pair key={stage} label={DEAL_STAGE_LABELS[stage]} error={open ? errors[stage] : undefined}>
            {open ? (
              <div ref={index === 0 ? firstRef : undefined}>
                <PillSelect label={COPY.DEAL_FLOW_STAGE(DEAL_STAGE_LABELS[stage])} value={shown[stage] ?? ''} options={CHOICES} className="h-7"
                  disabled={pending !== null} onChange={(value) => void pick(stage, value)} />
              </div>
            ) : <span className="block pt-0.5">{leadWords(agreed[stage])}</span>}
          </Pair>
        ))}
      </dl>
      <p className="text-xs text-ink-3">{COPY.DEAL_FLOW_TEXT}</p>
    </div>
  );
}
