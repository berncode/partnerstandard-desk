// Writing deals to the company's CRM (Connect a CRM, part 2): what the CRM has at a customer, Accept that creates the
// deal there or links it to one there, and the one-time step for the open deals Desk had before the connection (link or
// create each). Desk writes to the CRM first and keeps its own change only if the CRM took it: when the Deals file then
// refuses, the CRM write is undone once, best effort (a deal Desk created goes to the trash, a partner it set is
// cleared), and an undo the CRM refuses is the next read's. Desk never deletes a CRM company. Only a person writes to
// the CRM: every command here is owner-only. Events and logs carry ids only, never a name or a value.
import {
  applyDealChange, DEAL_WEBSITE_MAX, domainOf, isFreeMailDomain, newId, openStage, partnerMatchOf, pipelineMatchOf, pipelineOf,
  planCrmRead, proposePartner, stageMatchOf, type CrmChoice as FieldChoice, type CrmCompany, type CrmDeadline, type CrmDeal,
  type CrmDealAt, type CrmFailure, type CrmResult, type Deal, type DealBook, type DealBookChange, type DealStage, type PartnerAccount,
  type PartnerBook, type RegistrationChange,
} from '@partner-desk/core';
import { COPY, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import type { CommandName } from './access';
import type { Actor } from './actor';
import { crmStamp, currencyOf, readContext } from './crm';
import { bookOf, writePlan, type Written } from './crm-book';
import { putDeskChoices, type ChoicesFailure } from './crm-choices';
import { connectedOf, CRM_COMMAND_BUDGET_MS, crmFailed, deadlineIn, keyRefused, ownerDayAt, pastOf, type Connected } from './crm-shared';
import { dealsEntry, partnerBookOf, stampOf } from './deals';
import type { Deps } from './deps';
import { ownCompanyOnly } from './own-company';
import { fromStore, invalid, NOT_FOUND_FILE, ok, record, type CommandResult, type Failure } from './result';
import { logQuietly, refused } from './shared';

const companyId = z.string().regex(/^co_[0-9a-z]{10}$/);
const id = z.string().min(1).max(64);
const crmIdInput = z.string().trim().min(1).max(200);
/** How a registration accepted while the CRM is connected gets there: a new deal there, or a link to one there. */
export const crmChoiceInput = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('create') }).strict(),
  z.object({ mode: z.literal('link'), crmDealId: crmIdInput }).strict(),
]);
export type CrmChoice = z.infer<typeof crmChoiceInput>;
const matchesInput = z.object({ companyId, website: z.string().max(DEAL_WEBSITE_MAX), partnerId: id }).strict();
const earlierInput = z.object({ companyId, after: id.optional() }).strict();
const linkInput = z.object({ companyId, dealId: id, crmDealId: crmIdInput }).strict();
const createInput = z.object({ companyId, dealId: id }).strict();

/**
 * Earlier deals looked up in the CRM per call: about two requests each, so about 20 a call, a fifth of Twenty's 100
 * requests a minute (review I1): the person's own writes and the 15-minute read keep room.
 */
export const CRM_EARLIER_PAGE = 10;

const GONE: Failure = { ok: false, error: 'not_found', message: COPY.GONE };
/** Won and lost deals are history: never linked onto, nor sent (the design's one-time step). */
const CLOSED: Failure = { ok: false, error: 'invalid', message: COPY.REGISTRATION_ONTO_CLOSED };

/** What the CRM has at a customer's website, for one partner type (the answer screen, an earlier deal's row). */
export interface CustomerMatches {
  /** false: no website, or a free mail one: nothing looked up. */
  lookedUp: boolean;
  /** The CRM's companies with the website's domain. */
  companies: CrmCompany[];
  /**
   * Their open deals (none at a stage matched to won or lost), last changed first: the stage as the CRM tab names it
   * (else the CRM's value; for a CRM with pipelines, whose value is its own ids, none), the owner there, and the partner it names: none, this partner type's account (the company
   * matched to it, with its Desk deal's id when it is on the list) or another, by its name.
   */
  deals: {
    id: string; name: string; stageLabel: string; ownerName: string;
    partner: { kind: 'none' } | { kind: 'this'; dealId: string | null } | { kind: 'other'; name: string };
  }[];
}
type CustomerDeal = CustomerMatches['deals'][number];

/** The connected CRM as a command here asks it: one deadline for every call, and its failures in Desk's words. */
interface Writer extends Connected {
  deadline: CrmDeadline;
  failed: (failure: CrmFailure) => Promise<Failure>;
  /** For a CRM whose partners are choices: puts these into the field Desk uses (`putDeskChoices`: a 401 or 403 is a refused key). */
  putChoices: (choices: FieldChoice[]) => Promise<{ ok: true; choices: FieldChoice[] } | ChoicesFailure>;
}

/**
 * The company's CRM for a command here: the actor's own connection, matched, reached with its key. Refused before the
 * match (COPY.CRM_STAGES_MISSING, as a read is) and while the key is refused, before anything is asked of the CRM. One
 * deadline of CRM_COMMAND_BUDGET_MS from now for every call the command makes, its read after the write included. A
 * failure answers as part 1's do (`crmFailed`): a refused key marks the connection, a 403 says the key was refused (a
 * choice update's 403 marks it too: Ruling 5).
 */
async function writerOf(deps: Deps, actor: Actor, company: string): Promise<Writer | Failure> {
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  if (connected.connection.matchedAt === null) return { ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING };
  const failed = (failure: CrmFailure) => crmFailed(deps, connected.connection, failure);
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  return { ...connected, deadline, failed, putChoices: (choices) => putDeskChoices(deps, connected, choices, deadline) };
}

/** A website as Desk looks it up and writes it to the CRM: its domain; '' for none, or a free mail one (it names no company). */
function domainFor(website: string): string {
  const domain = domainOf(website);
  return domain === null || isFreeMailDomain(domain) ? '' : domain;
}

/** The CRM company the CRM tab matches to a Desk account; null for none. */
function companyMatchedTo(book: DealBook, accountId: string): string | null {
  for (const [crmCompanyId, account] of partnerMatchOf(book)) if (account === accountId) return crmCompanyId;
  return null;
}

const accountOf = (partners: PartnerBook, partnerId: string): PartnerAccount | null => {
  const accountId = partners.partners.find((partner) => partner.id === partnerId)?.accountId;
  return partners.accounts.find((account) => account.id === accountId) ?? null;
};

/** Whose partner a CRM deal names: none, the company matched to `accountId`, or another (named by `otherName`). */
function partnerOn(
  book: DealBook, deal: Pick<CrmDeal, 'id' | 'partnerCompanyIds'>, accountId: string | null,
): { kind: 'none' } | { kind: 'this'; dealId: string | null } | { kind: 'other' } {
  const ids = [...new Set(deal.partnerCompanyIds)];
  if (ids.length === 0) return { kind: 'none' };
  if (accountId !== null && ids.length === 1 && partnerMatchOf(book).get(ids[0]!) === accountId) {
    return { kind: 'this', dealId: book.deals.find((row) => row.crmId === deal.id)?.id ?? null };
  }
  return { kind: 'other' };
}

/** The name of another partner a CRM deal names: as the CRM gave it, else as the CRM tab has it, else its CRM id. */
const otherName = (book: DealBook, deal: Pick<CrmDeal, 'partnerCompanyIds'>, given: string): string => {
  const first = deal.partnerCompanyIds[0] ?? '';
  return given || book.crm.find((row) => row.kind === 'partner' && row.crmId === first)?.crmName || first;
};

/** What the CRM has at one domain: its companies with that domain, and their deals not in the trash. */
type AtDomain = { companies: CrmCompany[]; deals: CrmDealAt[] };

async function lookUp(w: Writer, domain: string): Promise<CrmResult<AtDomain>> {
  const found = await w.crm.findCompanies({ website: domain, name: '' }, w.deadline);
  if (!found.ok) return found;
  const companies = found.value.filter((company) => domainOf(company.website) === domain);
  const deals: CrmDealAt[] = [];
  for (const company of companies) {
    const at = await w.crm.dealsAt(company.id, w.deadline);
    if (!at.ok) return at;
    deals.push(...at.value);
  }
  return { ok: true, value: { companies, deals } };
}

/** The matches at a website for a partner type's account; `seen` keeps what one call looked up by domain. */
async function matchesAt(
  w: Writer, book: DealBook, accountId: string | null, website: string, seen: Map<string, AtDomain>,
): Promise<CrmResult<CustomerMatches>> {
  const domain = domainFor(website);
  if (domain === '') return { ok: true, value: { lookedUp: false, companies: [], deals: [] } };
  let at = seen.get(domain);
  if (at === undefined) {
    const found = await lookUp(w, domain);
    if (!found.ok) return found;
    at = found.value;
    seen.set(domain, at);
  }
  const stages = stageMatchOf(book);
  const labels = new Map<string, string>();
  for (const row of book.crm) if (row.kind === 'stage' && !labels.has(row.crmId)) labels.set(row.crmId, row.crmName);
  const deals = at.deals.filter((deal) => !['won', 'lost'].includes(stages.get(deal.stage) ?? '')).map((deal): CustomerDeal => {
    const on = partnerOn(book, deal, accountId);
    return {
      // A stage of a pipeline that isn't ticked has no row: HubSpot's value for it is ids, never shown.
      id: deal.id, name: deal.name, stageLabel: labels.get(deal.stage) || (pipelineOf(deal.stage) === null ? deal.stage : ''), ownerName: deal.ownerName,
      partner: on.kind === 'other' ? { kind: 'other', name: otherName(book, deal, deal.partnerName) } : on,
    };
  });
  return { ok: true, value: { lookedUp: true, companies: at.companies, deals } };
}

/**
 * The CRM company for a name and a website: the one with the same domain, else the same company by name (`proposePartner`;
 * a website of none, or a free mail one, is looked up by name only), else a new one with that name and domain. `skip`:
 * companies never taken for this one. A website a company in the CRM's trash has answers COPY.CRM_IN_TRASH: none was
 * found live, so the CRM's `conflict` is its trash.
 */
async function companyFor(
  w: Writer, input: { name: string; website: string }, skip: ReadonlySet<string> = new Set(),
): Promise<{ ok: true; company: CrmCompany } | Failure> {
  const domain = domainFor(input.website);
  const name = input.name.trim();
  const found = await w.crm.findCompanies({ website: domain, name }, w.deadline);
  if (!found.ok) return w.failed(found);
  const same = proposePartner({ company: name, website: domain }, found.value.filter((company) => !skip.has(company.id)));
  if (same !== null) return { ok: true, company: same };
  const made = await w.crm.createCompany({ name, website: domain }, w.deadline);
  if (made.ok) return { ok: true, company: made.value };
  if (made.error === 'conflict' && domain !== '') return { ok: false, error: 'invalid', message: COPY.CRM_IN_TRASH(w.name, domain) };
  return w.failed(made);
}

type PartnerRow = { crmId: string; crmName: string; desk: string };

/**
 * The partner's company in the CRM: the one the CRM tab matches to its account, else one found or made now with the
 * account's name and website, and the partner row that matches it from then on. [builder's call] A company the CRM tab
 * matches to another account is never taken: each CRM company is matched to one account (as the match screen keeps it).
 * Costs if wrong: such a partner's company is made anew, or refused when its website is taken. For a CRM whose
 * partners are choices, its choice instead (`partnerChoiceOf`).
 */
async function partnerCompanyOf(w: Writer, book: DealBook, account: PartnerAccount): Promise<{ ok: true; companyId: string; row: PartnerRow | null } | Failure> {
  const matched = companyMatchedTo(book, account.id);
  if (matched !== null) return { ok: true, companyId: matched, row: null };
  if (w.crm.traits.partners === 'choices') return partnerChoiceOf(w, account);
  const out = await companyFor(w, { name: account.company, website: account.website }, new Set(partnerMatchOf(book).keys()));
  if (!out.ok) return out;
  return { ok: true, companyId: out.company.id, row: { crmId: out.company.id, crmName: out.company.name, desk: account.id } };
}

/**
 * For a CRM whose partners are choices, a partner the CRM tab gives no choice yet: its new choice is put first (its
 * value the account id, its label the company's name), and the row that matches it from then on goes with the deal.
 * A put the CRM refuses answers as the CRM's failure (a 401 or 403, a refused key: Ruling 5), before anything else is
 * written. A label the field has already is left out by the CRM (Ruling 8): COPY.HUBSPOT_CHOICE_TAKEN, and nothing
 * else is written. The row takes the label as the CRM wrote it, as `syncChoices` does.
 */
async function partnerChoiceOf(w: Writer, account: PartnerAccount): Promise<{ ok: true; companyId: string; row: PartnerRow } | Failure> {
  const put = await w.putChoices([{ value: account.id, label: account.company, hidden: false }]);
  if (!put.ok) return put.keyRefused ? keyRefused(w.name) : put;
  const written = put.choices.find((choice) => choice.value === account.id);
  if (written === undefined) return { ok: false, error: 'invalid', message: COPY.HUBSPOT_CHOICE_TAKEN(account.company) };
  return { ok: true, companyId: account.id, row: { crmId: account.id, crmName: written.label, desk: account.id } };
}

/**
 * The CRM stage a deal Desk creates there starts at: the first stage row matched to `stage`, in the CRM tab's order; for
 * a CRM with pipelines (the CRM tab has `pipeline` rows), the first of the pipeline for new deals, so a new deal never
 * goes to another pipeline (Review Focus 5). Undefined: none is.
 */
function stageForNew(book: DealBook, stage: DealStage): string | undefined {
  const { ticked, forNew } = pipelineMatchOf(book);
  const rows = book.crm.filter((row) => row.kind === 'stage' && row.desk === stage);
  return (ticked.size === 0 ? rows : rows.filter((row) => forNew !== null && pipelineOf(row.crmId) === forNew))[0]?.crmId;
}

/** What Desk asks of the CRM for a deal: a new one there, or a link to one there. */
type Push =
  | { mode: 'create'; name: string; customer: { name: string; website: string }; stage: DealStage; value: number | null; currency: string }
  | { mode: 'link'; crmDealId: string };

/** What the CRM did, and how it is undone once when the Deals file then refuses. */
type Pushed = {
  ok: true;
  crmDealId: string;
  /** The name of the deal Desk made there, for the CRM tab's made row; null: linked. */
  made: string | null;
  /** The partner's match, when Desk found or made its company now. */
  partnerRow: PartnerRow | null;
  /** Null: nothing was written to the CRM. */
  undo: (() => Promise<CrmResult<unknown>>) | null;
};

/**
 * The shared create or link (Accept, and an earlier deal). Every check that can refuse comes before the CRM's first
 * write. Create: the stage (`stageForNew`), the value's currency where the CRM says which it takes (`takes`, Ruling 33:
 * one it lacks says so, with the steps to add it, HubSpot's Ruling 11, before anything is written there), then the
 * partner's company (or choice), the customer's, and the deal: its name, the customer, the partner, the stage and its
 * value in the company's currency; nothing else (no owner, no close date, no note). Link: the CRM deal
 * must be there and open, and name no partner (this one is set) or this one (nothing is written); another partner's is
 * refused with that partner's name.
 */
async function pushDeal(w: Writer, book: DealBook, account: PartnerAccount, push: Push): Promise<Pushed | Failure> {
  if (push.mode === 'create') {
    const stage = stageForNew(book, push.stage);
    if (stage === undefined) return { ok: false, error: 'invalid', message: COPY.CRM_NO_STAGE_FOR(w.name, DEAL_STAGE_LABELS[push.stage]) };
    if (push.value !== null && w.crm.takes !== undefined) {
      const takes = await w.crm.takes(push.currency, w.deadline);
      if (!takes.ok) return w.failed(takes);
      if (!takes.value) return { ok: false, error: 'invalid', message: COPY.HUBSPOT_CURRENCY_MISSING(push.currency) };
    }
    const partner = await partnerCompanyOf(w, book, account);
    if (!partner.ok) return partner;
    const customer = await companyFor(w, push.customer);
    if (!customer.ok) return customer;
    const created = await w.crm.createDeal({
      name: push.name, companyId: customer.company.id, partnerCompanyId: partner.companyId, stage,
      amount: push.value === null ? null : { value: push.value, currency: push.currency },
    }, w.deadline);
    if (!created.ok && created.error === 'invalid' && created.currency !== undefined) {
      return { ok: false, error: 'invalid', message: COPY.HUBSPOT_CURRENCY_MISSING(created.currency) };
    }
    if (!created.ok) return w.failed(created);
    const crmDealId = created.value.id;
    return { ok: true, crmDealId, made: created.value.name, partnerRow: partner.row, undo: () => w.crm.trashDeal(crmDealId, w.deadline) };
  }

  const found = await w.crm.deal(push.crmDealId, w.deadline);
  if (!found.ok) return w.failed(found);
  const deal = found.value;
  if (deal === null) return GONE;
  if (['won', 'lost'].includes(stageMatchOf(book).get(deal.stage) ?? '')) return CLOSED;
  const on = partnerOn(book, deal, account.id);
  if (on.kind === 'this') return { ok: true, crmDealId: deal.id, made: null, partnerRow: null, undo: null };
  if (on.kind === 'other') {
    // The CRM names a deal's partner at its company's deals.
    const at = deal.company === null ? null : await w.crm.dealsAt(deal.company.id, w.deadline);
    const given = at?.ok ? at.value.find((d) => d.id === deal.id)?.partnerName ?? '' : '';
    return { ok: false, error: 'invalid', message: COPY.CRM_LINK_OTHER(w.name, otherName(book, deal, given)) };
  }
  const partner = await partnerCompanyOf(w, book, account);
  if (!partner.ok) return partner;
  const set = await w.crm.setPartner(deal.id, partner.companyId, w.deadline);
  // Moved to the trash meanwhile.
  if (!set.ok) return set.error === 'not_found' ? GONE : w.failed(set);
  return { ok: true, crmDealId: deal.id, made: null, partnerRow: partner.row, undo: () => w.crm.setPartner(deal.id, null, w.deadline) };
}

/** The CRM tab's rows for a push: Desk made the deal (`desk`: the registration it came from, or ''), and the partner's match. */
function pushRows(book: DealBook, pushed: Pushed, registrationId: string): DealBookChange[] {
  const rows: DealBookChange[] = [];
  if (pushed.made !== null) rows.push({ kind: 'crmPut', row: { id: newId('crmRow'), kind: 'made', crmId: pushed.crmDealId, crmName: pushed.made, desk: registrationId } });
  const partner = pushed.partnerRow;
  if (partner !== null && partnerMatchOf(book).get(partner.crmId) !== partner.desk) rows.push({ kind: 'crmPut', row: { id: newId('crmRow'), kind: 'partner', ...partner } });
  return rows;
}

/**
 * Writes `plan` to the Deals file once the CRM took the push (`writePlan`: one write, planned again once when the file
 * changed meanwhile). When the file refuses, the CRM write is undone once, best effort, a log line of ids only says how
 * it went, and the file's failure is the answer; an undo the CRM refuses is the next read's. A link's undo is skipped
 * when the file now shows that CRM deal (review I1): another tab's link of it won, and its deal needs the partner set.
 * A created deal is this call's own, so its undo always runs.
 */
async function writeOrUndo(
  deps: Deps, actor: Actor, company: string, fileId: string, pushed: Pushed, plan: (book: DealBook) => DealBookChange[],
): Promise<Written | Failure> {
  const written = await writePlan(deps, actor, company, { fileId }, plan, stampOf(deps, actor));
  if (written.ok || pushed.undo === null) return written;
  if (pushed.made === null) {
    const now = await bookOf(deps, company, fileId);
    if (now.ok && now.snapshot.value.deals.some((deal) => deal.crmId === pushed.crmDealId)) {
      logQuietly(deps, 'crm_undo_skipped', { crmDealId: pushed.crmDealId });
      return written;
    }
  }
  const undone = await pushed.undo();
  logQuietly(deps, undone.ok ? 'crm_write_undone' : 'crm_undo_failed', { crmDealId: pushed.crmDealId });
  return written;
}

/**
 * The one CRM deal read again after the write, through the read's plan, as a pick reads its deal (`crmPickType`), so the
 * deal shows what the CRM has now. Best effort: the write stands when the read fails, and the next read catches up.
 * Records `crm.sync` with the deal's id when it changed anything.
 */
async function readBack(
  deps: Deps, actor: Actor, company: string, fileId: string, w: Writer, crmDealId: string, written: Snapshot<DealBook>,
): Promise<Snapshot<DealBook>> {
  const found = await w.crm.deal(crmDealId, w.deadline);
  if (!found.ok) await w.failed(found);
  if (!found.ok || found.value === null) return written;
  const deal = found.value;
  const context = await readContext(deps, actor, company);
  if (!context.ok) return written;
  const at = deps.clock();
  const today = await ownerDayAt(deps, actor, at);
  const plan = (book: DealBook) => planCrmRead({
    book, deals: [deal], partners: context.partners, currency: context.currency, today, newId,
  });
  const read = await writePlan(deps, actor, company, { fileId }, plan, crmStamp(at, w.name));
  if (!read.ok) return written;
  if (read.wrote) await record(deps, actor, 'crm.sync', fileId, read.dealIds);
  return read.snapshot;
}

type AcceptChange = Extract<RegistrationChange, { kind: 'accept' }>;

/**
 * Accept while the CRM is connected (`acceptRegistration` with `crm`): the CRM first, then the Deals file. Create: a new
 * deal there for the registration (its name, else the customer's; its value), at the stage matched to Registered (of the
 * pipeline for new deals, where the CRM has pipelines). Link: this partner set on a deal there that names none; nothing
 * written there for one that names this partner. Then one write: the accept, onto the deal of the list that shows that
 * CRM deal when there is one (a read may have brought it meanwhile), else as a new deal that carries its CRM id; a made
 * row for a deal Desk created; the partner's match when Desk found or made its company (or put its choice). Then that
 * deal read again. A registration gone, answered or changed meanwhile, or a
 * deal of the list it can't go onto, is refused before the CRM is asked. Event: `registrations.accept` with the
 * registration's id and the deal's, as without a CRM.
 */
export async function acceptInCrm(deps: Deps, actor: Actor, input: {
  company: string; fileId: string; book: DealBook; change: AcceptChange; partners: PartnerBook | null; choice: CrmChoice;
}): Promise<CommandResult<{ snapshot: Snapshot<DealBook>; dealId: string }>> {
  const { company, fileId, book, change, choice } = input;
  const w = await writerOf(deps, actor, company);
  if (!w.ok) return w;
  const shape = (of: DealBook, crmDealId: string | undefined): AcceptChange => {
    const onList = crmDealId === undefined ? undefined : of.deals.find((deal) => deal.crmId === crmDealId);
    if (onList !== undefined) return { ...change, ontoDealId: onList.id };
    return crmDealId === undefined ? change : { ...change, crmId: crmDealId };
  };
  const tried = applyDealChange(book, shape(book, choice.mode === 'link' ? choice.crmDealId : undefined), stampOf(deps, actor));
  if (!tried.ok) return fromStore(tried);
  // Waiting, so its partner type is in Partners (`acceptRegistration` read it).
  const registration = book.registrations.find((row) => row.id === change.id);
  const account = registration && input.partners ? accountOf(input.partners, registration.partnerId) : null;
  if (!registration || !account) return refused('partnerId', COPY.PARTNER_GONE);

  let push: Push;
  if (choice.mode === 'create') {
    const currency = await currencyOf(deps, actor, company);
    if (!currency.ok) return currency;
    push = {
      mode: 'create', name: registration.name || registration.customer, customer: { name: registration.customer, website: registration.customerWebsite },
      stage: 'registered', value: registration.value, currency: currency.currency,
    };
  } else {
    push = { mode: 'link', crmDealId: choice.crmDealId };
  }
  const pushed = await pushDeal(w, book, account, push);
  if (!pushed.ok) return pushed;
  const written = await writeOrUndo(deps, actor, company, fileId, pushed, (of) => [shape(of, pushed.crmDealId), ...pushRows(of, pushed, registration.id)]);
  if (!written.ok) return written;
  const dealId = written.snapshot.value.registrations.find((row) => row.id === change.id)?.dealId;
  // An accept always names the deal it went to.
  if (!dealId) throw new Error('registration_accept_without_deal');
  await record(deps, actor, 'registrations.accept', fileId, [change.id, dealId]);
  return ok({ snapshot: await readBack(deps, actor, company, fileId, w, pushed.crmDealId, written.snapshot), dealId });
}

/**
 * What the CRM has at a registration's customer, for its answer screen (`CustomerMatches`): the companies with the
 * website's domain and their open deals, each with whose partner it names for `partnerId`'s account. Nothing is looked
 * up for no website or a free mail one. A read: no event. The person's, never an agent's: it asks the CRM with the key.
 */
export const crmCustomerMatches = ownCompanyOnly(async function crmCustomerMatches(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<CustomerMatches>> {
  const parsed = matchesInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, website, partnerId } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.customerMatches');
  if (!target.ok) return target;
  const w = await writerOf(deps, actor, company);
  if (!w.ok) return w;
  const partners = await partnerBookOf(deps, actor, company);
  if (!partners.ok) return partners;
  const partner = partners.book.partners.find((p) => p.id === partnerId);
  if (!partner) return refused('partnerId', COPY.PARTNER_GONE);
  const read = await bookOf(deps, company, target.entry?.fileId ?? null);
  if (!read.ok) return read;
  const out = await matchesAt(w, read.snapshot.value, partner.accountId, website, new Map());
  return out.ok ? ok(out.value) : w.failed(out);
});

/**
 * The open deals Desk had before the connection, those without a CRM id (the design's one-time step), 10 a call, by
 * customer, each with what the CRM has at its customer's website for its partner type. `after` (a deal's id) asks for
 * those after it; one no longer among them starts from the first. A slow CRM shortens the page, with `more`, never the
 * wait past the deadline. A read: no event. The person's, never an agent's: it asks the CRM with the key.
 */
export const crmEarlierDeals = ownCompanyOnly(async function crmEarlierDeals(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ deals: { dealId: string; matches: CustomerMatches }[]; more: boolean }>> {
  const parsed = earlierInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, after } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.earlier');
  if (!target.ok) return target;
  const w = await writerOf(deps, actor, company);
  if (!w.ok) return w;
  if (!target.entry) return ok({ deals: [], more: false });
  const read = await bookOf(deps, company, target.entry.fileId);
  if (!read.ok) return read;
  const partners = await partnerBookOf(deps, actor, company);
  if (!partners.ok) return partners;
  const book = read.snapshot.value;
  const earlier = book.deals.filter((deal) => deal.status === 'open' && deal.crmId === null)
    .sort((a, b) => a.customer.localeCompare(b.customer) || a.id.localeCompare(b.id));
  const from = after === undefined ? 0 : earlier.findIndex((deal) => deal.id === after) + 1;
  const seen = new Map<string, AtDomain>();
  const deals: { dealId: string; matches: CustomerMatches }[] = [];
  for (const deal of earlier.slice(from, from + CRM_EARLIER_PAGE)) {
    if (pastOf(w.deadline)) break;
    const matches = await matchesAt(w, book, accountOf(partners.book, deal.partnerId)?.id ?? null, deal.customerWebsite, seen);
    if (!matches.ok && pastOf(w.deadline)) break;
    // [builder's call] Any other failure fails the call: a deal shown with no match would invite a second deal there.
    if (!matches.ok) return w.failed(matches);
    deals.push({ dealId: deal.id, matches: matches.value });
  }
  return ok({ deals, more: from + deals.length < earlier.length });
});

/** The open Desk deal an earlier-deal command works on, with its partner type's account and the CRM to write to. */
async function earlierDeal(
  deps: Deps, actor: Actor, company: string, command: CommandName, dealId: string,
): Promise<{ ok: true; w: Writer; fileId: string; book: DealBook; deal: Deal; account: PartnerAccount } | Failure> {
  const target = await dealsEntry(deps, actor, company, command);
  if (!target.ok) return target;
  if (!target.entry) return NOT_FOUND_FILE;
  const w = await writerOf(deps, actor, company);
  if (!w.ok) return w;
  const { fileId } = target.entry;
  const read = await bookOf(deps, company, fileId);
  if (!read.ok) return read;
  const book = read.snapshot.value;
  const deal = book.deals.find((row) => row.id === dealId);
  if (!deal) return GONE;
  if (deal.status !== 'open') return CLOSED;
  const partners = await partnerBookOf(deps, actor, company);
  if (!partners.ok) return partners;
  const account = accountOf(partners.book, deal.partnerId);
  return account ? { ok: true, w, fileId, book, deal, account } : refused('partnerId', COPY.PARTNER_GONE);
}

/** An earlier deal's push, then its CRM id (`crmLink`) with the CRM tab's rows in one write, then that deal read again. */
async function pushEarlier(
  deps: Deps, actor: Actor, company: string, found: Extract<Awaited<ReturnType<typeof earlierDeal>>, { ok: true }>, push: Push,
  command: 'crm.linkDeal' | 'crm.createDeal',
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const { w, fileId, book, deal, account } = found;
  const pushed = await pushDeal(w, book, account, push);
  if (!pushed.ok) return pushed;
  const written = await writeOrUndo(deps, actor, company, fileId, pushed, (of) => [
    { kind: 'crmLink', id: deal.id, crmId: pushed.crmDealId }, ...pushRows(of, pushed, ''),
  ]);
  if (!written.ok) return written;
  await record(deps, actor, command, fileId, [deal.id]);
  return ok({ snapshot: await readBack(deps, actor, company, fileId, w, pushed.crmDealId, written.snapshot) });
}

/**
 * Links an open Desk deal from before the connection to its deal in the CRM (`pushDeal`'s link): then it shows that CRM
 * deal, and what the CRM holds of it comes from there. One CRM deal is never two rows: one on the list already is
 * refused (a conflict). Event: `crm.linkDeal` with the Desk deal's id.
 */
export const crmLinkDeal = ownCompanyOnly(async function crmLinkDeal(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = linkInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, dealId, crmDealId } = parsed.data;
  const found = await earlierDeal(deps, actor, company, 'crm.linkDeal', dealId);
  if (!found.ok) return found;
  const tried = applyDealChange(found.book, { kind: 'crmLink', id: dealId, crmId: crmDealId }, stampOf(deps, actor));
  if (!tried.ok) return fromStore(tried);
  return pushEarlier(deps, actor, company, found, { mode: 'link', crmDealId }, 'crm.linkDeal');
});

/**
 * Creates an open Desk deal from before the connection in the CRM (`pushDeal`'s create): its name (else the
 * customer's), its customer and partner, its value, at the first CRM stage matched to its stage, of the pipeline for new
 * deals where the CRM has pipelines (COPY.CRM_NO_STAGE_FOR when none is). Event: `crm.createDeal` with the Desk deal's id.
 */
export const crmCreateDeal = ownCompanyOnly(async function crmCreateDeal(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = createInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, dealId } = parsed.data;
  const found = await earlierDeal(deps, actor, company, 'crm.createDeal', dealId);
  if (!found.ok) return found;
  const { deal } = found;
  // It shows a CRM deal already, as `crmLink` refuses it.
  if (deal.crmId !== null) return invalid();
  const currency = await currencyOf(deps, actor, company);
  if (!currency.ok) return currency;
  return pushEarlier(deps, actor, company, found, {
    mode: 'create', name: deal.name || deal.customer, customer: { name: deal.customer, website: deal.customerWebsite },
    stage: openStage(deal) ?? 'registered', value: deal.value, currency: currency.currency,
  }, 'crm.createDeal');
});
