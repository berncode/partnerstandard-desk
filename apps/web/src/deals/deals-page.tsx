'use client';

// Every deal of every partner, one row each (the deals list's spec). The page only reads: a row links to its partner.
// The one exception is a deal whose partner type no longer exists (a removal that failed halfway can leave one behind,
// and no other screen reaches it): it says so, has no link, and offers Remove to a person who may remove deals, but
// only while the Partners file had no row it couldn't read: that row may be the deal's partner.
// Registrations of the people at the partners are not deals: the ones that wait sit on top with Accept and Decline, the
// declined ones are under the filter Declined, and `?registration={id}` opens the answer to one. They never join the rows.
// Next.js keeps a visited page alive (cache components): coming back by a link, the page is the one from before. So the
// open answer is the address's on every render, and the lists take the loader's new read (`readAt`) when it reads again.
import { dayLabel, sortDeals, stageChoiceOf, type Currency, type Deal, type DealBook, type DealFlow, type DealStatus, type IsoDate, type Registration, type RegistrationRules } from '@partner-desk/core';
import { COPY, DEAL_STAGE_LABELS, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS, type PartnerType } from '@partner-desk/method';
import type { RowIssue, Snapshot } from '@partner-desk/storage';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { CrmMark, dealValue, RegistrationLine } from '@/deals/deal-row';
import { CrmFreshness, type ReadCrm } from '@/deals/crm-freshness';
import type { DealsCrm } from '@/deals/crm-info';
import { CrmProblems, type PickType } from '@/deals/crm-problems';
import { DealsBoard } from '@/deals/deals-board';
import { DEALS_HEADING_ID } from '@/deals/deals-heading';
import { EarlierDeals, type CreateEarlier, type LinkEarlier, type LoadEarlier } from '@/deals/earlier-deals';
import { RegistrationAnswer, type AcceptRegistration, type DeclineRegistration, type LoadMatches } from '@/deals/registration-answer';
import { registrationOfRow } from '@/deals/registration-of-deal';
import { DeclinedRegistrations, WaitingRegistrations, type DealPerson } from '@/deals/registration-rows';
import { SheetIssues } from '@/deals/sheet-issues';
import type { RemoteOutcome } from '@/editor/remote';
import { partnerHref } from '@/partner/partner-model';
import { useViewer } from '@/storage-context';
import { LayoutSwitch, type Layout } from '@/ui/board';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { ConfirmDialog } from '@/ui/confirm-dialog';

/** One partner type of a company: what a deal row needs to name it and link to it. */
export interface DealPartner {
  id: string; accountId: string; company: string; partnerType: PartnerType;
  /** False once the partner type is at Exit or marked exited. Left out reads as active. */
  active?: boolean;
}
export type RemoveDeal = (input: { id: string }) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>>;
export type ExtendRegistration = (input: { id: string; expectedUpdatedAt: string | null }) => Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>>;
/** The page's read again, after an answer that came too late: the deals, the registrations and the agreements as they are now. */
export type ReadDeals = (input: { withRules: true; withCrm?: true }) => Promise<RemoteOutcome<{
  deals: Deal[]; registrations?: Registration[]; rules?: RegistrationRules; flows?: DealFlow[]; crm?: DealsCrm | null;
}>>;
/**
 * What the page calls for the connected CRM: read it now, pick a deal's partner type, look up what it has at a
 * registration's customer, and the earlier deals' lookups, links and creates.
 */
export interface CrmActions { read: ReadCrm; pick: PickType; matches: LoadMatches; earlier: LoadEarlier; link: LinkEarlier; create: CreateEarlier }
/** What the page calls to answer. `extend` is the deal row's (Extend once). */
export interface RegistrationAnswers { accept: AcceptRegistration; decline: DeclineRegistration; extend: ExtendRegistration; read: ReadDeals }

const FILTERS = ['all', 'open', 'won', 'lost', 'declined'] as const;
type Filter = (typeof FILTERS)[number];
const filterLabel = (f: Filter): string => (f === 'all' ? COPY.ALL : f === 'declined' ? COPY.DEALS_FILTER_DECLINED : DEAL_STATUS_LABELS[f]);

/** The filter named in the address (`?status=won`); anything else is All. */
const filterOf = (value: string | null): Filter => FILTERS.find((f) => f !== 'all' && f === value) ?? 'all';

/** The layout named in the address (`?layout=board`); anything else is the list. */
const layoutOf = (value: string | null): Layout => (value === 'board' ? 'board' : 'list');

/** The pill: an open deal's stage, else its status. The tone still goes by the status. */
const choiceLabel = (deal: Deal): string => {
  const choice = stageChoiceOf(deal);
  return choice === 'won' || choice === 'lost' ? DEAL_STATUS_LABELS[choice] : DEAL_STAGE_LABELS[choice];
};

const STATUS_TONE: Record<DealStatus, string> = {
  open: 'border-line bg-surface-2 text-ink-2',
  won: 'border-brand-border bg-brand-soft text-brand-strong',
  lost: 'border-line bg-surface-2 text-ink-3',
};

export function DealsPage({
  deals: initial, currency, partners, remove, dealIssues, partnerIssues, registrations: initialRegistrations, flows: initialFlows, rules: initialRules, people,
  answers, mail, today, readAt, crm: initialCrm = null, crmActions,
}: {
  deals: Deal[]; currency: Currency | null; partners: readonly DealPartner[]; remove: RemoveDeal;
  /** The partner types' deal-flow agreements: who leads each board card's stage. */
  flows: DealFlow[];
  /** Rows of the Deals file and of the Partners file the store couldn't read. */
  dealIssues: readonly RowIssue[]; partnerIssues: readonly RowIssue[];
  registrations: Registration[]; rules: RegistrationRules;
  /** The people of the partners' accounts (names only: who registered). */
  people: readonly DealPerson[];
  answers: RegistrationAnswers;
  /** Whether email is set up: without it a person sees an answer only on their page. */
  mail: boolean;
  /** The owner's today (Settings time zone): whether a protection has ended. */
  today: IsoDate;
  /** When the loader read the files: a new value is a new read, which the lists take over what the page changed. */
  readAt: string;
  /** The connected CRM, as read with the deals; null without one. */
  crm?: DealsCrm | null;
  /** Given with `crm`: Read now and the partner type pick. */
  crmActions?: CrmActions;
}) {
  const viewer = useViewer();
  const search = useSearchParams();
  const [deals, setDeals] = useState(initial);
  const [registrations, setRegistrations] = useState(initialRegistrations);
  const [flows, setFlows] = useState(initialFlows);
  const [rules, setRules] = useState(initialRules);
  const [crm, setCrm] = useState(initialCrm);
  // The filter lives in the address (as Partners' does) and works on the list already loaded.
  // [builder's call] It is local state, written to the address with replaceState, so Back doesn't step through filters.
  // Costs if wrong: Back leaves the page instead of the last filter.
  const given = search.get('status');
  const [filter, setFilter] = useState<Filter>(() => filterOf(given));
  // The layout is local state in the same way: read from the address on each new read, written with replaceState.
  const [layout, setLayout] = useState<Layout>(() => layoutOf(search.get('layout')));
  // The loader read again (a move back to this page kept alive, or a refresh): its lists, and the filter the address says.
  const [shownRead, setShownRead] = useState(readAt);
  if (shownRead !== readAt) {
    setShownRead(readAt);
    setDeals(initial);
    setRegistrations(initialRegistrations);
    setFlows(initialFlows);
    setRules(initialRules);
    setCrm(initialCrm);
    setFilter(filterOf(given));
    setLayout(layoutOf(search.get('layout')));
  }
  // The answer in view: the one the address names (`?registration=`), when this company has it; any other id shows nothing.
  const answering = search.get('registration');
  const [removing, setRemoving] = useState<Deal | null>(null);
  const [busy, setBusy] = useState(false);
  // Where focus goes once an answer took the dialog away: the row that opened it is gone (and from the address, there
  // was none). The waiting group's heading while one still waits, else the page's heading.
  const waitingHeading = useRef<HTMLHeadingElement>(null);
  const afterAnswer = useRef(false);
  const focusAfterAnswer = (event: Event) => {
    if (!afterAnswer.current) return;
    afterAnswer.current = false;
    const target = waitingHeading.current ?? document.getElementById(DEALS_HEADING_ID);
    if (!target) return;
    event.preventDefault();
    target.focus();
  };

  const choose = (next: Filter) => {
    setFilter(next);
    window.history.replaceState(null, '', next === 'all' ? window.location.pathname : `?status=${next}`);
  };
  // [builder's call] On the board the address holds `?layout=board` and no `?status=`: the board has no status filter, so
  // the filter stays in state, and List again writes it back. Costs if wrong: one parameter kept in the address.
  const chooseLayout = (next: Layout) => {
    setLayout(next);
    window.history.replaceState(null, '', next === 'board' ? '?layout=board' : filter === 'all' ? window.location.pathname : `?status=${filter}`);
  };
  // The answer opens and closes in the address. [builder's call] With replaceState, which Next.js follows in
  // useSearchParams (node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md), not
  // router.replace, which would read both files again for nothing. Closing drops `?registration=`, so a reload doesn't
  // open it again. Costs if wrong: two calls to swap for router.replace.
  const withRegistration = (id: string | null) => {
    const query = new URLSearchParams(window.location.search);
    if (id === null && !query.has('registration')) return;
    if (id === null) query.delete('registration');
    else query.set('registration', id);
    const rest = query.toString();
    window.history.replaceState(null, '', rest ? `?${rest}` : window.location.pathname);
  };
  const openAnswer = (id: string) => withRegistration(id);
  const closeAnswer = () => withRegistration(null);
  const answered = (snapshot: Snapshot<DealBook>) => {
    setDeals(snapshot.value.deals);
    setRegistrations(snapshot.value.registrations);
    setFlows(snapshot.value.dealFlows);
    afterAnswer.current = true;
    closeAnswer();
  };
  // A second answer, or one from an old screen: the file is read again and the page shows what it holds now.
  const readAgain = async () => {
    closeAnswer();
    const fresh = await answers.read({ withRules: true }).catch((): RemoteOutcome<never> => ({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED }));
    if (!fresh.ok) return toast.error(fresh.message);
    setDeals(fresh.deals);
    if (fresh.registrations) setRegistrations(fresh.registrations);
    if (fresh.flows) setFlows(fresh.flows);
    if (fresh.rules) setRules(fresh.rules);
  };
  // The CRM was read, or a partner type picked: the page takes what the files hold now, the CRM's line and problems too.
  const refreshCrm = async () => {
    const fresh = await answers.read({ withRules: true, withCrm: true }).catch((): RemoteOutcome<never> => ({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED }));
    if (!fresh.ok) {
      toast.error(fresh.message);
      return;
    }
    setDeals(fresh.deals);
    if (fresh.registrations) setRegistrations(fresh.registrations);
    if (fresh.flows) setFlows(fresh.flows);
    if (fresh.rules) setRules(fresh.rules);
    if (fresh.crm !== undefined) setCrm(fresh.crm);
  };
  // The registrations whose Extend is on its way: a second press waits for the first answer.
  const [extending, setExtending] = useState<ReadonlySet<string>>(new Set());
  const extend = async (row: Registration) => {
    if (extending.has(row.id)) return;
    setExtending((before) => new Set(before).add(row.id));
    const answer = await answers.extend({ id: row.id, expectedUpdatedAt: row.updatedAt })
      .catch((): RemoteOutcome<never> => ({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED }));
    setExtending((before) => new Set([...before].filter((id) => id !== row.id)));
    if (!answer.ok) {
      toast.error(answer.message);
      // A stale screen: read again, so the row shows what the file holds now.
      if (answer.error === 'conflict' || answer.error === 'not_found') void readAgain();
      return;
    }
    setRegistrations(answer.snapshot.value.registrations);
    const until = answer.snapshot.value.registrations.find((r) => r.id === row.id)?.protectedUntil;
    if (until) toast.success(COPY.REGISTRATION_EXTENDED(dayLabel(until)));
  };
  const confirmRemove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    const answer = await remove({ id: removing.id }).catch((): RemoteOutcome<never> => ({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED }));
    setBusy(false);
    const gone = removing;
    setRemoving(null);
    if (answer.ok) setDeals((before) => before.filter((d) => d.id !== gone.id));
    else toast.error(answer.message);
  };

  const partnerOf = (deal: Deal) => partners.find((p) => p.id === deal.partnerId);
  // A deal without a partner may belong to a Partners row that couldn't be read: then it is not offered for removal.
  const partnersComplete = partnerIssues.length === 0;
  // [builder's call] The Partners file's note shows only when a deal here has no partner it can name: only then does
  // that file's problem change what this page shows. Costs if wrong: one condition, to show it whenever it has issues.
  const partnersNote = !partnersComplete && deals.some((deal) => !partnerOf(deal));
  const notes = (
    <>
      <SheetIssues title={COPY.DEALS_SHEET_ISSUES} issues={dealIssues} />
      {partnersNote && <SheetIssues title={COPY.PARTNERS_SHEET_ISSUES} issues={partnerIssues} />}
    </>
  );

  // While a CRM is connected its line (and the deals it could not place) take the place of the note about keeping a CRM.
  // Keyed by the loader's read: a page kept alive and shown again asks again whether the last read is old.
  const crmBlock = crm && crmActions ? (
    <>
      <CrmFreshness key={shownRead} crm={crm} canRead={!viewer} read={crmActions.read} onRead={refreshCrm} />
      <CrmProblems crm={crm} deals={deals} partners={partners} registrations={registrations} today={today} canPick={!viewer} pick={crmActions.pick}
        onPicked={refreshCrm} />
    </>
  ) : <p className="text-xs text-ink-3">{COPY.DEALS_CRM_NOTE}</p>;
  // The CRM as Desk writes to it: connected and matched (as `crmWrites`). Then the answer shows what it has at the
  // customer, and the open deals from before it was connected wait to be linked or created there. A viewer asks it nothing.
  const writes = crm?.matched && crmActions ? { kind: crm.kind, name: crm.name, actions: crmActions } : null;
  // A link or a create: the page shows the file as it is now (the deal then shows its deal in the CRM).
  const tookEarlier = (snapshot: Snapshot<DealBook>) => {
    setDeals(snapshot.value.deals);
    setRegistrations(snapshot.value.registrations);
    setFlows(snapshot.value.dealFlows);
  };
  if (deals.length === 0 && registrations.length === 0) {
    // [builder's call] The empty state still shows the CRM note, and no filter. Costs if wrong: one line removed.
    return (
      <div className="grid gap-3">
        {notes}
        {crmBlock}
        <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-ink-2">{COPY.DEALS_EMPTY}</p>
      </div>
    );
  }
  const shown = filter === 'declined' ? [] : sortDeals(deals).filter((d) => filter === 'all' || d.status === filter);
  const board = layout === 'board';
  const waiting = registrations.filter((r) => r.state === 'waiting');
  const open = registrations.find((r) => r.id === answering) ?? null;
  return (
    <div className="grid gap-3">
      {notes}
      {crmBlock}
      {writes && !viewer && (
        <EarlierDeals crm={writes.name} deals={deals} currency={currency} partners={partners} load={writes.actions.earlier} link={writes.actions.link}
          create={writes.actions.create} onChanged={tookEarlier} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {!board && (
          <div role="radiogroup" aria-label={COPY.DEALS_FILTER} className="inline-flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-md border border-line bg-surface-2 p-0.5">
            {FILTERS.map((f) => (
              <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => choose(f)}
                className={cn(
                  'h-6 shrink-0 rounded-[4px] px-2.5 text-xs font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-brand',
                  filter === f ? 'bg-surface text-ink shadow-xs' : 'text-ink-3 hover:text-ink',
                )}>
                {filterLabel(f)}
              </button>
            ))}
          </div>
        )}
        <LayoutSwitch layout={layout} onChange={chooseLayout} />
      </div>
      {(board || filter !== 'declined') && (
        <WaitingRegistrations rows={waiting} partners={partners} people={people} currency={currency} canAnswer={!viewer} onAnswer={openAnswer} headingRef={waitingHeading} />
      )}
      {/* [builder's call] No open deal: the board says so with the Open filter's empty line, not four empty columns. Costs if wrong: one line of copy. */}
      {board ? (
        deals.some((d) => d.status === 'open')
          ? <DealsBoard deals={deals} partners={partners} currency={currency} today={today} flows={flows} />
          : <p className="text-xs text-ink-3">{COPY.DEALS_FILTER_EMPTY(DEAL_STATUS_LABELS.open)}</p>
      ) : filter === 'declined' ? (
        <DeclinedRegistrations rows={registrations.filter((r) => r.state === 'declined')} partners={partners} people={people} currency={currency} />
      ) : shown.length === 0 ? (
        <p className="text-xs text-ink-3">{filter === 'all' ? COPY.DEALS_EMPTY : COPY.DEALS_FILTER_EMPTY(filterLabel(filter))}</p>
      ) : (
        <ul aria-label={COPY.DEALS_LIST} className="-mx-4 divide-y divide-line border-y border-line bg-canvas sm:-mx-7 print:mx-0">
          {shown.map((deal) => {
            const partner = partnerOf(deal);
            const registration = registrationOfRow(deal, registrations, people, today, rules.extend, viewer ? undefined : (row) => void extend(row), extending);
            // [builder's call] The row is this page's own compact layout, not DealRow read-only (a tall multi-field card).
            // Costs if wrong: a row changes look, and the two layouts must be kept in step.
            return (
              <li key={deal.id} className="grid items-center gap-x-4 gap-y-1 px-4 py-2 text-[13px] transition-colors hover:bg-surface-2/70 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_auto_minmax(0,1.4fr)] sm:px-7 print:px-0">
                <div className="min-w-0">
                  {partner ? (
                    <Link href={partnerHref(partner.accountId, partner.partnerType, 'deals')} className="font-medium text-ink break-words hover:underline">{partner.company}</Link>
                  ) : (
                    <span className="font-medium text-ink-3">{COPY.DEALS_REMOVED_PARTNER}</span>
                  )}
                  {partner && <p className="text-[11.5px] text-ink-3">{PARTNER_TYPE_LABELS[partner.partnerType]}</p>}
                </div>
                <div className="min-w-0">
                  <div className="flex items-start gap-2">
                    <p className="min-w-0 break-words">{deal.customer}</p>
                    {crm && <CrmMark deal={deal} crm={{ name: crm.name, openUrl: crm.openUrl }} />}
                  </div>
                  {deal.name && <p className="text-[11.5px] text-ink-3 break-words">{deal.name}</p>}
                </div>
                <div className="flex items-center gap-2 sm:justify-end">
                  {deal.value !== null && <span className="tabular-nums text-ink">{dealValue(deal.value, currency)}</span>}
                  <span className={cn('rounded border px-1.5 py-0.5 text-[11.5px] leading-tight font-medium', STATUS_TONE[deal.status])}>{choiceLabel(deal)}</span>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <p className="min-w-0 flex-1 text-ink-2 break-words">{deal.nextStep}</p>
                  {!partner && partnersComplete && !viewer && (deal.crmId === null || !crm) && <Button variant="ghost" size="xs" className="text-ink-3" onClick={() => setRemoving(deal)}>{COPY.REMOVE}</Button>}
                </div>
                {registration && <div className="sm:col-span-full"><RegistrationLine registration={registration} /></div>}
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null); }} busy={busy}
        title={COPY.DEAL_REMOVE_TITLE} text={COPY.DEAL_REMOVE_TEXT} action={COPY.REMOVE} onConfirm={() => void confirmRemove()} />
      {open && (
        <RegistrationAnswer key={open.id} registration={open} deals={deals} registrations={registrations} partners={partners} people={people}
          rules={rules} currency={currency} mail={mail} canAnswer={!viewer && open.state === 'waiting'} answers={answers}
          onClose={closeAnswer} onAnswered={answered} onConflict={() => void readAgain()} onCloseAutoFocus={focusAfterAnswer}
          {...(writes ? { crm: { kind: writes.kind, name: writes.name, matches: writes.actions.matches } } : {})} />
      )}
    </div>
  );
}
