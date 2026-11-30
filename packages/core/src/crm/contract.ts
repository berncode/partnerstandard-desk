// The CRM contract: what Desk needs from a connected CRM, in Desk's words, never a CRM's field. One small adapter per
// CRM (Twenty, HubSpot) passes the same suite (contract-suite.ts), and so does the fake CRM in memory (fake.ts).
import type { IsoDate, IsoDateTime } from '../partners/types';

export type CrmKind = 'twenty' | 'hubspot';

export type CrmResult<T> = { ok: true; value: T } | CrmFailure;

export interface CrmFailure {
  ok: false;
  /**
   * auth: the key was refused. forbidden: the key may not do this. unavailable: the CRM didn't answer, or answered with
   * an error of its own. not_found: no such thing. invalid: the CRM refused what was sent. old_version: the CRM is older
   * than Desk supports. address: the address may not be called. conflict: the CRM has this already (Twenty: a company
   * with this website, its trash included; HubSpot: a field with this label).
   */
  error: 'auth' | 'forbidden' | 'unavailable' | 'not_found' | 'invalid' | 'old_version' | 'address' | 'conflict';
  message: string;
  /** With `forbidden`: the right the key lacks, as the CRM names it (for example `crm.objects.owners.read`). */
  right?: string;
  /** With `invalid`: the currency the CRM lacks (HubSpot: one the account doesn't have), as its code. */
  currency?: string;
}

export type CrmError = CrmFailure['error'];

/**
 * What sets a CRM apart, for the commands and the contract suite. partners: how a deal names its partner, by a company
 * (Twenty) or by a choice of a dropdown field (HubSpot); with `choices`, `CrmDeal.partnerCompanyIds` holds the deal's
 * choice value (one at most), `CrmNewDeal.partnerCompanyId` and `setPartner` take one, and `CrmDealAt.partnerName` is
 * the choice's label. trashInChanges: a deal moved to the trash comes back from `changedSince` with `deletedAt`;
 * without it, it never does, and only leaves `partnerDealIds` and `deal`. uniqueWebsites: `createCompany` answers
 * `conflict` for a website taken; without it, never. totalsFreshMs: how long totals read from the CRM stay fresh, in
 * milliseconds; 0 where the CRM adds them up itself and a read is cheap.
 */
export interface CrmTraits {
  partners: 'companies' | 'choices';
  trashInChanges: boolean;
  uniqueWebsites: boolean;
  totalsFreshMs: number;
}

/** One choice of the dropdown field that names a deal's partner. Desk's own carry the Desk account id as their value. */
export interface CrmChoice {
  value: string;
  label: string;
  /** Hidden from the CRM's pickers; a deal may still carry it. */
  hidden: boolean;
}

/** A pipeline of the CRM's deals, each with its own stages. */
export interface CrmPipeline {
  id: string;
  label: string;
  position: number;
  /** The CRM's own pipeline, where it says (HubSpot's Sales Pipeline): the one ticked and for new deals before a match. */
  isDefault?: boolean;
}

/** One stage of the CRM's deals. Desk keeps a match by `value`, which stays when a seller renames the stage. */
export interface CrmStage {
  value: string;
  label: string;
  /** In pipeline order, then the stage's own order. */
  position: number;
  /** The pipeline it is in, for a CRM with pipelines: its `value` is `pipelineStageValue(pipelineId, …)`. */
  pipelineId?: string;
  /** How a deal at this stage stands, where the CRM says (HubSpot: probability 1.0 won, 0.0 lost, else open). */
  outcome?: 'open' | 'won' | 'lost';
}

/** A stage's value in a CRM with pipelines: the pipeline's id, a colon, the stage's id. */
export function pipelineStageValue(pipelineId: string, stageId: string): string {
  return `${pipelineId}:${stageId}`;
}

/** The pipeline of a stage's value: the text before its first colon; null without one (Twenty's stages). */
export function pipelineOf(stageValue: string): string | null {
  const at = stageValue.indexOf(':');
  return at === -1 ? null : stageValue.slice(0, at);
}

export interface CrmCompany {
  id: string;
  name: string;
  /** A bare domain, for example `northwind.example`, or ''. */
  website: string;
}

export interface CrmDeal {
  id: string;
  name: string;
  /** The customer: the company the deal is with. Null: none. */
  company: CrmCompany | null;
  /**
   * The companies the CRM names as the deal's partner: Desk takes a deal with exactly one. For a CRM whose partners are
   * choices, the deal's choice value (one at most).
   */
  partnerCompanyIds: string[];
  /** The stage's value, never its label. */
  stage: string;
  /** When the deal last moved to another stage. Null: not known. */
  stageChangedAt: IsoDateTime | null;
  amount: { value: number; currency: string } | null;
  closeDate: IsoDate | null;
  /** The name of the deal's owner in the CRM; '' when none. */
  ownerName: string;
  updatedAt: IsoDateTime;
  /** Set while the deal is in the CRM's trash. */
  deletedAt: IsoDateTime | null;
}

/** A deal of one company, with the name of its partner (a choice's label, where partners are choices): '' when none. */
export interface CrmDealAt extends CrmDeal {
  partnerName: string;
}

/** What Desk sends to open a deal in the CRM. */
export interface CrmNewDeal {
  name: string;
  companyId: string | null;
  /** The partner company's id, or the choice's value where partners are choices. */
  partnerCompanyId: string;
  stage: string;
  amount: { value: number; currency: string } | null;
}

/**
 * Until when a call may ask the CRM: `until` in milliseconds on `now`'s clock (Date.now when not given). Past it the
 * call asks nothing more, and no request waits past it: the scheduled job, a person's "Read now" and the Settings panel
 * never hang on a slow CRM. Every method but `dealUrl` takes one; without it, a call takes as long as its requests do.
 */
export interface CrmDeadline {
  until: number;
  now?: () => number;
}

/** A place in the CRM's deals, ordered by (`updatedAt`, `id`). */
export interface CrmCursor {
  updatedAt: IsoDateTime;
  id: string;
}

/** What the CRM has of what Desk needs, as `inspect` and `setUp` find it. */
export interface CrmSetup {
  /**
   * The link from a deal to its partner (Twenty: the field Partner, to a company; HubSpot: a dropdown field). theirs: a
   * dropdown labeled Partner that Desk didn't make and doesn't use yet. wrong_type: a field labeled Partner, of a type
   * Desk can't use.
   */
  partnerLink: 'present' | 'missing' | 'wrong_type' | 'theirs';
  stages: CrmStage[];
  /** The CRM has a Lost stage. */
  lostStage: boolean;
  /** The key may change the CRM's data model. Null: not known until a setup is tried. */
  mayChangeModel: boolean | null;
  /** The CRM's pipelines in their order, for a CRM with pipelines. */
  pipelines?: CrmPipeline[];
  /**
   * For a CRM whose partners are choices: the field `partnerLink` speaks of. The one Desk uses (`present`), or the
   * account's own labeled Partner (`theirs`, `wrong_type`); none when `missing`. ours: Desk made it.
   */
  partnerField?: { name: string; label: string; ours: boolean };
}

/**
 * What `totals` adds up. wonStages, openStages: the stages matched to Won, and to the open ones, by `CrmStage.value`
 * (where the CRM has pipelines, only the stages of the pipelines Desk counts). ranges: the periods to add up won deals
 * in, each by its `key`, from and to included. currency: the code of the currency values are added up in.
 */
export interface CrmTotalsQuery {
  wonStages: string[];
  openStages: string[];
  ranges: { key: string; from: IsoDate; to: IsoDate }[];
  today: IsoDate;
  currency: string;
}

/**
 * Deals counted and their amounts added up. value: the amounts in the currency asked (its code in any case).
 * otherCurrency: how many have an amount in another currency, which `value` leaves out. A deal with no amount counts
 * in `deals` only.
 */
export interface CrmTotal {
  deals: number;
  value: number;
  otherCurrency: number;
}

/**
 * The CRM's totals, none in the trash. won: by range key, the deals at a won stage with a close date in the range and
 * not after today. open: the deals at an open stage, whatever their close date. undated: how many deals at a won stage
 * have no close date, or one after today: in no range. A deal at a stage the query names neither way counts nowhere.
 */
export interface CrmTotals {
  won: Record<string, CrmTotal>;
  open: CrmTotal;
  undated: number;
}

/**
 * Which dropdown names a deal's partner, for a CRM whose partners are choices. use: the account's own dropdown, by its
 * internal name; nothing is written. make: a new field with this label and these choices (a dropdown can't be made
 * empty: none is `invalid`; a label another field has is `conflict`).
 */
export type CrmFieldPick = { use: string } | { make: string; choices: CrmChoice[] };

export interface CrmAdapter {
  kind: CrmKind;
  traits: CrmTraits;
  /** The address and the key work; the CRM's version, and `home`: where a person opens this CRM account, if it says. */
  check(deadline?: CrmDeadline): Promise<CrmResult<{ version: string; home?: string }>>;
  inspect(deadline?: CrmDeadline): Promise<CrmResult<CrmSetup>>;
  /**
   * Adds what is wanted and missing; safe to run twice, it never adds a thing a second time. At the `deadline`,
   * `unavailable`, with what it added so far kept: running it again adds the rest. `field`: only for a CRM whose
   * partners are choices, which needs one to add the link (`invalid` without, unless the field Desk uses is there); a
   * CRM without choices ignores it. From then on the adapter uses that field.
   */
  setUp(
    wanted: { partnerLink: boolean; lostStage: boolean; field?: CrmFieldPick }, deadline?: CrmDeadline,
  ): Promise<CrmResult<CrmSetup>>;
  /**
   * The choices of the field Desk uses: present exactly when `traits.partners` is `choices`. Before the field is set
   * up, `not_found`. `put` adds the choices the field lacks (at the end), changes the label and `hidden` of those it has
   * by value, and keeps every other choice as it is and in its place; it writes nothing when nothing differs. Labels stay
   * unique, trimmed and in any case (`sameChoiceLabel`, Ruling 32), hidden choices too: a new choice whose label the
   * field has is left out, and a rename onto a label taken keeps the old one. It answers every choice as written, and
   * whether it wrote (`wrote`: the field's choices changed).
   */
  choices?: {
    list(deadline?: CrmDeadline): Promise<CrmResult<CrmChoice[]>>;
    put(choices: CrmChoice[], deadline?: CrmDeadline): Promise<CrmResult<{ choices: CrmChoice[]; wrote: boolean }>>;
  };
  /**
   * For a CRM that says which currencies a deal may be in (HubSpot: the account's, Ruling 11): whether `currency` is one,
   * asked before anything is written (Ruling 33). Without it, a deal may be in any currency.
   */
  takes?(currency: string, deadline?: CrmDeadline): Promise<CrmResult<boolean>>;
  findCompanies(query: { website: string; name: string }, deadline?: CrmDeadline): Promise<CrmResult<CrmCompany[]>>;
  /**
   * The companies whose name holds every word of `name` (letters and digits; any case, any order), at most 20 of them,
   * ordered by name: the match screen's search (final review, C5). No word: none.
   */
  searchCompanies(name: string, deadline?: CrmDeadline): Promise<CrmResult<CrmCompany[]>>;
  /**
   * Every deal changed after `cursor` (null: from the start), with or without a partner, deleted ones too where
   * `traits.trashInChanges` says so, ordered by (`updatedAt`, `id`), at most `limit`. `next` is where the next page
   * starts; null when nothing is left. At the `deadline` it gives the deals it is sure of so far (fewer, with `next`),
   * each stage date it hasn't read left unknown; with none, `unavailable`. `partnersOnly` (a connection's first walk,
   * final review B-I2): only the deals that name a partner, none in the trash. `caughtUp` (Ruling 31), only on a
   * `partnersOnly` page with nothing left: where the CRM is sure it gave every deal that names a partner, a time with
   * the lowest id the CRM's cursor takes, so a read from it after the walk misses no change made since the call began
   * (one at that time comes after it), and never pages through the old deals the walk passed by.
   */
  changedSince(
    cursor: CrmCursor | null, limit: number, deadline?: CrmDeadline, options?: { partnersOnly?: boolean },
  ): Promise<CrmResult<{ deals: CrmDeal[]; next: CrmCursor | null; caughtUp?: CrmCursor }>>;
  /**
   * One deal by its id, as `changedSince` gives it. Null: the CRM has no such deal, or it is in the trash. At the
   * `deadline`, `unavailable`, or its stage date left unknown.
   */
  deal(id: string, deadline?: CrmDeadline): Promise<CrmResult<CrmDeal | null>>;
  /** The ids of every deal that names a partner, none in the trash. At the `deadline`, `unavailable`: never part of them. */
  partnerDealIds(deadline?: CrmDeadline): Promise<CrmResult<string[]>>;
  /** The company's deals, none in the trash, the last changed first, at most 20. */
  dealsAt(companyId: string, deadline?: CrmDeadline): Promise<CrmResult<CrmDealAt[]>>;
  /**
   * Counts and sums of every deal, with or without a partner, as `CrmTotals` says: a read, nothing of a deal kept but
   * the numbers. Every range of the query has its key in `won`. At the `deadline`, `unavailable`: never part of them.
   */
  totals(query: CrmTotalsQuery, deadline?: CrmDeadline): Promise<CrmResult<CrmTotals>>;
  /** website: a bare domain or ''. `conflict` when the website is taken, where `traits.uniqueWebsites` says so. */
  createCompany(input: { name: string; website: string }, deadline?: CrmDeadline): Promise<CrmResult<CrmCompany>>;
  /** `invalid` with `currency` for an amount in a currency the CRM lacks. */
  createDeal(input: CrmNewDeal, deadline?: CrmDeadline): Promise<CrmResult<CrmDeal>>;
  /** null clears it. `not_found`: no such deal, or it is in the trash. */
  setPartner(dealId: string, partnerCompanyId: string | null, deadline?: CrmDeadline): Promise<CrmResult<CrmDeal>>;
  /**
   * To the CRM's trash. `not_found` when it isn't there (in the trash already, or gone), where the CRM tells: one that
   * keeps its trash out of its changes may answer done instead (HubSpot answers every delete so).
   */
  trashDeal(dealId: string, deadline?: CrmDeadline): Promise<CrmResult<null>>;
  /** Where a person opens the deal in the CRM. */
  dealUrl(id: string): string;
}

/** A deal field the account made itself, for tests of a CRM whose partners are choices: a dropdown, or another type. */
export interface CrmAccountField {
  name: string;
  label: string;
  type: 'select' | 'text';
  /** A dropdown's choices, in order. */
  choices?: CrmChoice[];
}

/**
 * How the contract suite puts data into a CRM: the fake's controls, or a test server's state for a real adapter. Only
 * for tests. A change or a removal moves the deal's `updatedAt` past every time the CRM has given before.
 */
export interface CrmSeeder {
  company(c: CrmCompany): Promise<void>;
  /**
   * Something a deal can name as its partner, by `id`: a company with no website (Twenty), or a choice with the label
   * `name` of the field Desk uses (HubSpot), Desk's own field made first when there is none.
   */
  partner(p: { id: string; name: string }): Promise<void>;
  /** For a CRM whose partners are choices: a field the account has, besides any Desk makes. */
  accountField?(field: CrmAccountField): Promise<void>;
  /**
   * Adds a deal as given, its `updatedAt` too, or replaces the one with its id. (Named apart from `CrmAdapter.deal`, the
   * read of one deal: the fake CRM is both.)
   */
  putDeal(d: CrmDeal): Promise<void>;
  update(id: string, patch: Partial<CrmDeal>): Promise<void>;
  /** trash: the deal comes back from `changedSince` with `deletedAt`. destroy: it never comes back. */
  remove(id: string, mode: 'trash' | 'destroy'): Promise<void>;
}
