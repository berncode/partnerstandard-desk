'use client';

// The deals a partner type works on with us, on its page (the deals list's spec): Add deal, each deal changed in place
// and removed. Shown in full for a signed partner type, and for one not signed yet that already has a deal; one not signed
// with no deal says deals start at signing. Atop it the partner type's deal-flow agreement (operating models, point 12),
// and on each open deal who leads its stage. An agent's deals proposal waits here, where the paste is: Review the deals
// opens the paste's preview filled with them.
import {
  applyDealChange, DEFAULT_REGISTRATION_RULES, dayLabel, dealFlowOf, dealProposalTable, leadsOf, openStage, sharedDealsViewers, sortDeals,
  type Currency, type Deal, type DealBook, type DealFlow, type DealFlowLeads, type ParsedTable, type ProposalView, type Registration,
  type RegistrationRules,
} from '@partner-desk/core';
import { COPY, CRM_BIN_WORDS, SHEET_COPY } from '@partner-desk/copy';
import type { RowIssue, Snapshot } from '@partner-desk/storage';
import { ClipboardPaste, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { CrmFreshness, type ReadCrm } from '@/deals/crm-freshness';
import type { DealsCrm } from '@/deals/crm-info';
import { CrmProblems, problemsOfDeals } from '@/deals/crm-problems';
import { DealRow, type DealPatch } from '@/deals/deal-row';
import { DealsFileGone, type RecreateDeals } from '@/deals/deals-file-gone';
import type { ExtendRegistration } from '@/deals/deals-page';
import { DealsImportDialog, type ImportDeals } from '@/deals/deals-import-dialog';
import { registrationOfRow } from '@/deals/registration-of-deal';
import { RemoveCrmDeal, type InCrm } from '@/deals/remove-crm-deal';
import { SheetIssues } from '@/deals/sheet-issues';
import type { RemoteFailure, RemoteOutcome } from '@/editor/remote';
import { ownWords, ProposalCard } from '@/proposals/proposal-card';
import { cardsFor } from '@/proposals/proposal-model';
import { useViewer } from '@/storage-context';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { ConfirmDialog } from '@/ui/confirm-dialog';
import { controlClass } from '@/ui/control';
import type { CommitOutcome } from '@/ui/inline-text';
import { Section } from '@/ui/pieces';
import { usePreviewPathname } from '@/ui/preview';
import { useAccess } from './access-context';
import { DealFlowLine } from './deal-flow';
import { sayIfRefused, usePartner, type PartnerProposals } from './partner-context';

export type LoadDeals = (input: { partnerId: string; withCurrency: true; withRules: true; withCrm: true }) => Promise<RemoteOutcome<{
  deals: Deal[]; issues?: RowIssue[]; currency?: Currency | null; registrations?: Registration[]; rules?: RegistrationRules; flows?: DealFlow[];
  /** The connected CRM, none without one. */
  crm?: DealsCrm | null;
}>>;
export type AddDeal = (input: { values: Record<string, unknown> }) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook>; entityId: string }>>;
export type ChangeDeal = (input: { id: string; patch: DealPatch; expectedUpdatedAt?: string | null }) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>>;
export type { ExtendRegistration, ImportDeals, RecreateDeals };
/** `inCrm`: the answer to Remove's question, for a deal from the connected CRM only. */
export type RemoveDeal = (input: { id: string; inCrm?: InCrm }) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>>;
/** Sets a partner type's deal-flow agreement: all four stages, from a read at `expectedUpdatedAt` (null: none yet). */
export type SetDealFlow = (input: { partnerId: string; leads: DealFlowLeads; expectedUpdatedAt: string | null }) =>
  Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>>;

type List =
  | { status: 'failed'; error: string; message: string }
  | {
    status: 'ready'; deals: Deal[]; currency: Currency | null; hadDeals: boolean; issues: RowIssue[]; registrations: Registration[]; extendDays: number;
    /** This partner type's deal-flow agreement, as last read or answered. */
    flow: DealFlow | null;
    /** The connected CRM as last read: its line, and what a deal from it shows as text. */
    crm: DealsCrm | null;
  };

/**
 * The rows of the Deals and the Deal flow tabs the store couldn't read: one may be this partner's deal or agreement, so
 * the section says so, once, as for every unreadable cell (an issue names a tab and a row, never a deal). An unreadable
 * Who leads is held empty: the row reads "As agreed (…)", and its issue stays here after any save, since only picking a
 * lead writes over the cell. [builder's call] The Deal flow tab's too. Costs if wrong: the note names a Deal flow row of
 * another partner type, as it does a Deals row.
 */
const dealsTabIssues = (issues: readonly RowIssue[] = []) =>
  issues.filter((issue) => issue.tab === SHEET_COPY.TABS.deals || issue.tab === SHEET_COPY.TABS.dealFlow);

const FAILED: RemoteFailure = { ok: false, error: 'unavailable', message: COPY.ACTION_FAILED };
/** Stands in for the CRM read where the page gives none: never called, as nothing may read then. */
const NO_READ: ReadCrm = async () => FAILED;
/** The tab lists no partner type pick, so this is never called. */
const NO_PICK = async () => FAILED;
/** A refusal that means the list on screen is out of date: it is read again. */
const STALE = new Set(['conflict', 'not_found']);

/**
 * What a patch would make of `deal` by core's rules: a field that can't be saved says why before anything is sent, and
 * a patch that can is answered with the deal as core makes it (a stage move clears the deal's own lead, Won sets Closed
 * on), for the screen to show until the server answers (final review C5). [builder's call] That deal keeps its Updated
 * and Updated by: the check's stamp is no one's. Costs if wrong: "Last updated by" shows the person a moment later.
 */
export function checkDealPatch(
  deal: Deal, patch: DealPatch, crmOff = false, crmName?: string,
): { ok: true; deal: Deal } | Extract<CommitOutcome, { ok: false }> {
  // Connected, a refusal names the CRM, as the command's does (fix wave F7).
  const crm = crmOff ? { crmOff: true as const } : crmName === undefined ? {} : { crmName };
  const out = applyDealChange({ companyId: '', deals: [deal], registrations: [], dealFlows: [], crm: [] }, { kind: 'update', id: deal.id, patch, ...crm }, { now: new Date().toISOString(), actor: 'check' });
  if (!out.ok) return { ok: false, message: out.message, ...(out.fieldErrors ? { fieldErrors: out.fieldErrors } : {}) };
  return { ok: true, deal: { ...out.value.deals[0]!, updatedAt: deal.updatedAt, updatedBy: deal.updatedBy } };
}

/** The fields of `next` that differ from `deal`'s: what a change touched, the ones core changed with it included. */
const changedFields = (deal: Deal, next: Deal): Array<keyof Deal> =>
  (Object.keys(next) as Array<keyof Deal>).filter((field) => next[field] !== deal[field]);

/** Runs a write, answering a failure when the server can't be reached. */
const attempt = <V extends object>(write: () => Promise<RemoteOutcome<V>>): Promise<RemoteOutcome<V>> => write().catch(() => FAILED);

/**
 * The section. Its deals are read when the tab opens (with the Company facts currency their values are in), and again
 * after a conflict. Every field saves on its own, one save after the other, each sent with the deal's Updated as the
 * server last answered it; a refused save puts the field back and says why at it.
 */
export function DealsArea({ load, add, change, remove, importDeals, recreate, extend, setFlow, crmRead }: {
  load: LoadDeals; add: AddDeal; change: ChangeDeal; remove: RemoveDeal; importDeals: ImportDeals; recreate: RecreateDeals; extend: ExtendRegistration;
  setFlow: SetDealFlow;
  /** Reads the connected CRM once, now. Without it the line shows the last read and no Read now. */
  crmRead?: ReadCrm;
}) {
  const { account, partner, book, readOnly, today, proposals } = usePartner();
  const partnerId = partner.id;
  const { access } = useAccess();
  const viewer = useViewer();
  const locked = viewer || readOnly;
  // "Who can see it" (decision 15): the people whose link opens their page with See all shared deals ticked, from the
  // page's one access read, so a tick in People changes it at once. Nothing while that read loads or failed.
  const viewers = access.status === 'ready' ? sharedDealsViewers(book.people, account.id, Object.values(access.links)) : [];
  // [builder's call] Under the title as the Section's own description, the two sentences each in their own span. Costs if
  // wrong: a style. Where to change it only for someone who may: the Access panel's boxes are enabled by the same rule.
  const seenBy = viewers.length > 0
    ? <><span>{COPY.DEALS_SEEN_BY(viewers)}</span>{!locked && <> <span>{COPY.DEALS_SEEN_WHERE}</span></>}</>
    : undefined;
  // A preview is a picture of the page: it reads nothing and shows no section [builder's call].
  const preview = usePreviewPathname() !== null;
  // The list as last read, and for which partner type: another type's list counts as still loading.
  const [read, setRead] = useState<{ partnerId: string; list: List } | null>(null);
  const [reads, setReads] = useState(0);
  const [errors, setErrors] = useState<Record<string, Record<string, string>>>({});
  const [adding, setAdding] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [removing, setRemoving] = useState<Deal | null>(null);
  const [busy, setBusy] = useState(false);
  /** The deals proposal whose deals the paste's preview shows, as its table. */
  const [reviewing, setReviewing] = useState<{ view: ProposalView; table: ParsedTable } | null>(null);
  // Each deal's Updated as the server last answered it, by id (gone once removed), and the saves, one after the other.
  const confirmed = useRef(new Map<string, string | null>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  // The registrations whose Extend is on its way: a second press waits for the first answer.
  const [extending, setExtending] = useState<ReadonlySet<string>>(new Set());
  const list = read?.partnerId === partnerId ? read.list : null;

  useEffect(() => {
    if (preview) return;
    let live = true;
    // [builder's call] The list is sorted once, when read, and a new deal goes on top: rows don't jump while being
    // edited. Costs if wrong: sort on every render instead.
    load({ partnerId, withCurrency: true, withRules: true, withCrm: true })
      .then((answer): List => (answer.ok
        ? { status: 'ready', deals: sortDeals(answer.deals), currency: answer.currency ?? null, hadDeals: false, issues: dealsTabIssues(answer.issues),
          registrations: answer.registrations ?? [], extendDays: (answer.rules ?? DEFAULT_REGISTRATION_RULES).extend,
          flow: dealFlowOf({ dealFlows: answer.flows ?? [] }, partnerId), crm: answer.crm ?? null }
        : { status: 'failed', error: answer.error, message: answer.message }))
      .catch((): List => ({ status: 'failed', error: 'unavailable', message: COPY.ACTION_FAILED }))
      .then((next) => {
        if (!live) return;
        if (next.status === 'ready') confirmed.current = new Map(next.deals.map((d) => [d.id, d.updatedAt]));
        setRead((before) => {
          if (next.status !== 'ready') return { partnerId, list: next };
          // [builder's call] Once shown, the section stays while the page is open, even when its last deal is removed.
          const had = before?.partnerId === partnerId && before.list.status === 'ready' && before.list.hadDeals;
          return { partnerId, list: { ...next, hadDeals: had || next.deals.length > 0 } };
        });
      });
    return () => { live = false; };
  }, [load, partnerId, preview, reads]);

  const reload = () => setReads((n) => n + 1);
  /** Puts `deals` in place of the list's, keeping everything else. */
  const setDeals = (edit: (deals: Deal[]) => Deal[]) => setRead((before) => {
    if (!before || before.partnerId !== partnerId || before.list.status !== 'ready') return before;
    const deals = edit(before.list.deals);
    return { partnerId, list: { ...before.list, deals, hadDeals: before.list.hadDeals || deals.length > 0 } };
  });
  const replace = (id: string, next: (deal: Deal) => Deal) => setDeals((deals) => deals.map((d) => (d.id === id ? next(d) : d)));
  /**
   * A write's answer brings the agreement as the file holds it now (decision 16): a set's, and a deal change's after a set
   * made elsewhere. The rows follow, each showing its stage's lead from it.
   */
  const takeFlow = (snapshot: Snapshot<DealBook>) => {
    const flow = dealFlowOf(snapshot.value, partnerId);
    setRead((before) => (before && before.partnerId === partnerId && before.list.status === 'ready'
      ? { partnerId, list: { ...before.list, flow } }
      : before));
  };
  const setFieldErrors = (id: string, fields: Record<string, string> | null, clear: readonly string[] = []) => setErrors((before) => {
    const kept = Object.fromEntries(Object.entries(before[id] ?? {}).filter(([field]) => !clear.includes(field)));
    return { ...before, [id]: { ...kept, ...(fields ?? {}) } };
  });
  /** Says why a write was refused, where no field shows it; a stale list is read again. */
  const sayRefused = (failure: RemoteFailure) => {
    toast.error(failure.message);
    if (STALE.has(failure.error)) reload();
  };

  /** A field changed: on screen at once, then saved after the saves before it. */
  const update = (id: string, patch: DealPatch): CommitOutcome => {
    const ready = list?.status === 'ready' ? list : null;
    const before = ready?.deals.find((d) => d.id === id);
    if (!before) return { ok: false, message: COPY.GONE };
    // Without a connected CRM (none, disconnected, or not matched yet) a deal from it is changed as a Desk deal (as the
    // command does, `crmWrites`), so core's check says the same.
    const checked = checkDealPatch(before, patch, !ready?.crm?.matched, ready?.crm?.name);
    if (!checked.ok) return checked;
    const fields = Object.keys(patch);
    // On screen as core makes it, not the patch laid over the deal, so a stage move never shows the old lead as changed.
    const touched = [...new Set([...fields as Array<keyof Deal>, ...changedFields(before, checked.deal)])];
    replace(id, (d) => ({ ...d, ...Object.fromEntries(touched.map((field) => [field, checked.deal[field]])) }));
    setFieldErrors(id, null, fields);
    // A step that fails here never stops the saves after it: it says something went wrong, and the list is read again
    // so the screen shows what was saved [builder's call: costs if wrong, one read].
    queue.current = queue.current.then(async () => {
      // The deal's Updated as the server last answered it: the saves before this one have answered by now.
      if (!confirmed.current.has(id)) return;
      const answer = await attempt(() => change({ id, patch, expectedUpdatedAt: confirmed.current.get(id) ?? null }));
      if (answer.ok) {
        const saved = answer.snapshot.value.deals.find((d) => d.id === id);
        if (saved) {
          confirmed.current.set(id, saved.updatedAt);
          replace(id, () => saved);
        }
        takeFlow(answer.snapshot);
        return;
      }
      // Refused: the fields go back to what was saved, those core changed with them too, and the field says why (or a
      // toast, for no field of the row).
      replace(id, (d) => ({ ...d, ...Object.fromEntries(touched.map((field) => [field, before[field]])) }));
      const own = Object.fromEntries(Object.entries(answer.fieldErrors ?? {}).filter(([field]) => field in before));
      if (Object.keys(own).length > 0 && !STALE.has(answer.error)) setFieldErrors(id, own);
      else sayRefused(answer);
    }).catch(() => {
      toast.error(COPY.SOMETHING_WRONG);
      reload();
    });
    return { ok: true };
  };

  /**
   * Sets the agreement's four leads, after the saves before it, with `base`: the Updated of the agreement the line built
   * them from. Never a time a later answer brought (a deal change's after a set made elsewhere): leads from an older
   * agreement sent with a newer time would undo that set without a word (Task 8 review). So a stale pick is a conflict,
   * said and read again, as any other. The line waits for the answer. A refusal for a stage is the line's to say; any
   * other the section says, and a stale screen reads the list again.
   */
  const saveFlow = (leads: DealFlowLeads, base: string | null): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> => {
    const step = queue.current.then(async () => {
      const answer = await attempt(() => setFlow({ partnerId, leads, expectedUpdatedAt: base }));
      if (answer.ok) takeFlow(answer.snapshot);
      else if (!Object.keys(answer.fieldErrors ?? {}).some((field) => field in leads) || STALE.has(answer.error)) sayRefused(answer);
      return answer;
    });
    queue.current = step.then(() => undefined, () => {
      toast.error(COPY.SOMETHING_WRONG);
      reload();
    });
    return step.catch(() => FAILED);
  };

  /**
   * Extends one registration's protection once. Sent with the registration's Updated as read; a stale screen is told and
   * reads again, and the line shows the new date once it is saved.
   */
  const extendProtection = async (registration: Registration) => {
    if (extending.has(registration.id)) return;
    setExtending((before) => new Set(before).add(registration.id));
    const answer = await attempt(() => extend({ id: registration.id, expectedUpdatedAt: registration.updatedAt }));
    setExtending((before) => new Set([...before].filter((id) => id !== registration.id)));
    if (!answer.ok) return sayRefused(answer);
    const saved = answer.snapshot.value.registrations.find((r) => r.id === registration.id);
    setRead((before) => (before && before.partnerId === partnerId && before.list.status === 'ready'
      ? { partnerId, list: { ...before.list, registrations: answer.snapshot.value.registrations.filter((r) => r.partnerId === partnerId) } }
      : before));
    if (saved?.protectedUntil) toast.success(COPY.REGISTRATION_EXTENDED(dayLabel(saved.protectedUntil)));
  };

  /** Removes the deal asked about; `inCrm` is the answer to the question for a deal from the connected CRM. */
  const confirmRemove = async (inCrm?: InCrm) => {
    if (!removing || busy) return;
    setBusy(true);
    const answer = await attempt(() => remove({ id: removing.id, ...(inCrm ? { inCrm } : {}) }));
    setBusy(false);
    setRemoving(null);
    if (answer.ok) {
      confirmed.current.delete(removing.id);
      setDeals((deals) => deals.filter((d) => d.id !== removing.id));
    } else sayRefused(answer);
  };

  if (preview) return null;
  // While the list is read, the loading line, on any partner type.
  if (!list) {
    return (
      <Section title={COPY.DEALS_AREA_TITLE} description={seenBy}>
        <p aria-busy="true" className="text-sm text-ink-3">{COPY.DEALS_AREA_LOADING}</p>
      </Section>
    );
  }
  // The partner type's agreement, first in the section once the list is read (a viewer reads it as text).
  const flowLine = list.status === 'ready'
    ? <DealFlowLine flow={list.flow} partnerName={account.company} readOnly={locked} onSave={saveFlow} />
    : null;
  // An agent's deals proposals for this partner type, after the agreement. [builder's call] Shown once the list is read:
  // the preview checks the list. Costs if wrong: a list that can't be read hides them until it can.
  const proposalCards = list.status === 'ready' && proposals ? (
    <DealsProposals proposals={proposals} views={cardsFor(proposals.views, partnerId, 'deals')} readOnly={locked}
      crm={list.crm?.matched ? list.crm.name : null} reviewing={reviewing?.view.head.id ?? null}
      onReview={(view) => setReviewing({ view, table: dealProposalTable(book.proposalItems.filter((i) => i.proposalId === view.head.id)) })} />
  ) : null;
  // The paste's preview filled with a proposal's deals; mounted with it, so it starts on it.
  const reviewDialog = list.status === 'ready' && !locked && proposals && reviewing ? (
    <DealsImportDialog key={reviewing.view.head.id} open onOpenChange={(open) => { if (!open) setReviewing(null); }} partnerId={partnerId}
      deals={list.deals} importDeals={importDeals} initial={reviewing.table} proposal={{ proposalId: reviewing.view.head.id }}
      acceptProposal={({ ticked }) => proposals.acceptDeals(reviewing.view, ticked)}
      onRefused={reload} onImported={(added) => { toast(COPY.DEALS_IMPORTED(added)); reload(); }} />
  ) : null;
  // [builder's call] An unsigned partner type whose read finds no deal shows its section (it is a tab now) with the line
  // that deals start at signing. Costs if wrong: one line. A list that can't be read says why, also on an unsigned type
  // (final review: a failed read must not say deals start later). [builder's call] The agreement shows above that line:
  // it is agreed before the first deal arrives. Costs if wrong: one condition.
  if (list.status === 'ready' && partner.signedDate === null && !list.hadDeals) {
    return (
      <Section title={COPY.DEALS_AREA_TITLE} description={seenBy}>
        {flowLine}
        {proposalCards}
        <p className="text-sm text-ink-3">{COPY.DEALS_TAB_EMPTY}</p>
        {reviewDialog}
      </Section>
    );
  }

  const people = book.people.filter((p) => p.accountId === account.id);
  // The CRM as Desk writes to it: connected and matched (as `crmWrites`). Remove on a deal from it then asks what
  // happens there (`askedInCrm`: that deal's CRM id); otherwise Remove asks as it always did.
  const connected = list.status === 'ready' && list.crm?.matched ? list.crm : null;
  const askedInCrm = connected && removing ? removing.crmId : null;
  // [builder's call] A page that needs a new sign-in (`readOnly`) shows the rows as text with Add disabled, not
  // disabled controls. Costs if wrong: the rows render their controls disabled instead.
  return (
    <Section title={COPY.DEALS_AREA_TITLE} description={seenBy}
      actions={list.status === 'ready' && !viewer && !adding ? (list.crm?.matched ? (
        // Once a CRM is connected and matched a new deal starts there: no Add deal and no Paste a table. Before the match
        // the list works as without a CRM (final review, C2).
        <p className="text-xs text-ink-3">{COPY.CRM_ADD_THERE(list.crm.name)}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {/* [builder's call] Paste is the secondary button, with a clipboard icon, beside the primary Add deal. Costs if wrong: a style. */}
          {!readOnly && (
            <Button size="sm" onClick={() => setPasting(true)}>
              <ClipboardPaste className="h-4 w-4" aria-hidden />
              {COPY.DEALS_PASTE}
            </Button>
          )}
          <Button variant="primary" size="sm" disabled={readOnly} onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden />
            {COPY.ADD_DEAL}
          </Button>
        </div>
      )) : undefined}>
      {list.status === 'failed' && (list.error === 'file_not_found'
        // A gone file: a new list, read again once started. The button is for a person who may change, as Add deal is.
        ? <DealsFileGone recreate={recreate} onStarted={() => { setRead(null); reload(); }} canStart={!locked} />
        : <p role="alert" className="text-sm text-danger">{list.message}</p>)}
      {list.status === 'ready' && (
        <>
          {flowLine}
          {proposalCards}
          <SheetIssues title={COPY.DEALS_SHEET_ISSUES} issues={list.issues} />
          {list.crm && (
            <div className="mb-3">
              <CrmFreshness crm={list.crm} canRead={!locked && crmRead !== undefined} read={crmRead ?? NO_READ} onRead={reload} />
            </div>
          )}
          {/* The problems of this partner type's own deals; the ones that need a partner matched or picked are on the Deals page. */}
          {list.crm && (
            <div className="mb-3">
              <CrmProblems crm={{ ...list.crm, problems: problemsOfDeals(list.crm.problems, list.deals) }} deals={list.deals} partners={[]} canPick={false}
                pick={NO_PICK} onPicked={reload} registrations={list.registrations} today={today} />
            </div>
          )}
          {adding && !locked && (
            <AddDealForm partnerId={partnerId} add={add} onClose={() => setAdding(false)}
              onAdded={(deal) => { confirmed.current.set(deal.id, deal.updatedAt); setDeals((deals) => [deal, ...deals]); setAdding(false); }} />
          )}
          {list.deals.length === 0
            ? !adding && <p className="text-sm text-ink-3">{COPY.DEALS_AREA_EMPTY}</p>
            : (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {list.deals.map((deal) => (
                  <DealRow key={deal.id} deal={deal} currency={list.currency} people={people} readOnly={locked} errors={errors[deal.id]}
                    agreed={agreedFor(deal, list.flow)} crm={list.crm ? { name: list.crm.name, openUrl: list.crm.openUrl } : undefined}
                    onChange={(patch) => update(deal.id, patch)} onRemove={() => setRemoving(deal)}
                    registration={registrationOfRow(deal, list.registrations, book.people, today, list.extendDays, locked ? undefined : (row) => void extendProtection(row), extending)} />
                ))}
              </ul>
            )}
        </>
      )}
      {/* [builder's call] A refused or failed import reads the list again: one more read on a failure. */}
      {list.status === 'ready' && !locked && (
        <DealsImportDialog open={pasting} onOpenChange={setPasting} partnerId={partnerId} deals={list.deals} importDeals={importDeals}
          onRefused={reload} onImported={(added) => { toast(COPY.DEALS_IMPORTED(added)); reload(); }} />
      )}
      {reviewDialog}
      <ConfirmDialog open={removing !== null && askedInCrm === null} onOpenChange={(open) => { if (!open) setRemoving(null); }} busy={busy}
        title={COPY.DEAL_REMOVE_TITLE} text={COPY.DEAL_REMOVE_TEXT} action={COPY.REMOVE} onConfirm={() => void confirmRemove()} />
      {connected && (
        <RemoveCrmDeal deal={removing && askedInCrm !== null ? removing : null} crm={connected.name} bin={CRM_BIN_WORDS[connected.kind]}
          made={askedInCrm !== null && connected.made.includes(askedInCrm)}
          busy={busy} onAnswer={(inCrm) => void confirmRemove(inCrm)} onCancel={() => setRemoving(null)} />
      )}
    </Section>
  );
}

/**
 * An agent's deals proposals of the open partner type (design "What partnerships bring, from your CRM"), as the market
 * page shows new partners: "Desk Agent proposes 3 deals", the customers, the agent's reason, then Review the deals and
 * Reject. While a CRM is connected (`crm`, its name) the CRM fills the deals: the card says so and offers Reject only, as
 * the command refuses the accept.
 */
function DealsProposals({ proposals, views, readOnly, crm, reviewing, onReview }: {
  proposals: PartnerProposals; views: readonly ProposalView[]; readOnly: boolean; crm: string | null; reviewing: string | null;
  onReview: (view: ProposalView) => void;
}) {
  if (views.length === 0) return null;
  return (
    <div className="mb-3 grid gap-2">
      {views.map((view) => {
        const shown: ProposalView = crm !== null && view.state === 'waiting' ? { ...view, state: 'cannot', cannot: COPY.PROPOSAL_DEALS_IN_CRM(crm) } : view;
        return (
          <ProposalCard key={view.head.id} view={shown} {...ownWords(view)} timeZone={proposals.timeZone} now={proposals.now} readOnly={readOnly}
            acceptLabel={COPY.PROPOSAL_REVIEW_DEALS} asking={reviewing === view.head.id} onAccept={() => onReview(view)}
            onReject={(note) => sayIfRefused(proposals.reject(view, note))} />
        );
      })}
    </div>
  );
}

/** The agreement's lead for an open deal's stage; null once won or lost (the row keeps its Who leads place empty). */
function agreedFor(deal: Deal, flow: DealFlow | null) {
  const stage = openStage(deal);
  return stage === null ? null : leadsOf(flow)[stage];
}

/**
 * Add deal: the customer is all it needs [builder's call: the other fields are then filled in on the row]. Escape or
 * Cancel closes it; a refusal says why at the field.
 */
function AddDealForm({ partnerId, add, onAdded, onClose }: {
  partnerId: string; add: AddDeal; onAdded: (deal: Deal) => void; onClose: () => void;
}) {
  const [customer, setCustomer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const errorId = useId();

  const submit = async () => {
    if (pending) return;
    const values = { partnerId, customer: customer.trim() };
    const checked = applyDealChange({ companyId: '', deals: [], registrations: [], dealFlows: [], crm: [] }, { kind: 'add', values }, { now: new Date().toISOString(), actor: 'check' });
    if (!checked.ok) return setError(checked.fieldErrors?.customer ?? checked.message);
    setPending(true);
    const answer = await attempt(() => add({ values }));
    setPending(false);
    if (!answer.ok) return setError(answer.fieldErrors?.customer ?? answer.message);
    const deal = answer.snapshot.value.deals.find((d) => d.id === answer.entityId);
    if (deal) onAdded(deal);
    else onClose();
  };

  return (
    <form aria-label={COPY.ADD_DEAL} noValidate className="mb-3 flex flex-wrap items-start gap-2 rounded-xl bg-surface-2/60 p-3"
      onSubmit={(e) => { e.preventDefault(); void submit(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="grid min-w-0 flex-1 basis-64 gap-1">
        <label className="grid gap-1 text-xs font-medium text-ink-3">
          {COPY.DEAL_FIELD_CUSTOMER}
          <input autoFocus type="text" value={customer} className={cn(controlClass, 'disabled:opacity-70')} disabled={pending}
            aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
            onChange={(e) => { setCustomer(e.target.value); setError(null); }} />
        </label>
        {error && <p id={errorId} className="text-xs text-danger">{error}</p>}
      </div>
      <div className="flex gap-2 pt-5">
        <Button type="submit" variant="primary" size="sm" disabled={pending} aria-busy={pending || undefined}>{COPY.ADD}</Button>
        <Button variant="ghost" size="sm" onClick={onClose}>{COPY.CANCEL}</Button>
      </div>
    </form>
  );
}
