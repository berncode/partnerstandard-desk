// A company's CRM connection (Connect a CRM, part 1): connect Twenty with its address and a key, or HubSpot with a key
// alone, add what Desk needs there, match its pipelines, stages and partners, pick a deal's partner type, and read its
// partner deals into the Deals file. Our database holds the connection (crm-connections.ts); what the CRM's pipelines,
// stages, companies or choices and deals mean in Desk lives in the Deals file's CRM tab. Of these, only the setup and
// HubSpot's choices (crm-choices.ts) write to the CRM (deals are written there by crm-push.ts). Events and logs carry
// ids only, never a key or a name.
import {
  crmProblemCode, crmProblems, DEAL_STAGES, newId, pipelineMatchOf, pipelineOf, planCrmRead, proposePartner, proposeStageMatch,
  stageMatchOf, type CrmAdapter, type CrmChoice, type CrmCompany, type CrmDeadline, type CrmDeal, type CrmDeskStage,
  type CrmFailure, type CrmFieldPick, type CrmKind, type CrmPipeline, type CrmProblem, type CrmRow, type CrmSetup, type CrmStage,
  type DealBook, type DealBookChange, type IsoDateTime,
} from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import type { Actor } from './actor';
import { bookOf, writePlan, type Written } from './crm-book';
import { choiceCandidates, choiceMatch, deskChoicesOf, partnerStepOf, syncChoices, type PartnerStep } from './crm-choices';
import type { CrmConnection } from './crm-connections';
import {
  connectedOf, CRM_COMMAND_BUDGET_MS, CRM_READ_BUDGET_MS, crmFailed, crmOf, crmStamp, currencyOf, deadlineIn, fromCrm, keyRefused, noCrm,
  NOT_CONNECTED, ownerDayAt, pastOf, type Connected,
} from './crm-shared';
import { dropTotals, forgetTotals, readTotals } from './crm-totals';
import { dealsEntry, partnerBookOf, stampOf } from './deals';
import type { Deps } from './deps';
import { ownCompanyOnly } from './own-company';
import { invalid, NOT_FOUND_FILE, ok, record, type CommandResult, type Failure } from './result';
import { logQuietly, refused } from './shared';

/**
 * Deals read in one call (the rate-limit ruling): with their stage history, one page stays under the 100 requests a
 * minute Twenty allows a key. The job reads one page a tick, "Read now" one; a full page answers `more`.
 */
export const CRM_PAGE = 60;
/** How often the scheduled job reads each connection. */
export const CRM_READ_EVERY_MS = 15 * 60_000;
/** The full pass's rhythm: every partner deal, so a deal removed from the CRM for good leaves the list. */
export const CRM_FULL_EVERY_MS = 24 * 60 * 60_000;

const companyId = z.string().regex(/^co_[0-9a-z]{10}$/);
const crmIdInput = z.string().trim().min(1).max(200);
const crmNameInput = z.string().max(200);
const deskStage = z.enum([...DEAL_STAGES, 'won', 'lost'] as const) satisfies z.ZodType<CrmDeskStage>;
const companyInput = z.object({ companyId }).strict();
const candidatesInput = z.object({ companyId, after: z.string().min(1).max(64).optional() }).strict();
const keyInput = z.string().max(8192);
/** Twenty: its address and a key. HubSpot: a key alone (its address is where its `check` says the account opens). */
const connectInput = z.discriminatedUnion('kind', [
  z.object({ companyId, kind: z.literal('twenty'), baseUrl: z.string().max(2048), key: keyInput }).strict(),
  z.object({ companyId, kind: z.literal('hubspot'), key: keyInput }).strict(),
]);
/** For a CRM whose partners are choices: the account's dropdown by its internal name, or a new field with this label. */
const fieldInput = z.union([
  z.object({ use: z.string().min(1).max(200) }).strict(),
  z.object({ make: z.string().trim().min(1).max(100) }).strict(),
]);
const setUpInput = z.object({ companyId, lostStage: z.boolean(), field: fieldInput.optional() }).strict();
const matchInput = z.object({
  companyId,
  stages: z.array(z.object({ crmValue: crmIdInput, crmLabel: crmNameInput, desk: deskStage }).strict()).max(200),
  partners: z.array(z.object({ crmCompanyId: z.string().trim().max(200), crmName: crmNameInput, accountId: z.string().min(1).max(64) }).strict()).max(5000),
  /** For a CRM with pipelines: the ticked ones, one of them for new deals. None for Twenty. */
  pipelines: z.array(z.object({ crmId: crmIdInput, crmName: crmNameInput, forNew: z.boolean() }).strict()).max(100).optional(),
}).strict();
const pickInput = z.object({ companyId, crmDealId: crmIdInput, partnerId: z.string().min(1).max(64) }).strict();
/**
 * `choices`: update a choice CRM's choices with this read, whether the full pass is due or not (Ruling 4). `totals`: read
 * the CRM's totals after it too, forced (Read now, Ruling E); the full pass reads them without being asked (Ruling 7).
 */
const syncInput = z.object({ companyId, full: z.boolean().optional(), choices: z.boolean().optional(), totals: z.boolean().optional() }).strict();
const searchInput = z.object({ companyId, query: z.string().trim().min(2).max(100) }).strict();

/** The CRM's link for a deal, with this in place of its id: the screens put the id there (Ruling H). */
const DEAL_ID_SLOT = '{id}';

/**
 * Until when a read may ask the CRM, in milliseconds on `now` (Date.now when not given): no call to the CRM starts or
 * waits past it (the adapter's deadline). The job gives its own, which keeps time for the files and the sends after it.
 */
export type CrmBudget = CrmDeadline;
/** A read's budget when the caller gives none, and the one deadline of a command that asks the CRM (crm-shared.ts). */
export { CRM_COMMAND_BUDGET_MS, CRM_READ_BUDGET_MS } from './crm-shared';

/** What Settings and the Deals page show of the connection. The key never: its last four characters only. */
export interface CrmStatus {
  connection: {
    kind: CrmKind; baseUrl: string; keyLast4: string; status: CrmConnection['status']; matched: boolean; lastReadAt: IsoDateTime | null;
    /** Where a deal opens in the CRM, with `{id}` where its CRM id goes. */
    openUrl: string;
  } | null;
  problems: CrmProblem[];
}

/**
 * What the match screen proposes: the CRM's pipelines and stages, each stage matched, and each partner account with its
 * CRM companies, or for the account's own dropdown (HubSpot) with its choices.
 */
export interface CrmCandidates {
  /** What the CRM has now [builder's call: beside Ruling G's three, so the panel knows after a reload whether the setup is done]. */
  setup: CrmSetup;
  /** The CRM's pipelines in their order; none for Twenty. */
  pipelines: CrmPipeline[];
  /** Every stage, of every pipeline. */
  stages: CrmStage[];
  /** By stage value: the saved match, else Desk's proposal; null for a stage a person must match. */
  proposed: Record<string, CrmDeskStage | null>;
  /**
   * How partners are matched: companies (Twenty); choices (the account's own dropdown: every account at once, a choice
   * each, or a new one, `proposal` null); none (Desk's own field, or none set up yet: no step, `partners` empty).
   */
  partnerStep: PartnerStep;
  /** With `choices`: the account's own choices, Desk's left out, in their order. Else none. */
  choices: CrmChoice[];
  /** A choice is a company here with its value as the id, its label as the name, and no website. */
  partners: { accountId: string; company: string; website: string; proposal: CrmCompany | null; candidates: CrmCompany[] }[];
  /**
   * What is saved, as the panel prefills it when the match is changed: stage value to Desk stage, account id to CRM
   * company id (or choice value), the ticked pipelines and the one for new deals. Empty before a match, but the
   * pipelines: until they are matched, the CRM's own (`isDefault`), else the first, ticked and for new deals (Ruling 29).
   */
  current: { stages: Record<string, CrmDeskStage>; partners: Record<string, string>; pipelines: { ticked: string[]; forNew: string | null } };
  /** More accounts after the last of `partners`: ask again with `after` its account id. */
  more: boolean;
}

/** Partner accounts looked up in the CRM per call: about two searches each, well under Twenty's 100 requests a minute. */
export const CRM_CANDIDATES_PAGE = 40;
/**
 * CRM deals the full pass asks about one by one, at most, when it no longer lists them with a partner (final review,
 * A1): those the CRM no longer has leave for good, the others keep their Desk-only fields for their return. [builder's
 * call] 20 a day, a day's turn each: one request each, beside the page and its history calls, under the 100 a minute
 * Twenty allows. Costs if wrong: a kept row of a deal deleted for good stays a few days longer.
 */
export const CRM_GONE_CHECKS = 20;
/** What a match's first read brought (final review, C6): deals from the CRM now on the list, and problem rows. */
export interface CrmFirstRead {
  deals: number;
  problems: number;
}

/**
 * The connect form's answer: at the field the person must change, the key or the address. HubSpot has no address to
 * type: every failure is at its key.
 */
function atField(failure: CrmFailure, kind: CrmKind): Failure {
  const out = fromCrm(failure, kind);
  const key = kind === 'hubspot' || failure.error === 'auth' || failure.error === 'forbidden';
  return { ...out, fieldErrors: { [key ? 'key' : 'baseUrl']: out.message } };
}

/** A pasted key, trimmed: printable ASCII only, which a request's header can carry; null for anything else or nothing. */
function cleanKey(key: string): string | null {
  const trimmed = key.trim();
  return /^[\x21-\x7e]+$/.test(trimmed) ? trimmed : null;
}

/**
 * The typed address as Desk keeps it: http or https, with no user name, query or fragment; its host in lower case, no
 * slash at the end. Null for anything else. Whether it is public and https is the adapter's check, at every call.
 */
function cleanAddress(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** The Deals file as it is now, and one write of a plan (crm-book.ts, Ruling 24). */
export { bookOf, writePlan, type Written } from './crm-book';

/** The company's currency (crm-shared.ts), and the stamp of what a read writes. */
export { crmStamp, currencyOf } from './crm-shared';

/**
 * What a read plans with, beside the Deals file: the Partners file's rows, a row active when it is not at Exit and not
 * marked exited (Ruling I), and the company's currency.
 */
export async function readContext(deps: Deps, actor: Actor, company: string): Promise<
  { ok: true; partners: { id: string; accountId: string; active: boolean }[]; currency: string } | Failure
> {
  const book = await partnerBookOf(deps, actor, company);
  if (!book.ok) return book;
  const currency = await currencyOf(deps, actor, company);
  if (!currency.ok) return currency;
  const partners = book.book.partners.map((p) => ({ id: p.id, accountId: p.accountId, active: p.stage !== 'exit' && p.exitedDate === null }));
  return { ok: true, partners, currency: currency.currency };
}

/** full: the read made the full pass (the CRM listed every partner deal). */
type ReadOutcome = { changed: number; more: boolean; snapshot: Snapshot<DealBook> | null; full: boolean };

/**
 * How long a CRM's list of partner deals (`partnerDealIds`) may leave out a deal changed just now: HubSpot's search
 * shows a change 4 to 6 seconds late (Task 3's live check), so a deal Desk created or linked seconds before a full pass
 * may be missing from it; its changes come after SETTLE_MS, 60 seconds (Ruling 2). Twenty's list is a plain query.
 */
const LIST_LAG_MS: Record<CrmKind, number> = { twenty: 0, hubspot: 60_000 };

/**
 * The CRM deals of the Deals file a full pass counts as listed though the CRM's list may not show them yet: those whose
 * row Desk wrote within the CRM's list lag before the read (`LIST_LAG_MS`). [builder's call] Any write of the row counts,
 * a person's or a read's. Costs if wrong: a deal removed for good in the CRM within a minute after Desk wrote it stays
 * a day longer, to the next full pass. [builder's call] A row dated up to the lag ahead counts too (another server's
 * clock a little ahead); one dated further ahead (a hand edit, a clock far off) never does, so it can't stay for good
 * (fix wave S6). Costs if wrong: none known.
 */
function settling(book: DealBook, at: IsoDateTime, kind: CrmKind): string[] {
  const lag = LIST_LAG_MS[kind];
  if (lag === 0) return [];
  const now = Date.parse(at);
  return book.deals.flatMap((deal) => {
    const written = deal.updatedAt === null ? Number.NaN : Date.parse(deal.updatedAt);
    return deal.crmId !== null && Math.abs(now - written) < lag ? [deal.crmId] : [];
  });
}

/**
 * One read: for a CRM whose partners are choices, first Desk's choices there (`syncChoices`) when asked (`choices`,
 * Read now: Ruling 4) or with the full pass, not when the caller put them already ('done': a match); then
 * one page of the deals changed since the connection's cursor, the full pass when it is due (`full`, or the last one
 * 24 hours ago or never), planned with the files as they are now and written in one go when it changes anything. The
 * cursor moves to where the CRM says the next page starts, else past the last deal read, else stays; at the end of the
 * first walk, to where the CRM says it was sure when that is later (`caughtUp`, Ruling 31); the read is dated
 * when it began (the job's start), so a 15-minute schedule doesn't slip. A refused key marks the connection and writes
 * nothing, a choice update's too (Ruling 5); a choice update that fails otherwise leaves the read to go on, and the
 * next update tries again; a CRM that doesn't answer the read changes nothing, and the next read tries again.
 */
async function readCrm(
  deps: Deps, actor: Actor, company: string, entry: { fileId: string } | null, connected: Connected,
  options: { full?: boolean; budget?: CrmBudget | undefined; choices?: 'now' | 'done' },
): Promise<CommandResult<ReadOutcome>> {
  const { connection, crm, name } = connected;
  const at = deps.clock();
  const deadline = options.budget ?? deadlineIn(deps, CRM_READ_BUDGET_MS);
  const late = () => pastOf(deadline);
  if (late()) return ok({ changed: 0, more: true, snapshot: null, full: false });
  const fullDue = options.full === true || connection.lastFullAt === null || Date.parse(at) - Date.parse(connection.lastFullAt) >= CRM_FULL_EVERY_MS;

  if (crm.choices !== undefined && options.choices !== 'done' && (options.choices === 'now' || fullDue)) {
    const synced = await syncChoices(deps, actor, company, entry, connected, deadline);
    if (!synced.ok && synced.keyRefused) return keyRefused(name);
    // [builder's call] Another failure is logged, ids and its code only, so one that fails every day is seen. Costs if wrong: none known.
    if (!synced.ok) logQuietly(deps, 'crm_choices_failed', { connectionId: connection.id, error: synced.error });
    // [builder's call] An update that took the whole budget leaves the page for the next read, as a read past its budget
    // does; the full pass stays due, so the job's next read updates them again. Costs if wrong: none known.
    if (late()) return ok({ changed: 0, more: true, snapshot: null, full: false });
  }

  // Until the first walk is done, only the deals that name a partner (final review, B-I2): a CRM's old deals without one
  // never stand between a new partner deal and the list. After it, every change from the cursor.
  const walking = connection.walkedAt === null;
  const page = walking
    ? await crm.changedSince(connection.cursor, CRM_PAGE, deadline, { partnersOnly: true })
    : await crm.changedSince(connection.cursor, CRM_PAGE, deadline);
  if (!page.ok) return crmFailed(deps, connection, page);
  const { deals, next } = page.value;

  let listed: string[] | undefined;
  // [builder's call] The full pass waits when the budget is spent (`more`), or when the CRM couldn't give the list (the
  // full pass stays due, so the next read tries again); the page read is written all the same. A refused key fails the
  // read. Costs if wrong: a deal removed for good stays a read longer.
  let fullLeft = false;
  if (fullDue) {
    if (late()) {
      fullLeft = true;
    } else {
      const ids = await crm.partnerDealIds(deadline);
      if (ids.ok) listed = ids.value;
      else if (ids.error === 'auth' || ids.error === 'old_version' || ids.error === 'address') return crmFailed(deps, connection, ids);
    }
  }

  // On the full pass, from the Deals file as it is now: of the deals the CRM no longer lists, those it says it no longer
  // has (A1); then those with a close date problem, read again by their id (final wave F3).
  let gone: string[] = [];
  let dated: CrmDeal[] = [];
  if (listed !== undefined && entry !== null) {
    const held = await bookOf(deps, company, entry.fileId);
    if (held.ok) {
      const pageIds = new Set(deals.map((d) => d.id));
      gone = await goneOf(held.snapshot.value, connected, new Set([...listed, ...pageIds]), at, deadline);
      dated = await datedOf(held.snapshot.value, connected, new Set(listed), pageIds, at, deadline);
    }
  }

  let written: Written | null = null;
  // Nothing read and no full pass: the files aren't read at all, which keeps a quiet tick off Google's limits.
  if (deals.length > 0 || listed !== undefined) {
    const context = await readContext(deps, actor, company);
    if (!context.ok) return context;
    const today = await ownerDayAt(deps, actor, at);
    // The deals read again by their id are planned as the page's, as a pick's is: after the page, so never in its place.
    const plan = (book: DealBook) => planCrmRead({
      book, deals: [...deals, ...dated], partners: context.partners, currency: context.currency, today, newId,
      ...(listed !== undefined ? { allPartnerDealIds: [...listed, ...settling(book, at, crm.kind)], goneDealIds: gone } : {}),
    });
    const out = await writePlan(deps, actor, company, entry, plan, crmStamp(at, name));
    if (!out.ok) return out;
    written = out;
    if (out.wrote && out.fileId !== null) await record(deps, actor, 'crm.sync', out.fileId, out.dealIds);
  }

  const last = deals.at(-1);
  const read = next ?? (last ? { updatedAt: last.updatedAt, id: last.id } : connection.cursor);
  // The walk is done when its page says nothing is left; then the cursor moves on to where the CRM was sure (Ruling 31),
  // when that is later than the last deal read, so later reads never page through the old deals the walk passed by.
  const caughtUp = walking && next === null ? page.value.caughtUp : undefined;
  const cursor = caughtUp !== undefined && (read === null || Date.parse(caughtUp.updatedAt) > Date.parse(read.updatedAt)) ? caughtUp : read;
  await deps.crmConnections.markRead(connection.id, { cursor, at, full: listed !== undefined, ...(walking && next === null ? { walked: true } : {}) });
  return ok({
    changed: written?.dealIds.length ?? 0, more: next !== null || deals.length >= CRM_PAGE || fullLeft, snapshot: written?.snapshot ?? null,
    full: listed !== undefined,
  });
}

/** The day's share of `ids` to ask the CRM about one by one: at most CRM_GONE_CHECKS, starting that many further on each day. */
function turnOf(ids: readonly string[], at: IsoDateTime): string[] {
  if (ids.length === 0) return [];
  const day = Math.floor(Date.parse(at) / CRM_FULL_EVERY_MS);
  const start = (day * CRM_GONE_CHECKS) % ids.length;
  return [...ids.slice(start), ...ids.slice(0, start)].slice(0, CRM_GONE_CHECKS);
}

/**
 * On the full pass, the CRM deals of the Deals file it doesn't list (`listed`: those it does, and the page just read;
 * and those Desk wrote too recently for the CRM's list, `settling`), each with a Desk row, or a kept, made or problem
 * row, that the CRM says it no longer has (in the trash, or deleted for good): asked one by one with `deal`, at most
 * CRM_GONE_CHECKS, the next share each day (the day's turn starts CRM_GONE_CHECKS further on), within the read's
 * deadline. Best effort: a failure or the deadline ends the asking, and a deal not asked about counts as there.
 */
async function goneOf(book: DealBook, connected: Connected, listed: Set<string>, at: IsoDateTime, deadline: CrmDeadline): Promise<string[]> {
  const recent = new Set(settling(book, at, connected.crm.kind));
  const ids = [...new Set([
    ...book.deals.flatMap((deal) => (deal.crmId === null ? [] : [deal.crmId])),
    ...book.crm.filter((row) => row.kind === 'kept' || row.kind === 'made' || row.kind === 'problem').map((row) => row.crmId),
  ])].filter((id) => !listed.has(id) && !recent.has(id));
  const gone: string[] = [];
  for (const id of turnOf(ids, at)) {
    if (pastOf(deadline)) break;
    const found = await connected.crm.deal(id, deadline);
    if (!found.ok) break;
    if (found.value === null) gone.push(id);
  }
  return gone;
}

/**
 * On the full pass, the CRM deals with a close date problem (won with no close date, or a later one) that the CRM still
 * lists (`listed`) and the page didn't read (`read`), each read again by its id (final wave F3, Ruling Y): when its later
 * date has come, nothing changed in the CRM, so no change read brings it, and only a read clears the problem and dates
 * it as the CRM does. As `goneOf`: at most CRM_GONE_CHECKS, the next share each day, within the read's deadline; best
 * effort, a failure or the deadline ends the asking.
 */
async function datedOf(
  book: DealBook, connected: Connected, listed: Set<string>, read: Set<string>, at: IsoDateTime, deadline: CrmDeadline,
): Promise<CrmDeal[]> {
  const code = crmProblemCode('close_date');
  const ids = [...new Set(book.crm.filter((row) => row.kind === 'problem' && row.desk === code).map((row) => row.crmId))]
    .filter((id) => listed.has(id) && !read.has(id));
  const found: CrmDeal[] = [];
  for (const id of turnOf(ids, at)) {
    if (pastOf(deadline)) break;
    const deal = await connected.crm.deal(id, deadline);
    if (!deal.ok) break;
    if (deal.value !== null) found.push(deal.value);
  }
  return found;
}

/**
 * The connection's state, for Settings and the Deals page: none before one; else its address, the key's last four
 * characters, whether it waits for a new key, whether it is matched, when it was last read, where a deal opens in the
 * CRM, and the problems of the last reads. A read: no event. An agent may read it too.
 */
export const crmStatus = ownCompanyOnly(async function crmStatus(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<CrmStatus>> {
  const parsed = companyInput.safeParse(input);
  if (!parsed.success) return invalid();
  const company = parsed.data.companyId;
  const target = await dealsEntry(deps, actor, company, 'crm.status');
  if (!target.ok) return target;
  const connection = await deps.crmConnections.forCompany(company);
  if (!connection || connection.userId !== actor.userId) return ok({ connection: null, problems: [] });
  const book = await bookOf(deps, company, target.entry?.fileId ?? null);
  if (!book.ok) return book;
  // A link needs no key: the adapter is made with none and never called.
  const linker = crmOf(deps, connection, '');
  if (linker === null) return noCrm(connection.kind);
  const openUrl = linker.dealUrl(DEAL_ID_SLOT).replace(encodeURIComponent(DEAL_ID_SLOT), DEAL_ID_SLOT);
  return ok({
    connection: {
      kind: connection.kind, baseUrl: connection.baseUrl, keyLast4: connection.keyLast4, status: connection.status,
      matched: connection.matchedAt !== null, lastReadAt: connection.lastReadAt, openUrl,
    },
    problems: crmProblems(book.snapshot.value),
  });
});

/**
 * Connects the company's CRM: the key trimmed and checked for what a header can carry, the address for its form, then
 * the CRM itself (`check`, `inspect`: the address is public https on hosted, the key works, the version is new enough).
 * Only then is the connection saved: a key the CRM refused is never kept. At the address of the company's connection
 * (the same address once cleaned: scheme, host and path), only its key changes, and its match, cursor and times stay,
 * so a renewed key reads on where the old one stopped (final review, B-C1); another address replaces it with a new
 * one, refused while the Deals file holds deals from the CRM at the old address (ruling F1). It is kept on the files' owner (the workspace on a company server), never on the admin who connects, so removing
 * that admin's account leaves it. HubSpot is connected with a key alone: its `check` says where the account opens (its
 * `home`), which is the connection's address, so the same HubSpot account is the same address (a new key keeps the
 * match, cursor and field) and another account is another address; every failure is at the key. Answers what the CRM
 * has, for the preview, and whether the connection is matched; for HubSpot also its `home` (the connection's address,
 * which nobody typed), for Settings' summary with no second read (fix wave F8). Records `crm.connect` with the
 * connection's id.
 */
export const crmConnect = ownCompanyOnly(async function crmConnect(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ setup: CrmSetup; matched: boolean; home?: string }>> {
  const parsed = connectInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, kind } = parsed.data;
  const name = CRM_NAMES[kind];
  const target = await dealsEntry(deps, actor, company, 'crm.connect');
  if (!target.ok) return target;
  const key = cleanKey(parsed.data.key);
  if (key === null) return refused('key', COPY.CRM_KEY_REFUSED(name));
  const existing = await deps.crmConnections.forCompany(company);
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  const reached = parsed.data.kind === 'twenty'
    ? await reachTwenty(deps, company, target.entry, existing, parsed.data.baseUrl, key, deadline)
    : await reachHubSpot(deps, actor, company, target.entry, existing, key, deadline);
  if (!reached.ok) return reached;
  const { crm, baseUrl } = reached;
  const setup = await crm.inspect(deadline);
  if (!setup.ok) return atField(setup, kind);
  const same = existing !== null && existing.userId === actor.userId && existing.kind === kind && existing.baseUrl === baseUrl;
  const kept = same ? await deps.crmConnections.replaceKey(existing.id, key) : null;
  const connection = kept ?? await deps.crmConnections.save({ userId: actor.userId, companyId: company, kind, baseUrl, key });
  await record(deps, actor, 'crm.connect', '', [connection.id]);
  return ok({ setup: setup.value, matched: connection.matchedAt !== null, ...(kind === 'hubspot' ? { home: connection.baseUrl } : {}) });
});

type Reached = { ok: true; crm: CrmAdapter; baseUrl: string };

/**
 * Another CRM, or another address of it, while the Deals file holds deals from the connection's (ruling F1): refused at
 * `field`, since the new CRM's first full pass would take those deals off the list, won and lost ones too, and its gone
 * checks would remove them for good with their Desk-only fields and their registrations' links. Null: nothing holds it.
 * Deals from HubSpot name its account by where it opens: no address is typed for it (Ruling 25).
 */
async function heldBy(
  deps: Deps, company: string, entry: { fileId: string } | null, existing: CrmConnection, field: 'baseUrl' | 'key',
): Promise<Failure | null> {
  const book = await bookOf(deps, company, entry?.fileId ?? null);
  if (!book.ok) return book;
  if (!book.snapshot.value.deals.some((deal) => deal.crmId !== null)) return null;
  const message = existing.kind === 'hubspot'
    ? COPY.HUBSPOT_OTHER_ACCOUNT(existing.baseUrl)
    : COPY.CRM_OTHER_ADDRESS(CRM_NAMES[existing.kind], existing.baseUrl);
  return refused(field, message);
}

/** Twenty at the address typed, its key checked; another address held by deals is refused before Twenty is asked. */
async function reachTwenty(
  deps: Deps, company: string, entry: { fileId: string } | null, existing: CrmConnection | null, typed: string, key: string, deadline: CrmDeadline,
): Promise<Reached | Failure> {
  const baseUrl = cleanAddress(typed);
  if (baseUrl === null) return refused('baseUrl', COPY.CRM_ADDRESS);
  if (existing !== null && (existing.kind !== 'twenty' || existing.baseUrl !== baseUrl)) {
    const held = await heldBy(deps, company, entry, existing, 'baseUrl');
    if (held) return held;
  }
  const crm = crmOf(deps, { kind: 'twenty', baseUrl }, key);
  if (crm === null) return noCrm('twenty');
  const checked = await crm.check(deadline);
  return checked.ok ? { ok: true, crm, baseUrl } : atField(checked, 'twenty');
}

/**
 * HubSpot, its key checked: the account's home is the connection's address. Another CRM held by deals is refused before
 * HubSpot is asked; another HubSpot account once its home is known. A new key for the same account inspects the field
 * Desk uses there; any other the field Desk would make.
 */
async function reachHubSpot(
  deps: Deps, actor: Actor, company: string, entry: { fileId: string } | null, existing: CrmConnection | null, key: string, deadline: CrmDeadline,
): Promise<Reached | Failure> {
  if (existing !== null && existing.kind !== 'hubspot') {
    const held = await heldBy(deps, company, entry, existing, 'key');
    if (held) return held;
  }
  const crm = crmOf(deps, { kind: 'hubspot', baseUrl: '', partnerField: null }, key);
  if (crm === null) return noCrm('hubspot');
  const checked = await crm.check(deadline);
  if (!checked.ok) return atField(checked, 'hubspot');
  const home = cleanAddress(checked.value.home ?? '');
  if (home === null) return atField({ ok: false, error: 'unavailable', message: '' }, 'hubspot');
  if (existing !== null && existing.kind === 'hubspot' && existing.baseUrl !== home) {
    const held = await heldBy(deps, company, entry, existing, 'key');
    if (held) return held;
  }
  const same = existing !== null && existing.userId === actor.userId && existing.kind === 'hubspot' && existing.baseUrl === home;
  const inUse = same && existing.partnerField !== null ? crmOf(deps, existing, key) : null;
  return { ok: true, crm: inUse ?? crm, baseUrl: home };
}

/**
 * Disconnects the company's CRM (part 2, point 9): Desk stops reading it and empties the key, and keeps the connection's
 * id, match and cursor, so connecting again at the same address restores every link. Everything in the CRM stays as it
 * is, the field Partner too, and the deals stay on the list with their last values, changed in Desk again. The CRM's
 * totals leave the Deals file (`forgetTotals`, best effort). A person's only, never an agent's. Not found without the
 * actor's own connection; already off, nothing more to do and no event. Records `crm.disconnect` with the connection's
 * id, as before the totals.
 */
export const crmDisconnect = ownCompanyOnly(async function crmDisconnect(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<null>> {
  const parsed = companyInput.safeParse(input);
  if (!parsed.success) return invalid();
  const company = parsed.data.companyId;
  const target = await dealsEntry(deps, actor, company, 'crm.disconnect');
  if (!target.ok) return target;
  const connection = await deps.crmConnections.forCompany(company);
  if (!connection || connection.userId !== actor.userId) return NOT_CONNECTED;
  if (connection.status === 'off') return ok(null);
  await deps.crmConnections.disconnect(connection.id);
  // The CRM's totals go with it (the design's "Disconnect removes them"), after the key, in the totals' lock (crm-totals.ts).
  await forgetTotals(deps, actor, company, target.entry, connection.id);
  await record(deps, actor, 'crm.disconnect', '', [connection.id]);
  return ok(null);
});

/**
 * Adds what Desk needs to the CRM: the partner link (Twenty: the field Partner) and, only when asked, the stage Lost.
 * Safe to run again. A key that may not change the CRM's data model answers `forbidden`, so the screen shows the steps
 * to do by hand; one that lacks a right the CRM names says which, at `field`. For a CRM whose partners are choices,
 * `field` picks the dropdown: the account's own (`use`), or a new one with this label (`make`), made with a choice for
 * each partner company (core's planChoices; none, and HubSpot can't make a dropdown, so it is refused before HubSpot is
 * asked; a label another field has, refused at `field`); `use` takes only the dropdown the CRM's inspect names (the one
 * in use, or the account's own labeled Partner), never another, refused at `field` (Ruling 34); without one, it needs
 * the field Desk uses to be there. The field it sets up is kept on the connection (Ruling 1). Twenty ignores `field`.
 * Records `crm.setUp` with the connection's id.
 */
export const crmSetUp = ownCompanyOnly(async function crmSetUp(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ setup: CrmSetup }>> {
  const parsed = setUpInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, lostStage, field } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.setUp');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  const { connection, crm, name } = connected;
  const choices = crm.traits.partners === 'choices';
  let pick: CrmFieldPick | undefined;
  if (choices && field !== undefined) {
    if ('use' in field) {
      pick = { use: field.use };
    } else {
      const desks = await deskChoicesOf(deps, actor, company, target.entry);
      if (!desks.ok) return desks;
      if (desks.choices.length === 0) return refused('field', COPY.HUBSPOT_NO_PARTNERS(field.make));
      pick = { make: field.make, choices: desks.choices };
    }
  }
  const out = await crm.setUp({ partnerLink: true, lostStage, ...(pick === undefined ? {} : { field: pick }) }, deadlineIn(deps, CRM_COMMAND_BUDGET_MS));
  if (!out.ok) {
    if (out.error === 'forbidden' && out.right !== undefined) {
      const message = COPY.HUBSPOT_RIGHT_MISSING(out.right);
      return { ok: false, error: 'forbidden', message, fieldErrors: { field: message } };
    }
    if (out.error === 'forbidden') return { ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED(name) };
    if (out.error === 'conflict' && pick !== undefined && 'make' in pick) return refused('field', COPY.HUBSPOT_FIELD_NAME_TAKEN(pick.make));
    // A dropdown the CRM didn't name (its own, or another of the account's): refused at the field (Ruling 34).
    if (out.error === 'invalid' && pick !== undefined && 'use' in pick) return refused('field', COPY.FIX_FIELDS);
    // No field picked and none in use: the screen sends one.
    if (out.error === 'invalid' && choices) return invalid();
    return crmFailed(deps, connection, out);
  }
  const partnerField = out.value.partnerLink === 'present' ? out.value.partnerField?.name : undefined;
  if (partnerField !== undefined && partnerField !== connection.partnerField) await deps.crmConnections.setPartnerField(connection.id, partnerField);
  await record(deps, actor, 'crm.setUp', '', [connection.id]);
  return ok({ setup: out.value });
});

/**
 * What the match screen proposes (Ruling G): the CRM's stages as it has them now, each with its saved match or Desk's
 * proposal, and for partner accounts the CRM companies with their website or name, with the saved match or Desk's
 * proposal. At most 40 accounts a call, those with no match yet first, each group in the Partners file's order; `more`
 * says there are others, `after` (an account id) asks for those after it. The person's, never an agent's; a read, so no
 * event. One search per account, one after another, and one that fails gives that account no candidates [builder's
 * call]: the person can still pick on the next try. [builder's call] An `after` no longer among the accounts starts
 * from the first. Costs if wrong: the screen sees some accounts twice and keeps one of each. HubSpot: its pipelines
 * too, and partners by the step its field asks for (`partnerStep`): with the account's own dropdown, every account at
 * once against its choices (one list, no search, `after` not needed); with Desk's own field, none.
 */
export const crmCandidates = ownCompanyOnly(async function crmCandidates(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<CrmCandidates>> {
  const parsed = candidatesInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, after } = parsed.data;
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  const target = await dealsEntry(deps, actor, company, 'crm.candidates');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  const partners = await partnerBookOf(deps, actor, company);
  if (!partners.ok) return partners;
  const book = await bookOf(deps, company, target.entry?.fileId ?? null);
  if (!book.ok) return book;
  const inspected = await connected.crm.inspect(deadline);
  if (!inspected.ok) return crmFailed(deps, connected.connection, inspected);

  const { stages } = inspected.value;
  const pipelines = inspected.value.pipelines ?? [];
  const savedStages = stageMatchOf(book.snapshot.value);
  const proposals = proposeStageMatch(stages);
  const proposed = Object.fromEntries(stages.map((stage) => [stage.value, savedStages.get(stage.value) ?? proposals[stage.value] ?? null]));

  // How partners are matched here (`partnerStepOf`).
  const partnerStep = partnerStepOf(connected.crm, inspected.value);
  // The saved partner match, by account: the CRM company a person picked, as the CRM tab names it. Matched by company
  // (Twenty), a row of Desk's own choice (its CRM id the account's id, from an earlier HubSpot) names no company: left
  // out, so it is never proposed as one (fix wave F4).
  const savedPartners = new Map<string, CrmCompany>();
  for (const row of book.snapshot.value.crm) {
    if (row.kind !== 'partner' || row.desk === '' || savedPartners.has(row.desk)) continue;
    if (partnerStep === 'companies' && row.crmId === row.desk) continue;
    savedPartners.set(row.desk, { id: row.crmId, name: row.crmName, website: '' });
  }
  const withTypes = new Set(partners.book.partners.map((p) => p.accountId));
  const accounts = partners.book.accounts.filter((a) => withTypes.has(a.id));
  const ordered = [...accounts.filter((a) => !savedPartners.has(a.id)), ...accounts.filter((a) => savedPartners.has(a.id))];
  const current = {
    stages: Object.fromEntries(stages.flatMap((stage) => (savedStages.has(stage.value) ? [[stage.value, savedStages.get(stage.value)!]] : []))),
    partners: Object.fromEntries([...savedPartners].map(([accountId, crmCompany]) => [accountId, crmCompany.id])),
    pipelines: pipelinesNow(book.snapshot.value, pipelines),
  };
  const answer = { setup: inspected.value, pipelines, stages, proposed, current };

  // A choice CRM: every account at once, no search (its own dropdown), or no partner step at all (Desk's own field).
  if (partnerStep === 'none') return ok({ ...answer, partnerStep, choices: [], partners: [], more: false });
  if (partnerStep === 'choices') {
    const found = await choiceCandidates(deps, connected, book.snapshot.value, partners.book.accounts, ordered, savedPartners, deadline);
    return found.ok ? ok({ ...answer, partnerStep, choices: found.choices, partners: found.partners, more: false }) : found;
  }

  const from = after === undefined ? 0 : ordered.findIndex((a) => a.id === after) + 1;
  const page = ordered.slice(from, from + CRM_CANDIDATES_PAGE);
  const list: CrmCandidates['partners'] = [];
  // A slow CRM shortens the page, never the wait past the deadline. An account whose search the deadline cut is left for
  // the next call, with `more`: none is answered without its search.
  for (const account of page) {
    if (pastOf(deadline)) break;
    const found = await connected.crm.findCompanies({ website: account.website, name: account.company }, deadline);
    if (!found.ok && found.error === 'auth') return crmFailed(deps, connected.connection, found);
    if (!found.ok && pastOf(deadline)) break;
    const candidates = found.ok ? found.value : [];
    const saved = savedPartners.get(account.id);
    const proposal = saved ? candidates.find((c) => c.id === saved.id) ?? saved : proposePartner(account, candidates);
    list.push({ accountId: account.id, company: account.company, website: account.website, proposal, candidates });
  }
  return ok({ ...answer, partnerStep, choices: [], partners: list, more: from + list.length < ordered.length });
});

/**
 * The ticked pipelines and the one for new deals, as saved, of those the CRM has now, in its order; before a pipeline
 * match (no `pipeline` row), Desk's proposal (Ruling 29, the spec's): the CRM's own pipeline (`isDefault`, HubSpot's
 * Sales Pipeline), else the first by position, ticked and for new deals.
 */
function pipelinesNow(book: DealBook, pipelines: CrmPipeline[]): CrmCandidates['current']['pipelines'] {
  const ids = pipelines.map((pipeline) => pipeline.id);
  const saved = pipelineMatchOf(book);
  if (saved.ticked.size === 0) {
    const first = pipelines.find((pipeline) => pipeline.isDefault === true) ?? [...pipelines].sort((a, b) => a.position - b.position)[0];
    return first === undefined ? { ticked: [], forNew: null } : { ticked: [first.id], forNew: first.id };
  }
  return { ticked: ids.filter((id) => saved.ticked.has(id)), forNew: saved.forNew !== null && ids.includes(saved.forNew) ? saved.forNew : null };
}

/**
 * The match screen's search for a CRM company by name (final review, C5), for a partner whose company has another
 * website and another name there: at most 20, by name, every word of `query` (2 to 100 characters) in the name. The
 * person's, never an agent's; a read, so no event. One deadline of 40 seconds.
 */
export const crmSearchCompanies = ownCompanyOnly(async function crmSearchCompanies(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ companies: CrmCompany[] }>> {
  const parsed = searchInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, query } = parsed.data;
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  const target = await dealsEntry(deps, actor, company, 'crm.searchCompanies');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  const found = await connected.crm.searchCompanies(query, deadline);
  if (!found.ok) return crmFailed(deps, connected.connection, found);
  return ok({ companies: found.value.slice(0, 20) });
});

/**
 * The CRM tab rows of `kind` in place of the old ones: each takes the id of the old row of its kind and CRM id, a row
 * that says the same is left as it is, and the old rows left over go.
 */
function replaceRows(book: DealBook, kind: CrmRow['kind'], rows: Omit<CrmRow, 'id' | 'kind' | 'updatedAt' | 'updatedBy'>[]): DealBookChange[] {
  const old = book.crm.filter((row) => row.kind === kind);
  const kept = new Set<string>();
  const puts: DealBookChange[] = [];
  for (const row of rows) {
    const reuse = old.find((o) => o.crmId === row.crmId && !kept.has(o.id));
    if (reuse) kept.add(reuse.id);
    if (reuse?.crmName === row.crmName && reuse.desk === row.desk) continue;
    puts.push({ kind: 'crmPut', row: { ...row, id: reuse?.id ?? newId('crmRow'), kind } });
  }
  return [...old.filter((row) => !kept.has(row.id)).map((row): DealBookChange => ({ kind: 'crmDrop', id: row.id })), ...puts];
}

/**
 * The `pipeline` rows of a match, in the CRM's order, each with its label as the CRM has it now: `new` for the one new
 * deals go to, `partners` for the others ticked. A CRM with pipelines needs at least one, exactly one for new deals, each
 * one it has; one without takes none (Twenty: no rows).
 */
function pipelineRowsOf(
  setup: CrmSetup, wanted: { crmId: string; forNew: boolean }[],
): { ok: true; rows: Omit<CrmRow, 'id' | 'kind' | 'updatedAt' | 'updatedBy'>[] } | Failure {
  if (setup.pipelines === undefined) return wanted.length === 0 ? { ok: true, rows: [] } : invalid();
  const known = new Set(setup.pipelines.map((pipeline) => pipeline.id));
  if (wanted.length === 0 || wanted.filter((p) => p.forNew).length !== 1 || wanted.some((p) => !known.has(p.crmId))) {
    return refused('pipelines', COPY.HUBSPOT_PIPELINES_NONE);
  }
  const forNew = new Set(wanted.filter((p) => p.forNew).map((p) => p.crmId));
  const ticked = new Set(wanted.map((p) => p.crmId));
  return {
    ok: true,
    rows: setup.pipelines.filter((pipeline) => ticked.has(pipeline.id))
      .map((pipeline) => ({ crmId: pipeline.id, crmName: pipeline.label, desk: forNew.has(pipeline.id) ? 'new' : 'partners' })),
  };
}

/**
 * Saves the stage and partner match, in place of the earlier one, in one write: every stage the CRM has now needs a
 * match (by its value; a stage it no longer has is not kept), each CRM company at most once, each to an account of the
 * Partners file. The first match makes the Deals file. Then the connection is matched and read once from the start, a
 * new first walk through the partner deals (B-I2), so every deal is read under the new match (one page now, the rest on
 * the next reads). Answers the file and what that first read brought (C6): the deals from the CRM on the list, and the
 * problems a person must see. For a CRM with pipelines (HubSpot), the ticked ones with one for new deals, in place of
 * the earlier ones: only the stages of those need a match, and only those are kept. Partners by the step the CRM has
 * (`partnerStepOf`): Twenty's companies, the account's own choices (crm-choices.ts: `choiceMatch`), or none with
 * Desk's own field; then, for a CRM whose partners are choices, Desk's own choices go there before the first read
 * (`syncChoices`, within the match's deadline): a refused key leaves the match saved and answers it, with no read
 * (Ruling 28); another failure leaves the match saved and the read runs. The kept totals go with the old match (Ruling
 * V). Records `crm.match` with the connection's id.
 */
export const crmMatch = ownCompanyOnly(async function crmMatch(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook>; firstRead: CrmFirstRead }>> {
  const parsed = matchInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, stages, partners, pipelines = [] } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.match');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  const byValue = new Map(stages.map((stage) => [stage.crmValue, stage.desk]));
  // A partner entry with no CRM company id clears that account's match; each company, each account and each pipeline
  // at most once.
  const named = partners.filter((p) => p.crmCompanyId !== '');
  if (byValue.size !== stages.length || new Set(named.map((p) => p.crmCompanyId)).size !== named.length
    || new Set(partners.map((p) => p.accountId)).size !== partners.length || new Set(pipelines.map((p) => p.crmId)).size !== pipelines.length) return invalid();
  // One deadline for the whole match, the read after it included.
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  const inspected = await connected.crm.inspect(deadline);
  if (!inspected.ok) return crmFailed(deps, connected.connection, inspected);
  const pipelineRows = pipelineRowsOf(inspected.value, pipelines);
  if (!pipelineRows.ok) return pipelineRows;
  const ticked = new Set(pipelineRows.rows.map((row) => row.crmId));
  // In a CRM with pipelines, the stages of the ticked ones; in Twenty, every stage.
  const matched = inspected.value.stages.filter((stage) => {
    const pipeline = inspected.value.pipelines === undefined ? null : stage.pipelineId ?? pipelineOf(stage.value);
    return pipeline === null || ticked.has(pipeline);
  });
  if (matched.some((stage) => !byValue.has(stage.value))) return refused('stages', COPY.CRM_STAGES_MISSING);
  const partnerBook = await partnerBookOf(deps, actor, company);
  if (!partnerBook.ok) return partnerBook;
  const accounts = new Set(partnerBook.book.accounts.map((a) => a.id));
  if (partners.some((p) => !accounts.has(p.accountId))) return refused('partners', COPY.PARTNER_GONE);

  const partnerStep = partnerStepOf(connected.crm, inspected.value);
  let partnerRows: (book: DealBook) => Omit<CrmRow, 'id' | 'kind' | 'updatedAt' | 'updatedBy'>[];
  if (partnerStep === 'companies') {
    partnerRows = (book) => {
      // Only the accounts named change; the rows of the others stay (the screen may have loaded only some of them).
      const touched = new Set(partners.map((p) => p.accountId));
      const taken = new Set(named.map((p) => p.crmCompanyId));
      // A row of Desk's own choice (an earlier HubSpot's) names no company here: it goes (fix wave F4).
      const kept = book.crm.filter((row) => row.kind === 'partner' && !touched.has(row.desk) && !taken.has(row.crmId) && row.crmId !== row.desk)
        .map((row) => ({ crmId: row.crmId, crmName: row.crmName, desk: row.desk }));
      return [...kept, ...named.map((p) => ({ crmId: p.crmCompanyId, crmName: p.crmName.trim(), desk: p.accountId }))];
    };
  } else if (partnerStep === 'none') {
    // Desk's own field: every partner company has Desk's own choice (`syncChoices`), so a person matches none. A row of
    // another field's choice or of another CRM can name nothing here, and goes [builder's call].
    if (partners.length > 0) return invalid();
    partnerRows = (book) => book.crm.filter((row) => row.kind === 'partner' && row.desk !== '' && row.crmId === row.desk)
      .map((row) => ({ crmId: row.crmId, crmName: row.crmName, desk: row.desk }));
  } else {
    const chosen = await choiceMatch(deps, connected, company, target.entry, partnerBook.book.accounts, partners, deadline);
    if (!chosen.ok) return chosen;
    partnerRows = chosen.rows;
  }

  // The CRM's label as it has it now; the match is kept by the value, which stays when a seller renames the stage.
  const stageRows = matched.map((stage) => ({ crmId: stage.value, crmName: stage.label, desk: byValue.get(stage.value)! }));
  // A new match starts with no kept totals (Ruling V): none a read in flight wrote after a Disconnect shows under it.
  const plan = (book: DealBook) => [
    ...replaceRows(book, 'stage', stageRows), ...replaceRows(book, 'partner', partnerRows(book)), ...replaceRows(book, 'pipeline', pipelineRows.rows),
    ...dropTotals(book),
  ];
  const written = await writePlan(deps, actor, company, target.entry, plan, stampOf(deps, actor));
  if (!written.ok) return written;
  const { fileId } = written;
  const { connection } = connected;
  // Matched: the cursor and the first walk go back to the start with it, so a read that fails here starts from the
  // beginning on the next tick too. Read again from the start: the CRM didn't change, the match did.
  await deps.crmConnections.markMatched(connection.id, deps.clock());
  await record(deps, actor, 'crm.match', fileId ?? '', [connection.id]);
  const entry = fileId === null ? null : { fileId };
  // Desk's own choices first, so the first read finds their rows. Nothing for Twenty. A refused key (marked on the
  // connection, Ruling 5) leaves the match saved and stops the read, as a read's does (Ruling 28): nothing else is
  // read until a new key. Another failure leaves the match saved: the read runs all the same, and the next update
  // puts them.
  const synced = await syncChoices(deps, actor, company, entry, connected, deadline);
  if (!synced.ok && synced.keyRefused) return keyRefused(connected.name);
  const read = await readCrm(deps, actor, company, entry, { ...connected, connection: { ...connection, cursor: null, walkedAt: null } }, {
    budget: deadline, choices: 'done',
  });
  // [builder's call] The match stays saved when the read after it fails: the next tick reads. The counts are then what
  // the file holds. Costs if wrong: none known.
  const snapshot = read.ok && read.value.snapshot ? read.value.snapshot : written.snapshot;
  const firstRead = { deals: snapshot.value.deals.filter((deal) => deal.crmId !== null).length, problems: crmProblems(snapshot.value).length };
  return ok({ snapshot, firstRead });
});

/**
 * A person picks the partner type of a CRM deal whose company is several partner types here (the problem "Which partner
 * type?"): a pick row on the CRM tab, then that deal is read again through the same plan so it comes in under the type
 * picked. The type must be a Partners row. Records `crm.pickType` with the connection's id.
 */
export const crmPickType = ownCompanyOnly(async function crmPickType(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook> }>> {
  const parsed = pickInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, crmDealId, partnerId } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.pickType');
  if (!target.ok) return target;
  if (!target.entry) return NOT_FOUND_FILE;
  const entry = target.entry;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  if (connected.connection.matchedAt === null) return { ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING };
  const partnerBook = await partnerBookOf(deps, actor, company);
  if (!partnerBook.ok) return partnerBook;
  if (!partnerBook.book.partners.some((p) => p.id === partnerId)) return refused('partnerId', COPY.PARTNER_GONE);

  const pick = (book: DealBook): DealBookChange[] => {
    const old = book.crm.find((row) => row.kind === 'pick' && row.crmId === crmDealId);
    if (old?.desk === partnerId) return [];
    // The deal's name as the CRM tab has it, from its problem row.
    const crmName = book.crm.find((row) => row.kind === 'problem' && row.crmId === crmDealId)?.crmName ?? old?.crmName ?? '';
    return [{ kind: 'crmPut', row: { id: old?.id ?? newId('crmRow'), kind: 'pick', crmId: crmDealId, crmName, desk: partnerId } }];
  };
  const written = await writePlan(deps, actor, company, entry, pick, stampOf(deps, actor));
  if (!written.ok) return written;
  await record(deps, actor, 'crm.pickType', entry.fileId, [connected.connection.id]);

  // That one deal again, read by its id and planned as a page of one; the cursor stays where it is. A deal the CRM no
  // longer has, or has in its trash, is the next read's (the trash list, or the full pass).
  const found = await connected.crm.deal(crmDealId, deadlineIn(deps, CRM_READ_BUDGET_MS));
  if (!found.ok) return crmFailed(deps, connected.connection, found);
  const deal = found.value;
  if (deal === null) return ok({ snapshot: written.snapshot });
  const context = await readContext(deps, actor, company);
  if (!context.ok) return context;
  const at = deps.clock();
  const today = await ownerDayAt(deps, actor, at);
  const plan = (book: DealBook) => planCrmRead({
    book, deals: [deal], partners: context.partners, currency: context.currency, today, newId,
  });
  const read = await writePlan(deps, actor, company, entry, plan, crmStamp(at, connected.name));
  if (!read.ok) return read;
  if (read.wrote) await record(deps, actor, 'crm.sync', entry.fileId, read.dealIds);
  return ok({ snapshot: read.snapshot });
});

/**
 * Reads the CRM once (`readCrm`): the scheduled job every 15 minutes with its budget, "Read now", and a read after a
 * match (within the match's own deadline). Without a budget, 25 seconds (`CRM_READ_BUDGET_MS`) on the commands' clock.
 * `choices`: a choice CRM's choices are updated with this read (Read now and the saves on Settings, Ruling 4); without
 * it, with the daily full pass only. Then the CRM's totals (crm-totals.ts): forced when asked (`totals`: Read now,
 * within what is left of the read's budget); after the full pass, whoever's read runs it, unless they are fresh by the
 * CRM's limit (final wave S5; the job's daily one: within what is left of the run's CRM budget, at most 25 seconds,
 * Ruling 7b; a page's read on opening once a day, Ruling U); never with the other 15-minute reads. The full pass also
 * reads again, by their ids, the deals whose close date was later than today (`datedOf`, final wave F3); every read
 * dates its deals by the owner's today (final wave F2). A totals read that fails leaves this answer as it is,
 * logged by ids and its code (a refused key marks the connection). Refused before the stages are matched and while the
 * key is refused. Answers how many deals changed, and whether more is waiting. Records `crm.sync` with the ids of the
 * deals it changed, and nothing when it changed none; `crm.totals` with the totals.
 */
export const crmSync = ownCompanyOnly(async function crmSync(
  deps: Deps, actor: Actor, input: unknown, budget?: CrmBudget,
): Promise<CommandResult<{ changed: number; more: boolean }>> {
  const parsed = syncInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, full, choices, totals } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.sync');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  if (connected.connection.matchedAt === null) return { ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING };
  const deadline = budget ?? deadlineIn(deps, CRM_READ_BUDGET_MS);
  const read = await readCrm(deps, actor, company, target.entry, connected, {
    ...(full !== undefined ? { full } : {}), ...(choices === true ? { choices: 'now' as const } : {}), budget: deadline,
  });
  if (!read.ok) return read;
  if (totals === true || read.value.full) {
    // Read now: what is left of its deadline. The job's full pass: what is left of the run's CRM budget, on the job's
    // clock, at most 25 seconds (Ruling 7b); the run's budget keeps time for the files and the sends after it.
    const now = deadline.now ?? Date.now;
    const own = budget === undefined ? deadline : { until: Math.min(budget.until, now() + CRM_READ_BUDGET_MS), now };
    // Forced for Read now only: the full pass skips totals still fresh by the CRM's limit (an Overview open read them a
    // moment ago), so it spends none of the run's budget on them (final wave S5).
    const out = target.entry === null ? NOT_FOUND_FILE
      : await readTotals(deps, actor, company, target.entry, connected, { force: totals === true, deadline: own });
    // [builder's call] The change read stands whatever the totals do: logged, ids and the code only. Costs if wrong: Read
    // now says it read while the totals failed; the Overview shows their failure on its own read.
    if (!out.ok) logQuietly(deps, 'crm_totals_failed', { connectionId: connected.connection.id, error: out.error });
  }
  return ok({ changed: read.value.changed, more: read.value.more });
});
