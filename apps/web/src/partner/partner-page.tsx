'use client';

// One company, with a tab for each partner type. The company line and the People line sit above the tabs. The open type
// shows its header (the stepper, the end of the partnership, Remove) and its review to date, then its work in six tabs:
// Recruitment (the desk check, calls, the partner hypothesis, qualification, markets and where it came from), Mutual Action
// Plan, Business cases, Program, Deals and Business reviews.
import {
  applyPartnerChanges, deleteSectionChanges, proposalViews, sectionsOf,
  type PartnerBook, type PartnerChange, type ProposalHead, type ProposalView,
} from '@partner-desk/core';
import { PARTNER_TYPE_LABELS, type PartnerType } from '@partner-desk/method';
import { COPY } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { caseCreate, caseList, caseRows } from '@/app/(signed-in)/actions/cases';
import { crmReadNow, dealAdd, dealChange, dealFlowSet, dealRemove, dealsImport, dealsRead, dealsRecreate } from '@/app/(signed-in)/actions/deals';
import { registrationExtend } from '@/app/(signed-in)/actions/registrations';
import { mapArea, mapDelete, mapList, mapStart } from '@/app/(signed-in)/actions/maps';
import { reviewArea } from '@/app/(signed-in)/actions/reviews';
import { marketRead } from '@/app/(signed-in)/actions/markets';
import { programLevelsRead } from '@/app/(signed-in)/actions/programs';
import { CasesChoice, type CasesFate } from '@/cases/cases-choice';
import { partnersAdapter } from '@/editor/adapters';
import { ReconnectBanner } from '@/editor/reconnect-banner';
import type { RemoteFailure } from '@/editor/remote';
import { marketRemote, partnersRemote, type PartnerBatch } from '@/editor/remotes';
import { useEditor, type BatchSaveOutcome } from '@/editor/use-editor';
import type { MarketOption } from '@/partners/partners-model';
import type { ProgramLevels } from '@/programs/links';
import type { ProgramOption } from '@/programs/title';
import { GoneProposals } from '@/proposals/gone-proposals';
import { acceptChanges, acceptInput, cardsFor, cardsWithoutTab, dealsAnswers, rejectChanges, type ProposalPick } from '@/proposals/proposal-model';
import { noteAnswered } from '@/proposals/waiting-store';
import { Button, buttonVariants } from '@/ui/button';
import { cn } from '@/ui/cn';
import { ConfirmDialog } from '@/ui/confirm-dialog';
import { Dialog, DialogContent } from '@/ui/dialog';
import { PageHeader } from '@/ui/page-header';
import { AccountHeader } from './account-header';
import { AddTypeDialog } from './add-type-dialog';
import { Calls } from './calls';
import { CaseArea, type LoadCaseRows } from './case-area';
import {
  DealsArea, type AddDeal, type ChangeDeal, type ExtendRegistration, type ImportDeals, type LoadDeals, type RecreateDeals, type RemoveDeal, type SetDealFlow,
} from './deals-area';
import { DeskCheck } from './desk-check';
import { CompanyLine, SectionFacts } from './details';
import { Header } from './header';
import { MapArea, MapAreaProvider, type LoadMapArea, type SignMovingDates, type StartMap } from './map-area';
import type { DeleteMapAction } from '@/maps/delete-map';
import { MarketLinks } from './market-links';
import { AccessProvider } from './access-context';
import { PartnerContext, sayIfRefused, type LocalAnswer, type PartnerContextValue, type PartnerProposals } from './partner-context';
import { ReviewArea, ReviewAreaProvider, ReviewToDate, type LoadReviewArea } from './review-area';
import { PartnerHypothesis } from './partner-hypothesis';
import { firstTab, PARTNER_TABS, partnerHref, sectionForType, tabOf, tabsFor, type MarketState, type PartnerTab } from './partner-model';
import { PeopleLine } from './people';
import { ProgramCard } from './program-card';
import { Qualification } from './qualification';
import { TypeTabs } from './type-tabs';
import { WorkTabs } from './work-tabs';
import { useLinkedMarkets, type MarketAccess } from './use-linked-markets';
import { useProgramLevels } from './use-program-levels';
import { DEFAULT_TIME_ZONE } from '@/ui/dates';
import type { StorageKind } from '@/storage-kind';
import { useCopy } from '@/storage-context';

const MARKETS: MarketAccess = { read: (marketId) => marketRead(marketId), remoteFor: marketRemote };
const LOAD_CASE_ROWS: LoadCaseRows = (input) => caseRows(input);
const LOAD_MAP_AREA: LoadMapArea = (input) => mapArea(input);
const LOAD_REVIEW_AREA: LoadReviewArea = (input) => reviewArea(input);
const LOAD_DEALS: LoadDeals = (input) => dealsRead(input);
const ADD_DEAL: AddDeal = (input) => dealAdd(input);
const CHANGE_DEAL: ChangeDeal = (input) => dealChange(input);
const REMOVE_DEAL: RemoveDeal = (input) => dealRemove(input);
const IMPORT_DEALS: ImportDeals = (input) => dealsImport(input);
const RECREATE_DEALS: RecreateDeals = () => dealsRecreate();
const EXTEND_REGISTRATION: ExtendRegistration = (input) => registrationExtend(input);
const SET_DEAL_FLOW: SetDealFlow = (input) => dealFlowSet(input);
const START_MAP: StartMap = (input) => mapStart(input);
const DELETE_MAP: DeleteMapAction = (input) => mapDelete(input);
const NO_PROPOSALS: ProposalHead[] = [];

/** How many business cases, MAPs and deals a partner type has, or why that can't be said now. */
async function countItems(partnerId: string): Promise<{ ok: true; cases: number; maps: number; deals: number } | { ok: false; message: string }> {
  try {
    const [cases, maps, deals] = await Promise.all([caseList({ partnerId }), mapList({ partnerId }), dealsRead({ partnerId })]);
    if (!cases.ok) return { ok: false, message: cases.message };
    if (!maps.ok) return { ok: false, message: maps.message };
    // A Deals file that is gone has no deals to take along: the removal goes ahead, as the command lets it.
    if (!deals.ok && deals.error !== 'file_not_found') return { ok: false, message: deals.message };
    return { ok: true, cases: cases.cases.length, maps: maps.maps.length, deals: deals.ok ? deals.deals.length : 0 };
  } catch {
    return { ok: false, message: COPY.ACTION_FAILED };
  }
}

/** Reads the level names of programs picked on the page; a failed answer reads as failed for each. */
async function readLevels(programIds: string[]): Promise<Record<string, ProgramLevels>> {
  const answer = await programLevelsRead({ programIds });
  if (answer.ok) return answer.levels;
  return Object.fromEntries(programIds.map((id) => [id, { status: 'failed', message: answer.message }]));
}

/** The recruitment work for the open partner type. */
function RecruitmentTab() {
  return (
    <div className="grid gap-4">
      <DeskCheck />
      <Calls />
      <PartnerHypothesis />
      <Qualification />
      <div id="market-links"><MarketLinks /></div>
      <SectionFacts />
    </div>
  );
}

function BackToPartners() {
  return (
    <PageHeader
      title={(
        <Link href="/partners" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-ml-2 text-ink-2')}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {COPY.BACK_TO_PARTNERS}
        </Link>
      )}
    />
  );
}

/**
 * One company. The address is the company's id; `?type=` opens one partner type (with none, the first type opens) and
 * `?tab=` one of its tabs (with none, or one the type doesn't have, the tab its stage is at: `firstTab`). A click on a type
 * or a tab puts it into the address with pushState, so Back and Forward go through them.
 * `proposals`: the person's agents' proposals for this company, from our index (ids, codes and times); their content
 * is the Partner book's Proposals tab, so the cards follow the book on screen.
 */
export function PartnerPage({
  initial, accountId, markets, linkedMarkets, programs, programsListed = true, levels, actor, today, storage,
  proposals = NO_PROPOSALS, timeZone = DEFAULT_TIME_ZONE, now: readAt,
}: {
  initial: Snapshot<PartnerBook>;
  accountId: string;
  markets: MarketOption[];
  linkedMarkets: Record<string, MarketState>;
  /** The company's programs, as the directory lists them. */
  programs: ProgramOption[];
  /** False when that list couldn't be read: a partner's program is then unknown, not deleted. */
  programsListed?: boolean;
  /** The level names of the programs this company's partner types are in, as read with the page. */
  levels: Record<string, ProgramLevels>;
  actor: string;
  /** The owner's today, in their Settings time zone: the date the page's dialogs start on. */
  today: string;
  storage: StorageKind;
  proposals?: ProposalHead[];
  /** The owner's timezone (Settings): the dates on a proposal's card. */
  timeZone?: string;
  /** The server's time when the page was read: what a proposal's age and expiry count from. */
  now?: string;
}) {
  // The read-only line in the words of where the work lives (plan 14).
  const words = useCopy();
  const editor = useEditor<PartnerBook, PartnerChange, PartnerBatch>(initial, { adapter: partnersAdapter, remote: partnersRemote, actor });
  const book = editor.value;
  const router = useRouter();
  const [now] = useState(() => readAt ?? new Date().toISOString());
  const views = useMemo(() => proposalViews(proposals, { book, markets: {} }, readAt ?? now), [proposals, book, readAt, now]);
  const account = book.accounts.find((item) => item.id === accountId);
  const sections = account ? sectionsOf(book, account.id) : [];
  // Proposals for a partner type removed since: no tab to sit in.
  const withoutTab = cardsWithoutTab(views, sections.map((item) => item.id));
  // The open type is the address's: a tab click puts it there with pushState, which useSearchParams follows.
  const params = useSearchParams();
  const section = sectionForType(sections, params.get('type'));
  // The tab chosen with `firstTab` when the open partner type was shown, kept for that type only: a stage change
  // (signing, a step, closing) leaves the tab where it is, and switching to another type, also coming back, chooses
  // again. Nothing is written into the address until a tab is clicked.
  // [builder's call] Costs if wrong: the tab follows the stage while you look, and jumps after Mark signed.
  const [kept, setKept] = useState<{ partnerId: string; tab: PartnerTab } | null>(null);
  if (section && kept?.partnerId !== section.id) setKept({ partnerId: section.id, tab: firstTab(section) });
  // The partner type whose Program tab is open. The tab stays in the row while it is open, even when No program is picked
  // on a type no program covers, so the page doesn't move under the person's hand; it goes once another tab opens.
  const [programOpen, setProgramOpen] = useState<string | null>(null);
  const named = params.get('tab');
  const holdsProgram = section !== undefined && programOpen === section.id && named === 'program';
  const tabs: PartnerTab[] = !section ? [] : holdsProgram ? PARTNER_TABS.filter((tab) => tab === 'program' || tabsFor(section).includes(tab)) : tabsFor(section);
  const openTab = (() => {
    if (!section) return null;
    if (holdsProgram) return 'program';
    const keptTab = kept?.partnerId === section.id ? kept.tab : firstTab(section);
    return tabOf(section, named) ?? (tabs.includes(keptTab) ? keptTab : tabs[0]!);
  })();
  const programNow = section && openTab === 'program' ? section.id : null;
  if (programNow !== programOpen) setProgramOpen(programNow);
  const [adding, setAdding] = useState(false);
  /** The partner type the confirm dialog asks about, as it was when Remove was pressed, and how many cases, MAPs and deals it has. */
  const [removing, setRemoving] = useState<{
    partnerId: string; partnerType: PartnerType; company: string; last: boolean; cases: number; maps: number; deals: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const marketIds = useMemo(
    () => [...new Set(book.marketLinks.filter((link) => link.partnerId === section?.id).map((link) => link.marketId))],
    [book.marketLinks, section?.id],
  );
  const { states, addHypothesis } = useLinkedMarkets(linkedMarkets, marketIds, MARKETS);
  // The open type's program: its level names are read once the page needs them.
  const levelsOf = useProgramLevels(levels, section?.programId ? [section.programId] : [], readLevels);

  // Radix tells a tab's click twice (the press, then the focus, before the page re-renders): one history entry only.
  const go = (href: string) => {
    if (window.location.pathname + window.location.search !== href) window.history.pushState(null, '', href);
  };
  const choose = (partnerType: string) => go(partnerHref(accountId, partnerType));
  /** A click on a work tab: the tab goes into the address with the type, and Back and Forward go through the tabs. */
  const chooseTab = (tab: PartnerTab) => {
    if (section) go(partnerHref(accountId, section.partnerType, tab));
  };

  /**
   * Remove: first how many business cases, MAPs and deals the partner type has (the dialog asks what happens to them, spec
   * 5.5, MAP spec 5.6), then the dialog. Pressed twice, it asks once.
   */
  const askRemove = async (target: Omit<NonNullable<typeof removing>, 'cases' | 'maps' | 'deals'>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const counted = await countItems(target.partnerId);
    busyRef.current = false;
    setBusy(false);
    if (!counted.ok) {
      toast.error(counted.message);
      return;
    }
    setRemoving({ ...target, cases: counted.cases, maps: counted.maps, deals: counted.deals });
  };

  /** Mark signed with the MAP's open dates moved (spec 5.3): the signing alone, sent with `shiftMapDates`. */
  const signMovingDates: SignMovingDates = (change) => editor.dispatchMany([change], {
    sign: { onMapDates: (moved) => { if (!moved?.moved) toast.error(COPY.MAP_DATES_NOT_MOVED); } },
  });

  /**
   * The partner type, and with the company's last one the company and its contacts, in one save. Undo brings all of
   * them back, but only without cases, a MAP or deals: they would not come back with it [builder's call]. `fate`: what
   * happens to its cases and its MAP (deals are rows and always go). Pressed twice, it still sends one.
   */
  const remove = async (fate?: CasesFate) => {
    if (!removing || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const left = sections.filter((item) => item.id !== removing.partnerId);
    const { deals } = removing;
    const saved = await editor.applyMany(
      deleteSectionChanges(book, removing.partnerId),
      { remove: true, ...(fate ? { items: fate } : {}) },
      fate || removing.deals > 0 ? {} : { label: COPY.PARTNER_TYPE_REMOVED },
    );
    busyRef.current = false;
    setBusy(false);
    setRemoving(null);
    if (saved.ok && (fate || deals > 0)) toast(COPY.PARTNER_TYPE_REMOVED);
    const next = left[0];
    if (saved.ok && next) choose(next.partnerType);
  };

  /**
   * An answer to a proposal: on screen at once, saved in the background in one request (agent proposals spec 10.3).
   * Refused by the server, it says why and reads the page again, so the card shows the proposal as it is now; Google
   * needing a new sign-in turns the page read-only with Reconnect Google, and the proposal still waits.
   */
  const answer = (proposalId: string, changes: PartnerChange[], batch: (onRefused: (failure: RemoteFailure) => void) => PartnerBatch): LocalAnswer => {
    if (editor.readOnly) return { ok: false, message: words.SAVE_READ_ONLY };
    const local = applyPartnerChanges(book, changes, { now: new Date().toISOString(), actor });
    if (!local.ok) return { ok: false, message: local.message, ...(local.fieldErrors ? { fieldErrors: local.fieldErrors } : {}) };
    let refused: RemoteFailure | null = null;
    const settle = (saved: BatchSaveOutcome) => {
      // Saved: the sidebar's count of waiting proposals goes down at once.
      if (saved.ok) noteAnswered(proposalId);
      if (saved.ok || refused?.error === 'auth') return;
      const changedSince = refused?.error === 'conflict' && refused.message === COPY.CONFLICT;
      toast.error(changedSince ? COPY.PROPOSAL_PARTNER_CHANGED : refused?.message ?? saved.message ?? COPY.SAVE_OFFLINE);
      router.refresh();
    };
    void editor.applyMany(changes, batch((failure) => { refused = failure; }), { quiet: true }).then(settle);
    return { ok: true };
  };
  const answers: PartnerProposals = {
    views, timeZone, now: readAt ?? now,
    accept: (view: ProposalView, pick: ProposalPick = {}) => {
      const built = acceptChanges(view, book, pick, new Date().toISOString());
      if (!built.ok) return built;
      const sign = pick.shiftMapDates ? { sign: { onMapDates: (moved: { moved: boolean } | null) => { if (!moved?.moved) toast.error(COPY.MAP_DATES_NOT_MOVED); } } } : {};
      return answer(view.head.id, built.changes, (onRefused) => ({ accept: { ...acceptInput(view, pick), ...sign, onRefused } }));
    },
    reject: (view: ProposalView, note: string) => {
      const trimmed = note.trim();
      return answer(view.head.id, rejectChanges(view, book, note, new Date().toISOString()), (onRefused) => ({
        reject: { proposalId: view.head.id, ...(trimmed ? { note: trimmed } : {}), onRefused },
      }));
    },
    /**
     * Awaited, as the import preview awaits its import: the preview stays open with why it was refused. The server adds the
     * deals to the Deals file and answers the rows; a refusal reads the page again (Google gone shows Reconnect Google).
     */
    acceptDeals: async (view: ProposalView, ticked: number[]) => {
      if (editor.readOnly) return { ok: false, message: words.SAVE_READ_ONLY };
      const heard: { failure: RemoteFailure | null } = { failure: null };
      const saved = await editor.applyMany(dealsAnswers(view, book, ticked, new Date().toISOString()), {
        accept: { proposalId: view.head.id, ticked, onRefused: (failure) => { heard.failure = failure; } },
      }, { quiet: true });
      if (saved.ok) {
        noteAnswered(view.head.id);
        return { ok: true };
      }
      if (heard.failure?.error !== 'auth') router.refresh();
      return { ok: false, message: heard.failure?.message ?? saved.message ?? COPY.SAVE_OFFLINE };
    },
  };

  let content: ReactNode;
  if (!account || !section) {
    content = <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-sm text-ink-3">{COPY.PARTNER_GONE}</p>;
  } else {
    const value: PartnerContextValue = {
      account, partner: section, book, readOnly: editor.readOnly, dispatch: editor.dispatch, apply: editor.apply,
      markets, marketStates: states, addHypothesis, idFor: editor.idFor,
      showMarkets: () => document.getElementById('market-links')?.scrollIntoView({ block: 'nearest' }),
      programs, programsListed, levelsOf, today, proposals: answers,
    };
    content = (
      <PartnerContext.Provider value={value}>
        {/* A proposal for a partner type removed since has no tab to sit in: it waits here, to be rejected. */}
        <GoneProposals views={withoutTab} timeZone={timeZone} now={answers.now}
          readOnly={editor.readOnly} onReject={(view, note) => sayIfRefused(answers.reject(view, note))} />
        <AccountHeader />
        {/* One access read for People and the Deals section ("who can see it"), waiting for the page's saves as People did. */}
        <AccessProvider settled={editor.saving !== 'saving'}>
          {/* One card holds both lines (the picture's frame C). */}
          <div className="divide-y divide-line rounded-lg border border-line bg-surface">
            <CompanyLine />
            <PeopleLine timeZone={timeZone} />
          </div>
          <MapAreaProvider load={LOAD_MAP_AREA} start={START_MAP} remove={DELETE_MAP} signMovingDates={signMovingDates} settled={editor.saving !== 'saving'}>
            <ReviewAreaProvider load={LOAD_REVIEW_AREA}>
              <TypeTabs sections={sections} value={section.partnerType} onValueChange={choose} onAdd={() => setAdding(true)} readOnly={editor.readOnly}>
                <Header remove={!editor.readOnly && (
                  <Button variant="ghost" size="sm" disabled={busy}
                    aria-busy={busy || undefined}
                    onClick={() => void askRemove({ partnerId: section.id, partnerType: section.partnerType, company: account.company, last: sections.length === 1 })}>
                    {COPY.REMOVE_PARTNER_TYPE(PARTNER_TYPE_LABELS[section.partnerType])}
                  </Button>
                )} />
                <ReviewToDate />
                {/* [builder's call] The count is the 4C cards still needing a person (not answered, not expired). Costs if wrong: one filter. */}
                <WorkTabs tabs={tabs} value={openTab!} onValueChange={chooseTab} waiting={cardsFor(views, section.id, 'desk').filter((view) => view.state !== 'answered' && view.state !== 'expired').length}>
                  {{
                    recruitment: <RecruitmentTab />,
                    plan: <MapArea />,
                    cases: <CaseArea load={LOAD_CASE_ROWS} create={caseCreate} />,
                    program: <ProgramCard />,
                    deals: <DealsArea load={LOAD_DEALS} add={ADD_DEAL} change={CHANGE_DEAL} remove={REMOVE_DEAL} importDeals={IMPORT_DEALS} recreate={RECREATE_DEALS} extend={EXTEND_REGISTRATION}
                      setFlow={SET_DEAL_FLOW} crmRead={crmReadNow} />,
                    reviews: <ReviewArea />,
                  }}
                </WorkTabs>
              </TypeTabs>
            </ReviewAreaProvider>
          </MapAreaProvider>
        </AccessProvider>
        <AddTypeDialog open={adding} onOpenChange={setAdding} accountId={account.id} today={today}
          taken={sections.map((item) => item.partnerType)} apply={editor.apply} onAdded={choose} />
      </PartnerContext.Provider>
    );
  }

  return (
    <div>
      <BackToPartners />
      <div className="grid gap-4">
        {editor.readOnly && <ReconnectBanner next={partnerHref(accountId, section?.partnerType, section && openTab ? openTab : undefined)} storage={storage} />}
        {content}
      </div>
      {/* Outside the content: removing the last type takes the company off the page while the save runs. */}
      {removing && removing.cases + removing.maps === 0 && (
        <ConfirmDialog open onOpenChange={(open) => { if (!open) setRemoving(null); }} busy={busy}
          title={COPY.REMOVE_TYPE_TITLE(removing.company, PARTNER_TYPE_LABELS[removing.partnerType])}
          text={removing.deals > 0
            ? `${COPY.REMOVE_TYPE_ITEMS(removing.company, PARTNER_TYPE_LABELS[removing.partnerType], 0, 0, removing.deals)} ${COPY.DEALS_REMOVED_WITH_TYPE(removing.deals)} ${
              removing.last ? COPY.REMOVE_LAST_TYPE_CASES_TEXT(removing.company) : COPY.REMOVE_TYPE_TEXT(removing.company)}`
            : removing.last ? COPY.REMOVE_LAST_TYPE_TEXT(removing.company) : COPY.REMOVE_TYPE_TEXT(removing.company)}
          action={COPY.REMOVE} onConfirm={() => void remove()} />
      )}
      {/* With cases or a MAP (spec 5.5, 5.6): how many, that closing or exiting keeps everything, then what happens to them. */}
      {removing && removing.cases + removing.maps > 0 && (
        <Dialog open onOpenChange={(open) => { if (!open && !busy) setRemoving(null); }}>
          <DialogContent title={COPY.REMOVE_TYPE_TITLE(removing.company, PARTNER_TYPE_LABELS[removing.partnerType])}
            description={removing.last ? COPY.REMOVE_LAST_TYPE_CASES_TEXT(removing.company) : COPY.REMOVE_TYPE_TEXT(removing.company)}>
            <p className="mt-3 text-sm font-medium">
              {removing.maps > 0 || removing.deals > 0
                ? COPY.REMOVE_TYPE_ITEMS(removing.company, PARTNER_TYPE_LABELS[removing.partnerType], removing.cases, removing.maps, removing.deals)
                : COPY.REMOVE_TYPE_CASES(removing.company, PARTNER_TYPE_LABELS[removing.partnerType], removing.cases)}
            </p>
            {removing.deals > 0 && <p className="mt-1 text-sm text-ink-2">{COPY.DEALS_REMOVED_WITH_TYPE(removing.deals)}</p>}
            <p className="mt-1 text-sm text-ink-2">{COPY.CLOSE_KEEPS_EVERYTHING}</p>
            <CasesChoice count={removing.cases} maps={removing.maps} busy={busy} onChoose={(fate) => void remove(fate)} onCancel={() => setRemoving(null)} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
