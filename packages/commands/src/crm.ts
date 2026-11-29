// A company's CRM connection (Connect a CRM, part 1): connect Twenty with its address and a key, add what Desk needs
// there, match its stages and partners, pick a deal's partner type, and read its partner deals into the Deals file.
// Our database holds the connection (crm-connections.ts); what the CRM's stages, companies and deals mean in Desk lives
// in the Deals file's CRM tab. Only the setup writes to the CRM. Events and logs carry ids only, never a key or a name.
import {
  crmProblems, DEAL_STAGES, newCompanyFacts, newId, planCrmRead, proposePartner, proposeStageMatch,
  stageMatchOf, type ChangeStamp, type CrmAdapter, type CrmCompany, type CrmDeadline, type CrmDeskStage, type CrmFailure, type CrmKind,
  type CrmProblem, type CrmRow, type CrmSetup, type CrmStage, type DealBook, type DealBookChange, type IsoDateTime,
} from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import { can } from './access';
import type { Actor } from './actor';
import type { CrmConnection } from './crm-connections';
import { dealsEntry, emptyBook, ensureDealBook, partnerBookOf, stampOf, withCompany } from './deals';
import type { Deps } from './deps';
import { ownCompanyOnly } from './own-company';
import { fromStore, invalid, isOwner, NOT_FOUND_FILE, ok, record, type CommandResult, type Failure } from './result';
import { refused } from './shared';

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
const connectInput = z.object({ companyId, kind: z.literal('twenty'), baseUrl: z.string().max(2048), key: z.string().max(8192) }).strict();
const setUpInput = z.object({ companyId, lostStage: z.boolean() }).strict();
const matchInput = z.object({
  companyId,
  stages: z.array(z.object({ crmValue: crmIdInput, crmLabel: crmNameInput, desk: deskStage }).strict()).max(200),
  partners: z.array(z.object({ crmCompanyId: z.string().trim().max(200), crmName: crmNameInput, accountId: z.string().min(1).max(64) }).strict()).max(5000),
}).strict();
const pickInput = z.object({ companyId, crmDealId: crmIdInput, partnerId: z.string().min(1).max(64) }).strict();
const syncInput = z.object({ companyId, full: z.boolean().optional() }).strict();
const searchInput = z.object({ companyId, query: z.string().trim().min(2).max(100) }).strict();

/** Before a connection, or another person's: nothing to work on. */
const NOT_CONNECTED: Failure = { ok: false, error: 'not_found', message: COPY.GONE };
/** The CRM's link for a deal, with this in place of its id: the screens put the id there (Ruling H). */
const DEAL_ID_SLOT = '{id}';

/**
 * Until when a read may ask the CRM, in milliseconds on `now` (Date.now when not given): no call to the CRM starts or
 * waits past it (the adapter's deadline). The job gives its own, which keeps time for the files and the sends after it.
 */
export type CrmBudget = CrmDeadline;
/** A read's budget when the caller gives none: "Read now" and a pick. */
export const CRM_READ_BUDGET_MS = 25_000;
/**
 * The one deadline of connecting, setting up, matching (its read included) and the match screen's search, for every
 * call to the CRM they make: a server action runs up to 60 seconds, and a slow CRM must never hold it past that.
 */
export const CRM_COMMAND_BUDGET_MS = 40_000;

/** A deadline `ms` from now, on the commands' own clock (a test's clock too). */
function deadlineIn(deps: Deps, ms: number): CrmDeadline {
  const now = () => Date.parse(deps.clock());
  return { until: now() + ms, now };
}
const pastOf = (deadline: CrmDeadline): boolean => (deadline.now ?? Date.now)() >= deadline.until;

/** What Settings and the Deals page show of the connection. The key never: its last four characters only. */
export interface CrmStatus {
  connection: {
    kind: CrmKind; baseUrl: string; keyLast4: string; status: CrmConnection['status']; matched: boolean; lastReadAt: IsoDateTime | null;
    /** Where a deal opens in the CRM, with `{id}` where its CRM id goes. */
    openUrl: string;
  } | null;
  problems: CrmProblem[];
}

/** What the match screen proposes: the CRM's stages, each matched, and each partner account with its CRM companies. */
export interface CrmCandidates {
  /** What the CRM has now [builder's call: beside Ruling G's three, so the panel knows after a reload whether the setup is done]. */
  setup: CrmSetup;
  stages: CrmStage[];
  /** By stage value: the saved match, else Desk's proposal; null for a stage a person must match. */
  proposed: Record<string, CrmDeskStage | null>;
  partners: { accountId: string; company: string; website: string; proposal: CrmCompany | null; candidates: CrmCompany[] }[];
  /** What is saved, as the panel prefills it when the match is changed: stage value to Desk stage, account id to CRM company id. Empty before a match. */
  current: { stages: Record<string, CrmDeskStage>; partners: Record<string, string> };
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
 * The CRM at a connection's address; null without `crmFor`, which the commands then answer as a CRM that can't be
 * reached (final review, A4). Never a fake CRM: an empty one's full pass would remove every CRM deal. The commands'
 * test deps set the fake on purpose.
 */
function crmOf(deps: Deps, connection: Pick<CrmConnection, 'kind' | 'baseUrl'>, key: string): CrmAdapter | null {
  return deps.crmFor ? deps.crmFor({ kind: connection.kind, baseUrl: connection.baseUrl }, key) : null;
}
/** No CRM adapter to call (`crmOf` null). */
const noCrm = (crm: string): Failure => ({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE(crm) });

/** A CRM's failure in Desk's words, never the CRM's own text. An old version is the adapter's, naming the version found. */
function fromCrm(failure: CrmFailure, crm: string): Failure {
  switch (failure.error) {
    case 'auth':
    case 'forbidden':
      return { ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED(crm) };
    case 'address':
      return { ok: false, error: 'invalid', message: COPY.CRM_ADDRESS };
    case 'old_version':
      return { ok: false, error: 'invalid', message: failure.message };
    default:
      return { ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE(crm) };
  }
}

/** The connect form's answer: at the field the person must change, the key or the address. */
function atField(failure: CrmFailure, crm: string): Failure {
  const out = fromCrm(failure, crm);
  return { ...out, fieldErrors: { [failure.error === 'auth' || failure.error === 'forbidden' ? 'key' : 'baseUrl']: out.message } };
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

type Connected = { ok: true; connection: CrmConnection; crm: CrmAdapter; name: string };

/** The company's connection, the actor's own, with its CRM reached with its key; refused while the key is refused. */
async function connectedOf(deps: Deps, actor: Actor, company: string): Promise<Connected | Failure> {
  const connection = await deps.crmConnections.forCompany(company);
  if (!connection || connection.userId !== actor.userId) return NOT_CONNECTED;
  const name = CRM_NAMES[connection.kind];
  if (connection.status === 'needs_key') return fromCrm({ ok: false, error: 'auth', message: '' }, name);
  const key = await deps.crmConnections.key(connection.id);
  // A key that can't be decrypted any more (the server's secret changed) is no key: a new one must be pasted.
  if (key === null) {
    await deps.crmConnections.markNeedsKey(connection.id);
    return fromCrm({ ok: false, error: 'auth', message: '' }, name);
  }
  const crm = crmOf(deps, connection, key);
  return crm === null ? noCrm(name) : { ok: true, connection, crm, name };
}

/** A call to the CRM failed: a refused key marks the connection, so nothing is read until a new one is saved. */
async function crmFailed(deps: Deps, connection: CrmConnection, failure: CrmFailure, name: string): Promise<Failure> {
  if (failure.error === 'auth') await deps.crmConnections.markNeedsKey(connection.id);
  return fromCrm(failure, name);
}

/** The Deals file as it is now, or the empty book before the company's first deal. */
async function bookOf(deps: Deps, company: string, fileId: string | null): Promise<{ ok: true; snapshot: Snapshot<DealBook> } | Failure> {
  if (fileId === null) return { ok: true, snapshot: { value: emptyBook(company), issues: [] } };
  const read = await deps.dealBooks.read({ fileId });
  return read.ok ? { ok: true, snapshot: withCompany(read.snapshot, company) } : fromStore(read);
}

type Written = { ok: true; fileId: string | null; snapshot: Snapshot<DealBook>; dealIds: string[]; wrote: boolean };

/**
 * Writes what `plan` makes of the Deals file as it is now, in one write, and nothing when it makes nothing. The file is
 * made only for a plan that writes. A write that meets another (a deal added or removed meanwhile, `conflict` or
 * `not_found`) reads the file again and plans once more: the conflict check of a read.
 */
async function writePlan(
  deps: Deps, actor: Actor, company: string, entry: { fileId: string } | null, plan: (book: DealBook) => DealBookChange[], stamp: ChangeStamp,
): Promise<Written | Failure> {
  let fileId = entry?.fileId ?? null;
  if (fileId === null) {
    const empty = { value: emptyBook(company), issues: [] };
    if (plan(empty.value).length === 0) return { ok: true, fileId, snapshot: empty, dealIds: [], wrote: false };
    const made = await ensureDealBook(deps, actor, company);
    if (!made.ok) return made;
    fileId = made.fileId;
  }
  for (let attempt = 1; ; attempt++) {
    const read = await bookOf(deps, company, fileId);
    if (!read.ok) return read;
    const changes = plan(read.snapshot.value);
    if (changes.length === 0) return { ok: true, fileId, snapshot: read.snapshot, dealIds: [], wrote: false };
    const out = await deps.dealBooks.applyMany({ fileId }, changes, stamp);
    if (out.ok) return { ok: true, fileId, snapshot: withCompany(out.snapshot, company), dealIds: dealIdsOf(changes, out.entityIds), wrote: true };
    if (attempt === 1 && (out.error === 'conflict' || out.error === 'not_found')) continue;
    return fromStore(out);
  }
}

/** The deals a read added, changed or removed, for its event: ids only. */
function dealIdsOf(changes: DealBookChange[], entityIds: Array<string | null>): string[] {
  const ids = new Set<string>();
  changes.forEach((change, index) => {
    if (change.kind === 'crmSet') {
      const id = change.id ?? entityIds[index];
      if (id) ids.add(id);
    } else if (change.kind === 'delete' || change.kind === 'crmRemove') {
      ids.add(change.id);
    }
  });
  return [...ids];
}

/** The company's currency, from Company facts: the starting one before the file is made; a file that can't be read fails. */
async function currencyOf(deps: Deps, actor: Actor, company: string): Promise<{ ok: true; currency: string } | Failure> {
  const entry = await deps.directory.companyFacts(company);
  if (!entry) return { ok: true, currency: newCompanyFacts('').currency };
  if (!isOwner(actor, entry) || !can(actor, 'companyFacts.read', entry)) return NOT_FOUND_FILE;
  const read = await deps.companyFacts.read({ fileId: entry.fileId });
  return read.ok ? { ok: true, currency: read.snapshot.value.currency } : fromStore(read);
}

/**
 * What a read plans with, beside the Deals file: the Partners file's rows, a row active when it is not at Exit and not
 * marked exited (Ruling I), and the company's currency.
 */
async function readContext(deps: Deps, actor: Actor, company: string): Promise<
  { ok: true; partners: { id: string; accountId: string; active: boolean }[]; currency: string } | Failure
> {
  const book = await partnerBookOf(deps, actor, company);
  if (!book.ok) return book;
  const currency = await currencyOf(deps, actor, company);
  if (!currency.ok) return currency;
  const partners = book.book.partners.map((p) => ({ id: p.id, accountId: p.accountId, active: p.stage !== 'exit' && p.exitedDate === null }));
  return { ok: true, partners, currency: currency.currency };
}

/** The stamp of what a read writes: its time, and "From Twenty" as the one who wrote it. Each new row gets a new id. */
const crmStamp = (at: IsoDateTime, crm: string): ChangeStamp => ({ now: at, actor: COPY.CRM_STAMP(crm), newId });

type ReadOutcome = { changed: number; more: boolean; snapshot: Snapshot<DealBook> | null };

/**
 * One read: one page of the deals changed since the connection's cursor, the full pass when it is due (`full`, or the
 * last one 24 hours ago or never), planned with the files as they are now and written in one go when it changes
 * anything. The cursor moves to where Twenty says the next page starts, else past the last deal read, else stays; the
 * read is dated when it began (the job's start), so a 15-minute schedule doesn't slip. A refused key marks the
 * connection and writes nothing; a CRM that doesn't answer changes nothing, and the next read tries again.
 */
async function readCrm(
  deps: Deps, actor: Actor, company: string, entry: { fileId: string } | null, connected: Connected,
  options: { full?: boolean; budget?: CrmBudget | undefined },
): Promise<CommandResult<ReadOutcome>> {
  const { connection, crm, name } = connected;
  const at = deps.clock();
  const deadline = options.budget ?? deadlineIn(deps, CRM_READ_BUDGET_MS);
  const late = () => pastOf(deadline);
  if (late()) return ok({ changed: 0, more: true, snapshot: null });

  // Until the first walk is done, only the deals that name a partner (final review, B-I2): a CRM's old deals without one
  // never stand between a new partner deal and the list. After it, every change from the cursor.
  const walking = connection.walkedAt === null;
  const page = walking
    ? await crm.changedSince(connection.cursor, CRM_PAGE, deadline, { partnersOnly: true })
    : await crm.changedSince(connection.cursor, CRM_PAGE, deadline);
  if (!page.ok) return crmFailed(deps, connection, page, name);
  const { deals, next } = page.value;

  const fullDue = options.full === true || connection.lastFullAt === null || Date.parse(at) - Date.parse(connection.lastFullAt) >= CRM_FULL_EVERY_MS;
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
      else if (ids.error === 'auth' || ids.error === 'old_version' || ids.error === 'address') return crmFailed(deps, connection, ids, name);
    }
  }

  // On the full pass: of the deals it no longer lists, those the CRM says it no longer has (A1).
  const gone = listed === undefined ? undefined : await goneOf(deps, company, entry, connected, new Set([...listed, ...deals.map((d) => d.id)]), at, deadline);

  let written: Written | null = null;
  // Nothing read and no full pass: the files aren't read at all, which keeps a quiet tick off Google's limits.
  if (deals.length > 0 || listed !== undefined) {
    const context = await readContext(deps, actor, company);
    if (!context.ok) return context;
    const plan = (book: DealBook) => planCrmRead({
      book, deals, partners: context.partners, currency: context.currency, today: at.slice(0, 10), newId,
      ...(listed !== undefined ? { allPartnerDealIds: listed, goneDealIds: gone ?? [] } : {}),
    });
    const out = await writePlan(deps, actor, company, entry, plan, crmStamp(at, name));
    if (!out.ok) return out;
    written = out;
    if (out.wrote && out.fileId !== null) await record(deps, actor, 'crm.sync', out.fileId, out.dealIds);
  }

  const last = deals.at(-1);
  const cursor = next ?? (last ? { updatedAt: last.updatedAt, id: last.id } : connection.cursor);
  // The walk is done when its page says nothing is left.
  await deps.crmConnections.markRead(connection.id, { cursor, at, full: listed !== undefined, ...(walking && next === null ? { walked: true } : {}) });
  return ok({
    changed: written?.dealIds.length ?? 0, more: next !== null || deals.length >= CRM_PAGE || fullLeft, snapshot: written?.snapshot ?? null,
  });
}

/**
 * On the full pass, the CRM deals of the Deals file it doesn't list (`listed`: those it does, and the page just read),
 * each with a Desk row or a kept row, that the CRM says it no longer has (in the trash, or deleted for good): asked one
 * by one with `deal`, at most CRM_GONE_CHECKS, a different share each day, within the read's deadline. Best effort: a
 * file that can't be read, a failure or the deadline ends the asking, and a deal not asked about counts as there.
 */
async function goneOf(
  deps: Deps, company: string, entry: { fileId: string } | null, connected: Connected, listed: Set<string>, at: IsoDateTime, deadline: CrmDeadline,
): Promise<string[]> {
  if (entry === null) return [];
  const read = await bookOf(deps, company, entry.fileId);
  if (!read.ok) return [];
  const book = read.snapshot.value;
  const ids = [...new Set([
    ...book.deals.flatMap((deal) => (deal.crmId === null ? [] : [deal.crmId])),
    ...book.crm.filter((row) => row.kind === 'kept').map((row) => row.crmId),
  ])].filter((id) => !listed.has(id));
  if (ids.length === 0) return [];
  const start = Math.floor(Date.parse(at) / CRM_FULL_EVERY_MS) % ids.length;
  const turn = [...ids.slice(start), ...ids.slice(0, start)].slice(0, CRM_GONE_CHECKS);
  const gone: string[] = [];
  for (const id of turn) {
    if (pastOf(deadline)) break;
    const found = await connected.crm.deal(id, deadline);
    if (!found.ok) break;
    if (found.value === null) gone.push(id);
  }
  return gone;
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
  if (linker === null) return noCrm(CRM_NAMES[connection.kind]);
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
 * one. It is kept on the files' owner (the workspace on a company server), never on the admin who connects, so removing
 * that admin's account leaves it. Answers what the CRM has, for the preview, and whether the connection is matched.
 * Records `crm.connect` with the connection's id.
 */
export const crmConnect = ownCompanyOnly(async function crmConnect(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ setup: CrmSetup; matched: boolean }>> {
  const parsed = connectInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, kind } = parsed.data;
  const name = CRM_NAMES[kind];
  const target = await dealsEntry(deps, actor, company, 'crm.connect');
  if (!target.ok) return target;
  const key = cleanKey(parsed.data.key);
  if (key === null) return refused('key', COPY.CRM_KEY_REFUSED(name));
  const baseUrl = cleanAddress(parsed.data.baseUrl);
  if (baseUrl === null) return refused('baseUrl', COPY.CRM_ADDRESS);
  const crm = crmOf(deps, { kind, baseUrl }, key);
  if (crm === null) return noCrm(name);
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  const checked = await crm.check(deadline);
  if (!checked.ok) return atField(checked, name);
  const setup = await crm.inspect(deadline);
  if (!setup.ok) return atField(setup, name);
  const existing = await deps.crmConnections.forCompany(company);
  const same = existing !== null && existing.userId === actor.userId && existing.kind === kind && existing.baseUrl === baseUrl;
  const kept = same ? await deps.crmConnections.replaceKey(existing.id, key) : null;
  const connection = kept ?? await deps.crmConnections.save({ userId: actor.userId, companyId: company, kind, baseUrl, key });
  await record(deps, actor, 'crm.connect', '', [connection.id]);
  return ok({ setup: setup.value, matched: connection.matchedAt !== null });
});

/**
 * Adds what Desk needs to the CRM: the partner link (Twenty: the field Partner) and, only when asked, the stage Lost.
 * Safe to run again. A key that may not change the CRM's data model answers `forbidden`, so the screen shows the steps
 * to do by hand. Records `crm.setUp` with the connection's id.
 */
export const crmSetUp = ownCompanyOnly(async function crmSetUp(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ setup: CrmSetup }>> {
  const parsed = setUpInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, lostStage } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.setUp');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  const out = await connected.crm.setUp({ partnerLink: true, lostStage }, deadlineIn(deps, CRM_COMMAND_BUDGET_MS));
  if (!out.ok) {
    if (out.error === 'forbidden') return { ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED(connected.name) };
    return crmFailed(deps, connected.connection, out, connected.name);
  }
  await record(deps, actor, 'crm.setUp', '', [connected.connection.id]);
  return ok({ setup: out.value });
});

/**
 * What the match screen proposes (Ruling G): the CRM's stages as it has them now, each with its saved match or Desk's
 * proposal, and for partner accounts the CRM companies with their website or name, with the saved match or Desk's
 * proposal. At most 40 accounts a call, those with no match yet first, each group in the Partners file's order; `more`
 * says there are others, `after` (an account id) asks for those after it. The person's, never an agent's; a read, so no
 * event. One search per account, one after another, and one that fails gives that account no candidates [builder's
 * call]: the person can still pick on the next try. [builder's call] An `after` no longer among the accounts starts
 * from the first. Costs if wrong: the screen sees some accounts twice and keeps one of each.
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
  if (!inspected.ok) return crmFailed(deps, connected.connection, inspected, connected.name);

  const { stages } = inspected.value;
  const savedStages = stageMatchOf(book.snapshot.value);
  const proposals = proposeStageMatch(stages);
  const proposed = Object.fromEntries(stages.map((stage) => [stage.value, savedStages.get(stage.value) ?? proposals[stage.value] ?? null]));

  // The saved partner match, by account: the CRM company a person picked, as the CRM tab names it.
  const savedPartners = new Map<string, CrmCompany>();
  for (const row of book.snapshot.value.crm) {
    if (row.kind === 'partner' && row.desk !== '' && !savedPartners.has(row.desk)) savedPartners.set(row.desk, { id: row.crmId, name: row.crmName, website: '' });
  }
  const withTypes = new Set(partners.book.partners.map((p) => p.accountId));
  const accounts = partners.book.accounts.filter((a) => withTypes.has(a.id));
  const ordered = [...accounts.filter((a) => !savedPartners.has(a.id)), ...accounts.filter((a) => savedPartners.has(a.id))];
  const from = after === undefined ? 0 : ordered.findIndex((a) => a.id === after) + 1;
  const page = ordered.slice(from, from + CRM_CANDIDATES_PAGE);
  const list: CrmCandidates['partners'] = [];
  // A slow CRM shortens the page, never the wait past the deadline. An account whose search the deadline cut is left for
  // the next call, with `more`: none is answered without its search.
  for (const account of page) {
    if (pastOf(deadline)) break;
    const found = await connected.crm.findCompanies({ website: account.website, name: account.company }, deadline);
    if (!found.ok && found.error === 'auth') return crmFailed(deps, connected.connection, found, connected.name);
    if (!found.ok && pastOf(deadline)) break;
    const candidates = found.ok ? found.value : [];
    const saved = savedPartners.get(account.id);
    const proposal = saved ? candidates.find((c) => c.id === saved.id) ?? saved : proposePartner(account, candidates);
    list.push({ accountId: account.id, company: account.company, website: account.website, proposal, candidates });
  }
  const current = {
    stages: Object.fromEntries(stages.flatMap((stage) => (savedStages.has(stage.value) ? [[stage.value, savedStages.get(stage.value)!]] : []))),
    partners: Object.fromEntries([...savedPartners].map(([accountId, crmCompany]) => [accountId, crmCompany.id])),
  };
  return ok({ setup: inspected.value, stages, proposed, current, partners: list, more: from + list.length < ordered.length });
});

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
  if (!found.ok) return crmFailed(deps, connected.connection, found, connected.name);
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
 * Saves the stage and partner match, in place of the earlier one, in one write: every stage the CRM has now needs a
 * match (by its value; a stage it no longer has is not kept), each CRM company at most once, each to an account of the
 * Partners file. The first match makes the Deals file. Then the connection is matched and read once from the start, a
 * new first walk through the partner deals (B-I2), so every deal is read under the new match (one page now, the rest on
 * the next reads). Answers the file and what that first read brought (C6): the deals from the CRM on the list, and the
 * problems a person must see. Records `crm.match` with the connection's id.
 */
export const crmMatch = ownCompanyOnly(async function crmMatch(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ snapshot: Snapshot<DealBook>; firstRead: CrmFirstRead }>> {
  const parsed = matchInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, stages, partners } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.match');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  const byValue = new Map(stages.map((stage) => [stage.crmValue, stage.desk]));
  // A partner entry with no CRM company id clears that account's match; each company and each account at most once.
  const named = partners.filter((p) => p.crmCompanyId !== '');
  if (byValue.size !== stages.length || new Set(named.map((p) => p.crmCompanyId)).size !== named.length
    || new Set(partners.map((p) => p.accountId)).size !== partners.length) return invalid();
  // One deadline for the whole match, the read after it included.
  const deadline = deadlineIn(deps, CRM_COMMAND_BUDGET_MS);
  const inspected = await connected.crm.inspect(deadline);
  if (!inspected.ok) return crmFailed(deps, connected.connection, inspected, connected.name);
  if (inspected.value.stages.some((stage) => !byValue.has(stage.value))) return refused('stages', COPY.CRM_STAGES_MISSING);
  const partnerBook = await partnerBookOf(deps, actor, company);
  if (!partnerBook.ok) return partnerBook;
  const accounts = new Set(partnerBook.book.accounts.map((a) => a.id));
  if (partners.some((p) => !accounts.has(p.accountId))) return refused('partners', COPY.PARTNER_GONE);

  // The CRM's label as it has it now; the match is kept by the value, which stays when a seller renames the stage.
  const stageRows = inspected.value.stages.map((stage) => ({ crmId: stage.value, crmName: stage.label, desk: byValue.get(stage.value)! }));
  const plan = (book: DealBook) => {
    // Only the accounts named change; the rows of the others stay (the screen may have loaded only some of them).
    const touched = new Set(partners.map((p) => p.accountId));
    const taken = new Set(named.map((p) => p.crmCompanyId));
    const kept = book.crm.filter((row) => row.kind === 'partner' && !touched.has(row.desk) && !taken.has(row.crmId))
      .map((row) => ({ crmId: row.crmId, crmName: row.crmName, desk: row.desk }));
    const partnerRows = [...kept, ...named.map((p) => ({ crmId: p.crmCompanyId, crmName: p.crmName.trim(), desk: p.accountId }))];
    return [...replaceRows(book, 'stage', stageRows), ...replaceRows(book, 'partner', partnerRows)];
  };
  const written = await writePlan(deps, actor, company, target.entry, plan, stampOf(deps, actor));
  if (!written.ok) return written;
  const { fileId } = written;
  const { connection } = connected;
  // Matched: the cursor and the first walk go back to the start with it, so a read that fails here starts from the
  // beginning on the next tick too. Read again from the start: the CRM didn't change, the match did.
  await deps.crmConnections.markMatched(connection.id, deps.clock());
  await record(deps, actor, 'crm.match', fileId ?? '', [connection.id]);
  const entry = fileId === null ? null : { fileId };
  const read = await readCrm(deps, actor, company, entry, { ...connected, connection: { ...connection, cursor: null, walkedAt: null } }, { budget: deadline });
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
  if (!found.ok) return crmFailed(deps, connected.connection, found, connected.name);
  const deal = found.value;
  if (deal === null) return ok({ snapshot: written.snapshot });
  const context = await readContext(deps, actor, company);
  if (!context.ok) return context;
  const at = deps.clock();
  const plan = (book: DealBook) => planCrmRead({
    book, deals: [deal], partners: context.partners, currency: context.currency, today: at.slice(0, 10), newId,
  });
  const read = await writePlan(deps, actor, company, entry, plan, crmStamp(at, connected.name));
  if (!read.ok) return read;
  if (read.wrote) await record(deps, actor, 'crm.sync', entry.fileId, read.dealIds);
  return ok({ snapshot: read.snapshot });
});

/**
 * Reads the CRM once (`readCrm`): the scheduled job every 15 minutes with its budget, "Read now", and a read after a
 * match (within the match's own deadline). Without a budget, 25 seconds (`CRM_READ_BUDGET_MS`) on the commands' clock. Refused before the stages are matched and while the key is refused. Answers how many deals changed, and
 * whether more is waiting. Records `crm.sync` with the ids of the deals it changed, and nothing when it changed none.
 */
export const crmSync = ownCompanyOnly(async function crmSync(
  deps: Deps, actor: Actor, input: unknown, budget?: CrmBudget,
): Promise<CommandResult<{ changed: number; more: boolean }>> {
  const parsed = syncInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, full } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.sync');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  if (connected.connection.matchedAt === null) return { ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING };
  const read = await readCrm(deps, actor, company, target.entry, connected, { ...(full !== undefined ? { full } : {}), budget });
  return read.ok ? ok({ changed: read.value.changed, more: read.value.more }) : read;
});
