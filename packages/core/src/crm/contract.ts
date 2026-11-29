// The CRM contract: what Desk needs from a connected CRM, in Desk's words, never a CRM's field. One small adapter per
// CRM (Twenty first) passes the same suite (contract-suite.ts), and so does the fake CRM in memory (fake.ts).
import type { IsoDate, IsoDateTime } from '../partners/types';

export type CrmKind = 'twenty';

export type CrmResult<T> = { ok: true; value: T } | CrmFailure;

export interface CrmFailure {
  ok: false;
  /**
   * auth: the key was refused. forbidden: the key may not do this. unavailable: the CRM didn't answer, or answered with
   * an error of its own. not_found: no such thing. invalid: the CRM refused what was sent. old_version: the CRM is older
   * than Desk supports. address: the address may not be called.
   */
  error: 'auth' | 'forbidden' | 'unavailable' | 'not_found' | 'invalid' | 'old_version' | 'address';
  message: string;
}

export type CrmError = CrmFailure['error'];

/** One stage of the CRM's deals. Desk keeps a match by `value`, which stays when a seller renames the stage. */
export interface CrmStage {
  value: string;
  label: string;
  position: number;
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
  /** The companies the CRM names as the deal's partner: Desk takes a deal with exactly one. */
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
  /** The link from a deal to its partner company (Twenty: the field Partner). */
  partnerLink: 'present' | 'missing' | 'wrong_type';
  stages: CrmStage[];
  /** The CRM has a Lost stage. */
  lostStage: boolean;
  /** The key may change the CRM's data model. Null: not known until a setup is tried. */
  mayChangeModel: boolean | null;
}

export interface CrmAdapter {
  kind: CrmKind;
  /** The address and the key work; the CRM's version. */
  check(deadline?: CrmDeadline): Promise<CrmResult<{ version: string }>>;
  inspect(deadline?: CrmDeadline): Promise<CrmResult<CrmSetup>>;
  /**
   * Adds what is wanted and missing; safe to run twice, it never adds a thing a second time. At the `deadline`,
   * `unavailable`, with what it added so far kept: running it again adds the rest.
   */
  setUp(wanted: { partnerLink: boolean; lostStage: boolean }, deadline?: CrmDeadline): Promise<CrmResult<CrmSetup>>;
  findCompanies(query: { website: string; name: string }, deadline?: CrmDeadline): Promise<CrmResult<CrmCompany[]>>;
  /**
   * The companies whose name holds every word of `name` (letters and digits; any case, any order), at most 20 of them,
   * ordered by name: the match screen's search (final review, C5). No word: none.
   */
  searchCompanies(name: string, deadline?: CrmDeadline): Promise<CrmResult<CrmCompany[]>>;
  /**
   * Every deal changed after `cursor` (null: from the start), with or without a partner, deleted ones too, ordered by
   * (`updatedAt`, `id`), at most `limit`. `next` is where the next page starts; null when nothing is left. At the
   * `deadline` it gives the deals it is sure of so far (fewer, with `next`), each stage date it hasn't read left unknown;
   * with none, `unavailable`. `partnersOnly` (a connection's first walk, final review B-I2): only the deals that name a
   * partner, none in the trash.
   */
  changedSince(
    cursor: CrmCursor | null, limit: number, deadline?: CrmDeadline, options?: { partnersOnly?: boolean },
  ): Promise<CrmResult<{ deals: CrmDeal[]; next: CrmCursor | null }>>;
  /**
   * One deal by its id, as `changedSince` gives it. Null: the CRM has no such deal, or it is in the trash. At the
   * `deadline`, `unavailable`, or its stage date left unknown.
   */
  deal(id: string, deadline?: CrmDeadline): Promise<CrmResult<CrmDeal | null>>;
  /** The ids of every deal that names a partner, none in the trash. At the `deadline`, `unavailable`: never part of them. */
  partnerDealIds(deadline?: CrmDeadline): Promise<CrmResult<string[]>>;
  /** Where a person opens the deal in the CRM. */
  dealUrl(id: string): string;
}

/**
 * How the contract suite puts data into a CRM: the fake's controls, or a test server's state for a real adapter. Only
 * for tests. A change or a removal moves the deal's `updatedAt` past every time the CRM has given before.
 */
export interface CrmSeeder {
  company(c: CrmCompany): Promise<void>;
  /**
   * Adds a deal as given, its `updatedAt` too, or replaces the one with its id. (Named apart from `CrmAdapter.deal`, the
   * read of one deal: the fake CRM is both.)
   */
  putDeal(d: CrmDeal): Promise<void>;
  update(id: string, patch: Partial<CrmDeal>): Promise<void>;
  /** trash: the deal comes back from `changedSince` with `deletedAt`. destroy: it never comes back. */
  remove(id: string, mode: 'trash' | 'destroy'): Promise<void>;
}
