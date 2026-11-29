'use client';

// The company's answer to one registration: what was registered, every other deal and registration with the same
// customer (any partner, declined ones too), the company's own rule, and Accept or Decline with one of the three
// published reasons. The other claims are worked out here from the book the page holds (`registrationConflicts`), so an
// answer is judged on what the person sees. Accepting and declining are a person's: a viewer, or a row that was answered
// already, shows the facts and no way to answer.
// While a CRM is connected (part 2) the line that Desk can't see the pipeline gives way to what the CRM has at the
// customer's website, asked when the answer opens, and Accept says how the deal gets there: created there, or linked to
// one of its open deals that names no partner or this one (never another partner's). With a deal to link nothing is
// picked for the person (ruling P4); with none, Create is. Matches that can't be read leave Accept off; Decline works.
import type { CustomerMatches } from '@partner-desk/commands';
import {
  dayLabel, registrationConflicts, DECLINE_REASONS, REGISTRATION_NOTE_MAX,
  type CrmKind, type Currency, type Deal, type DealBook, type DeclineReason, type Registration, type RegistrationRules,
} from '@partner-desk/core';
import { COPY, DEAL_STATUS_LABELS, DECLINE_REASON_LABELS, REGISTRATION_STATE_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import type { Snapshot } from '@partner-desk/storage';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { crmUnreachable } from '@/deals/crm-info';
import { dealValue } from '@/deals/deal-row';
import type { DealPartner } from '@/deals/deals-page';
import { registeredBy, type DealPerson } from '@/deals/registration-rows';
import type { RemoteOutcome } from '@/editor/remote';
import { noteAnswered } from '@/proposals/waiting-store';
import { Button } from '@/ui/button';
import { controlClass } from '@/ui/control';
import { Dialog, DialogContent } from '@/ui/dialog';

type Answered = Snapshot<DealBook>;
/** How an accept gets to the connected CRM: a new deal there, or a link to one there (`acceptRegistration`'s `crm`). */
export type CrmAcceptChoice = { mode: 'create' } | { mode: 'link'; crmDealId: string };
/** `crm` while a CRM is connected (then it is needed), never without one. */
export type AcceptRegistration = (input: { id: string; expectedUpdatedAt: string | null; crm?: CrmAcceptChoice }) =>
  Promise<RemoteOutcome<{ snapshot: Answered; dealId: string }>>;
export type DeclineRegistration = (input: { id: string; expectedUpdatedAt: string | null; reason: string; note?: string }) => Promise<RemoteOutcome<{ snapshot: Answered }>>;
/** What the connected CRM has at a customer's website, for a partner type (`crmCustomerMatches`). */
export type LoadMatches = (input: { website: string; partnerId: string }) => Promise<RemoteOutcome<CustomerMatches>>;

type CrmMatch = CustomerMatches['deals'][number];
/** A CRM deal a registration can be linked to: one that names no partner, or this one (on the list already too). */
const linkable = (deal: CrmMatch): boolean => deal.partner.kind !== 'other';

/** A CRM deal's partner, as its line says it. */
function crmPartnerLine(partner: CrmMatch['partner']): string {
  if (partner.kind === 'other') return COPY.REGISTRATION_CRM_OTHER(partner.name);
  if (partner.kind === 'none') return COPY.REGISTRATION_CRM_NO_PARTNER;
  return partner.dealId === null ? COPY.REGISTRATION_CRM_THIS : COPY.REGISTRATION_CRM_ON_LIST;
}

/**
 * One open CRM deal in a row: its name, its partner, then its stage and owner there. `action`: a button at its end (the
 * earlier deals' Link).
 */
export function CrmMatchLine({ deal, action }: { deal: CrmMatch; action?: ReactNode }) {
  const facts = [deal.stageLabel, deal.ownerName].filter((part) => part !== '').join(' · ');
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-1.5">
      <span className="min-w-0 font-medium break-words">{deal.name}</span>
      <span className="min-w-0 text-ink-2 break-words">{crmPartnerLine(deal.partner)}</span>
      <span className="ml-auto text-xs text-ink-3">{facts}</span>
      {action}
    </li>
  );
}

/**
 * What the CRM has at a registration's customer: nothing looked up (no website, or a free mail one), no company, a
 * company with no open deal, or its open deals, one line each. [builder's call] Companies with no open deal get a line
 * each (a CRM may hold two with one website). Costs if wrong: a line more for a duplicate company.
 */
function CrmMatches({ crm, matches }: { crm: string; matches: CustomerMatches }) {
  if (!matches.lookedUp) return <p className="text-ink-3">{COPY.REGISTRATION_CRM_NO_WEBSITE(crm)}</p>;
  if (matches.companies.length === 0) return <p className="text-ink-3">{COPY.REGISTRATION_CRM_NONE(crm)}</p>;
  if (matches.deals.length === 0) {
    return <>{matches.companies.map((company) => <p key={company.id} className="text-ink-3 break-words">{COPY.REGISTRATION_CRM_NO_DEALS(crm, company.name)}</p>)}</>;
  }
  return (
    <ul aria-label={COPY.REGISTRATION_CRM_TITLE(crm)} className="divide-y divide-line rounded-lg border border-line">
      {matches.deals.map((deal) => <CrmMatchLine key={deal.id} deal={deal} />)}
    </ul>
  );
}

type Found = { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; matches: CustomerMatches };

function Claim({ partner, customer, kind, state }: { partner: DealPartner | undefined; customer: string; kind: string; state: string }) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-1.5">
      <span className="min-w-0 font-medium break-words">
        {partner ? partner.company : COPY.DEALS_REMOVED_PARTNER}
        {partner && <span className="ml-1.5 text-xs font-normal text-ink-3">{PARTNER_TYPE_LABELS[partner.partnerType]}</span>}
      </span>
      <span className="min-w-0 text-ink-2 break-words">{customer}</span>
      <span className="ml-auto text-xs text-ink-3">{kind} · {state}</span>
    </li>
  );
}

export function RegistrationAnswer({
  registration, deals, registrations, partners, people, rules, currency, mail, canAnswer, answers, onClose, onAnswered, onConflict, onCloseAutoFocus, crm,
}: {
  registration: Registration;
  /** The book as the page holds it: the conflicts are worked out from it. */
  deals: readonly Deal[]; registrations: readonly Registration[];
  partners: readonly DealPartner[]; people: readonly DealPerson[];
  rules: RegistrationRules; currency: Currency | null;
  /** Whether email is set up: without it the person sees the answer only on their page. */
  mail: boolean;
  /** False for a viewer and for a registration that was answered already. */
  canAnswer: boolean;
  answers: { accept: AcceptRegistration; decline: DeclineRegistration };
  onClose: () => void;
  /** The file as the answer left it. */
  onAnswered: (snapshot: Answered) => void;
  /** A second answer, an answer from an old screen, or a registration that is gone: the page reads again. */
  onConflict: () => void;
  /** Where focus goes once the dialog is gone (the dialog's own `onCloseAutoFocus`): `preventDefault` to place it. */
  onCloseAutoFocus?: (event: Event) => void;
  /** Given while a CRM is connected (and matched): which CRM, its name, and the lookup of what it has at the customer. */
  crm?: { kind: CrmKind; name: string; matches: LoadMatches };
}) {
  const [reason, setReason] = useState<DeclineReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  // What the CRM has at the customer, and how the person wants the deal to get there (null: not picked yet).
  const [found, setFound] = useState<Found>({ status: 'loading' });
  const [pick, setPick] = useState<CrmAcceptChoice | null>(null);
  // A second press must not send a second answer: state alone changes only after the render.
  const sending = useRef(false);
  const groupId = useId();
  const howId = useId();
  const hintId = useId();

  // Asked once the answer opens, by a person who may answer: a viewer's page asks the CRM nothing.
  const lookup = crm && canAnswer ? crm.matches : null;
  // The CRM couldn't be reached, in its own words: Twenty at its address, HubSpot by name (no address is typed for it).
  const unreachable = crm ? crmUnreachable(crm.kind) : '';
  const { customerWebsite: website, partnerId } = registration;
  useEffect(() => {
    if (!lookup) return;
    let live = true;
    // [builder's call] A refusal says why in the command's words (a refused key, a CRM too slow); a call that throws says
    // the CRM couldn't be reached. Costs if wrong: one line where the brief names CRM_UNREACHABLE for every failure.
    lookup({ website, partnerId })
      .catch((): RemoteOutcome<never> => ({ ok: false, error: 'unavailable', message: unreachable }))
      .then((out) => {
        if (!live) return;
        if (!out.ok) return setFound({ status: 'failed', message: out.message });
        const matches: CustomerMatches = { lookedUp: out.lookedUp, companies: out.companies, deals: out.deals };
        setFound({ status: 'ready', matches });
        // Nothing to link: Create is the one way, picked. With a deal to link, the person picks (ruling P4).
        if (!matches.deals.some(linkable)) setPick({ mode: 'create' });
      });
    return () => { live = false; };
  }, [lookup, website, partnerId, unreachable]);
  // While connected, Accept waits for the matches and the person's pick.
  const acceptOff = crm !== undefined && (found.status !== 'ready' || pick === null);

  const person = people.find((p) => p.id === registration.registeredById);
  const conflicts = registrationConflicts({ companyId: '', deals: [...deals], registrations: [...registrations], dealFlows: [], crm: [] }, registration.id) ?? { deals: [], registrations: [] };
  const partnerOf = (id: string) => partners.find((p) => p.id === id);
  const claims = conflicts.deals.length + conflicts.registrations.length;

  const send = async (work: () => Promise<RemoteOutcome<{ snapshot: Answered }>>, success: (snapshot: Answered) => string) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    const out = await work().catch((): RemoteOutcome<never> => ({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED }));
    if (!out.ok) {
      sending.current = false;
      setBusy(false);
      toast.error(out.message);
      // A stale screen: answered meanwhile, or gone (as Extend treats both).
      if (out.error === 'conflict' || out.error === 'not_found') onConflict();
      return;
    }
    // Answered: this view closes, and it may not send a second answer while it does (the flag stays set, the buttons stay off).
    noteAnswered(registration.id);
    toast.success(success(out.snapshot));
    onAnswered(out.snapshot);
  };
  const accept = () => {
    if (acceptOff) return;
    // While connected, the way picked goes with it; without a CRM, nothing about one.
    const way = crm && pick ? { crm: pick } : {};
    return send(
      () => answers.accept({ id: registration.id, expectedUpdatedAt: registration.updatedAt, ...way }),
      (snapshot) => {
        const until = snapshot.value.registrations.find((r) => r.id === registration.id)?.protectedUntil;
        return until ? COPY.REGISTRATION_ACCEPTED(registration.customer, dayLabel(until)) : COPY.REGISTRATION_ACCEPTED_PLAIN;
      },
    );
  };
  const decline = () => {
    if (reason === null) return;
    const line = note.trim();
    return send(
      () => answers.decline({ id: registration.id, expectedUpdatedAt: registration.updatedAt, reason, ...(line ? { note: line } : {}) }),
      () => (person ? COPY.REGISTRATION_DECLINED(person.name) : COPY.REGISTRATION_DECLINED_GONE),
    );
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent title={COPY.REGISTRATION_ANSWER_TITLE(registration.customer)} description={registeredBy(registration, people)} className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onCloseAutoFocus={onCloseAutoFocus}>
        <div className="mt-3 grid gap-3 text-sm">
          <div>
            {registration.name && <p className="break-words">{registration.name}</p>}
            {registration.value !== null && <p className="tabular-nums text-ink-2">{dealValue(registration.value, currency)}</p>}
            <p className="text-xs text-ink-3 break-words">{registration.customerWebsite}</p>
            <p className="mt-1 text-ink-2 break-words">{COPY.REGISTRATION_WORK(registration.workDone)}</p>
          </div>
          <div className="grid gap-1">
            <h3 className="text-xs font-semibold text-ink-2">{COPY.REGISTRATION_SAME_CUSTOMER}</h3>
            {claims === 0 ? (
              <p className="text-ink-3">{COPY.REGISTRATION_NO_SAME_CUSTOMER}</p>
            ) : (
              <ul aria-label={COPY.REGISTRATION_SAME_CUSTOMER} className="divide-y divide-line rounded-lg border border-line">
                {conflicts.deals.map((deal) => (
                  <Claim key={deal.id} partner={partnerOf(deal.partnerId)} customer={deal.customer} kind={COPY.REGISTRATION_KIND_DEAL} state={DEAL_STATUS_LABELS[deal.status]} />
                ))}
                {conflicts.registrations.map((row) => (
                  <Claim key={row.id} partner={partnerOf(row.partnerId)} customer={row.customer} kind={COPY.REGISTRATION_KIND_REGISTRATION} state={REGISTRATION_STATE_LABELS[row.state]} />
                ))}
              </ul>
            )}
          </div>
          <p className="text-ink-2">{COPY.REGISTRATION_RULE(rules.conflict === 'first' ? COPY.FACTS_CONFLICT_FIRST : COPY.FACTS_CONFLICT_CASE)}</p>
          {canAnswer && (
            <>
              {crm ? (
                <>
                  <div className="grid gap-1">
                    <h3 className="text-xs font-semibold text-ink-2">{COPY.REGISTRATION_CRM_TITLE(crm.name)}</h3>
                    {found.status === 'loading' && <p aria-busy="true" className="text-ink-3">{COPY.CRM_LOADING(crm.name)}</p>}
                    {found.status === 'failed' && <p role="alert" className="text-danger">{found.message}</p>}
                    {found.status === 'ready' && <CrmMatches crm={crm.name} matches={found.matches} />}
                  </div>
                  {found.status === 'ready' && (
                    <fieldset className="grid gap-1" aria-describedby={howId}>
                      <legend id={howId} className="mb-1 text-xs font-semibold text-ink-2">{COPY.REGISTRATION_ACCEPT_HOW}</legend>
                      <div>
                        <label className="flex items-start gap-2">
                          <input type="radio" name={`crm-${registration.id}`} className="mt-1 accent-brand" checked={pick?.mode === 'create'} disabled={busy}
                            aria-describedby={hintId} onChange={() => setPick({ mode: 'create' })} />
                          <span>{COPY.REGISTRATION_CRM_CREATE(crm.name)}</span>
                        </label>
                        <p id={hintId} className="pl-6 text-xs text-ink-3">{COPY.REGISTRATION_CRM_CREATE_HINT(crm.name)}</p>
                      </div>
                      {found.matches.deals.filter(linkable).map((deal) => (
                        <label key={deal.id} className="flex items-start gap-2">
                          <input type="radio" name={`crm-${registration.id}`} className="mt-1 accent-brand" disabled={busy}
                            checked={pick?.mode === 'link' && pick.crmDealId === deal.id} onChange={() => setPick({ mode: 'link', crmDealId: deal.id })} />
                          <span className="min-w-0 break-words">{COPY.REGISTRATION_CRM_LINK(crm.name, deal.name)}</span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                </>
              ) : (
                <p className="text-xs text-ink-3">{COPY.REGISTRATION_PIPELINE}</p>
              )}
              <fieldset className="grid gap-1" aria-describedby={groupId}>
                <legend id={groupId} className="mb-1 text-xs font-semibold text-ink-2">{COPY.REGISTRATION_REASON_LABEL}</legend>
                {DECLINE_REASONS.map((code) => (
                  <label key={code} className="flex items-start gap-2">
                    <input type="radio" name={`reason-${registration.id}`} className="mt-1 accent-brand" checked={reason === code} disabled={busy} onChange={() => setReason(code)} />
                    <span>{DECLINE_REASON_LABELS[code]}</span>
                  </label>
                ))}
              </fieldset>
              <label className="grid gap-1">
                <span className="text-xs font-semibold text-ink-2">{COPY.REGISTRATION_NOTE_LABEL}</span>
                <input type="text" className={controlClass} value={note} maxLength={REGISTRATION_NOTE_MAX} disabled={busy} onChange={(event) => setNote(event.target.value)} />
              </label>
              {!mail && person && <p className="text-xs text-ink-3">{COPY.REGISTRATION_NO_MAIL(person.name)}</p>}
              <div className="flex justify-end gap-2">
                <Button disabled={busy || reason === null} onClick={() => void decline()}>{COPY.REGISTRATION_DECLINE}</Button>
                <Button variant="primary" disabled={busy || acceptOff} aria-busy={busy} onClick={() => void accept()}>{COPY.REGISTRATION_ACCEPT}</Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
