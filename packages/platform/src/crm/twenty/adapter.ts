// The Twenty adapter: the CRM contract (core/crm/contract.ts) over Twenty's REST API, from version 2.50.0, as the live
// check of Twenty v2.50.1 found it (fixtures/), and its totals over Twenty's GraphQL group-by (live check 2026-11-30).
// Every call goes through crmRequest, so hosted reaches only public https addresses. The key goes only with the /rest and
// /graphql calls, never into an answer or a message: failures carry the copy texts.
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import {
  companyKey, CRM_TOTALS_FRESH_MS, domainOf, type CrmAdapter, type CrmCompany, type CrmCursor, type CrmDeadline, type CrmDeal, type CrmDealAt, type CrmError,
  type CrmFailure, type CrmResult, type CrmSetup, type CrmStage, type CrmTotal,
} from '@partner-desk/core';
import { crmRequest, type CrmMethod, type CrmResponse } from '../request';

export interface TwentyOptions {
  /** The address the person typed: where they open Twenty. On Twenty's cloud, its client-config names the API's address. */
  baseUrl: string;
  key: string;
  /** A company server and the tests: http and private addresses. Hosted: never. */
  allowPrivate: boolean;
  /** Each call at most [builder's call: 10 seconds, as a webhook delivery]. */
  timeoutMs?: number;
  /** Replaces DNS in tests. */
  resolve?: (host: string) => Promise<string[]>;
}

const NAME = CRM_NAMES.twenty;
const OLDEST: readonly [number, number, number] = [2, 50, 0];
/** One call at most, by default (`timeoutMs`); the scheduled job keeps time for one past a read's budget. */
export const CRM_CALL_TIMEOUT_MS = 10_000;
/** Twenty's largest page. */
const PAGE = 200;
/** An answer's body at most (final review, B-I3): a page of 200 deals with their companies is well under 1 MB. */
const MAX_BYTES = 2 * 1024 * 1024;
/**
 * The data model of every object with its fields is the largest answer [builder's call]. It is read only on Settings,
 * never by the scheduled job. Costs if wrong: a person's action holds more while it reads the data model.
 */
const MODEL_MAX_BYTES = 32 * 1024 * 1024;
/**
 * The deals one `changedSince` keeps, both lists together, at most (B-I3), as their JSON's length: past it the read
 * stops as at its deadline, with the deals it is sure of. A hostile or broken Twenty can't fill the shared job's memory.
 */
const READ_MAX_BYTES = 8 * 1024 * 1024;
/** Every text read from Twenty at most (B-I3): longer ones are cut, so no field can be huge. */
const TEXT_MAX = 1_000;
/**
 * Pages of one list in one `changedSince` [builder's call]: deals changed within one millisecond beyond these pages
 * (with a 60-deal read, 3,000 of them) stop the read.
 */
const LIST_PAGES = 50;
/**
 * How far before a walk's read Twenty is taken to be caught up (Ruling 31): the read's start, on Desk's clock, less a
 * minute, for a Twenty whose clock runs a little behind Desk's. Costs if wrong: a Twenty whose clock is more than a minute
 * behind could have a deal marked right after a walk dated before it, and that deal comes in at its next change.
 */
const CAUGHT_UP_MARGIN_MS = 60_000;
/** An id below every id (Twenty's are compared as text): a cursor's at a time no deal is read at yet. */
const LOWEST_ID = '';
/** A company search's words and answers at most (the contract). */
const SEARCH_WORDS = 5;
const SEARCH_MAX = 20;
/** Pages of partner deals [builder's call]: 20,000 partner deals; more fail the full pass rather than give part of it. */
const ID_PAGES = 100;
/** The newest entries of a deal's history read for its last stage change [builder's call]. */
const HISTORY = 50;
/** A company's deals at most (the contract). */
const DEALS_AT_MAX = 20;

/**
 * What Desk writes into the customer's Twenty, as the owner approved it (design point 11): the field Partner on
 * opportunities, its company side, and the stage Lost.
 */
const PARTNER_FIELD = {
  name: 'partner', label: 'Partner', icon: 'IconAffiliate',
  description: 'Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.',
  targetFieldLabel: 'Partner opportunities',
} as const;
const LOST = { label: 'Lost', value: 'LOST', color: 'gray' } as const;

type Json = Record<string, unknown>;
const asJson = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
/** A record's text, cut to TEXT_MAX characters (B-I3). */
const field = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, TEXT_MAX) : null);
const time = (value: string): number => Date.parse(value);
const ok = <T>(value: T): CrmResult<T> => ({ ok: true, value });
const fail = (error: CrmError, message: string): CrmFailure => ({ ok: false, error, message });
const unreachable = (): CrmFailure => fail('unavailable', COPY.CRM_UNREACHABLE(NAME));
/** No such thing, as a 404 is (failureOf). */
const notFound = (): CrmFailure => fail('not_found', COPY.CRM_UNREACHABLE(NAME));
const withoutSlash = (address: string) => address.trim().replace(/\/+$/, '');

/** What is left of a read's deadline, in milliseconds on its own clock; Infinity for a call without one. */
type Left = () => number;
const NO_DEADLINE: Left = () => Infinity;
const leftOf = (deadline: CrmDeadline | undefined): Left => (deadline === undefined ? NO_DEADLINE : () => deadline.until - (deadline.now ?? Date.now)());

/** Why a call failed, in Desk's words; never the CRM's own text, which may echo what was sent. */
function failureOf(res: CrmResponse): CrmFailure {
  if (res.status === 0 && 'reason' in res) return res.reason === 'address' ? fail('address', COPY.CRM_ADDRESS) : unreachable();
  if (res.status === 401) return fail('auth', COPY.CRM_KEY_REFUSED(NAME));
  if (res.status === 403) return fail('forbidden', COPY.CRM_KEY_REFUSED(NAME));
  if (res.status === 404) return fail('not_found', COPY.CRM_UNREACHABLE(NAME));
  if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return fail('invalid', COPY.CRM_UNREACHABLE(NAME));
  return unreachable();
}

const succeeded = (res: CrmResponse): boolean => res.status >= 200 && res.status < 300;

/**
 * Twenty refused a new company because another has its website, one in the trash too (create-company-duplicate-domain.json:
 * a 400 whose message says "duplicate entry").
 */
function duplicateEntry(res: CrmResponse): boolean {
  if (res.status !== 400 || !('json' in res)) return false;
  const messages = asJson(res.json)?.messages;
  return Array.isArray(messages) && messages.some((m) => typeof m === 'string' && /duplicate entry/i.test(m));
}

/** "v2.50.1" and "2.50.1" are 2.50.1 (Ruling K); false for anything that isn't a version. */
function atLeastOldest(version: string): boolean {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version);
  if (!match) return false;
  const parts = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];
  for (let i = 0; i < OLDEST.length; i += 1) if (parts[i] !== OLDEST[i]) return parts[i]! > OLDEST[i]!;
  return true;
}

/** A query string, every value encoded: Twenty's filters hold brackets, quotes and colons. */
const query = (params: Record<string, string | null>) => Object.entries(params)
  .filter((entry): entry is [string, string] => entry[1] !== null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');

/** One page of a Twenty list (`{ data: { [plural]: [] }, pageInfo }`); null when the answer isn't one. */
function pageOf(json: unknown, plural: string): { records: Json[]; endCursor: string | null; hasNextPage: boolean } | null {
  const body = asJson(json);
  const records = asJson(body?.data)?.[plural];
  if (!Array.isArray(records)) return null;
  const info = asJson(body?.pageInfo);
  return { records: records.map(asJson).filter((r): r is Json => r !== null), endCursor: text(info?.endCursor), hasNextPage: info?.hasNextPage === true };
}

/** The record a create or a change answered (`{ data: { createCompany | createOpportunity | updateOpportunity } }`), or null. */
const written = (json: unknown, name: string): Json | null => asJson(asJson(asJson(json)?.data)?.[name]);

const companyOf = (record: Json): CrmCompany | null => {
  const id = field(record.id);
  if (id === null) return null;
  return { id, name: field(record.name) ?? '', website: domainOf(field(asJson(record.domainName)?.primaryLinkUrl) ?? '') ?? '' };
};

/**
 * Twenty's opportunity (read with depth=1) as Desk's deal; its stage history comes after. Null: no id or no time.
 * Every text cut to TEXT_MAX characters (B-I3).
 */
function dealOf(record: Json): CrmDeal | null {
  const id = field(record.id);
  const updatedAt = field(record.updatedAt);
  if (id === null || updatedAt === null || !Number.isFinite(time(updatedAt))) return null;
  const related = asJson(record.company);
  const companyId = field(record.companyId);
  const company = related ? companyOf(related) : companyId !== null ? { id: companyId, name: '', website: '' } : null;
  const partnerId = field(record.partnerId) ?? field(asJson(record.partner)?.id);
  const amount = asJson(record.amount);
  // A number, or a string for a big one.
  const rawMicros = amount?.amountMicros;
  const micros = typeof rawMicros === 'number' ? rawMicros : typeof rawMicros === 'string' && rawMicros.trim() !== '' ? Number(rawMicros.slice(0, TEXT_MAX)) : NaN;
  const currency = field(amount?.currencyCode);
  const closeDate = field(record.closeDate);
  const owner = asJson(asJson(record.owner)?.name);
  return {
    id, name: field(record.name) ?? '', company, partnerCompanyIds: partnerId === null ? [] : [partnerId], stage: field(record.stage) ?? '',
    stageChangedAt: null,
    amount: Number.isFinite(micros) && currency !== null && currency !== '' ? { value: micros / 1_000_000, currency } : null,
    closeDate: closeDate !== null && /^\d{4}-\d{2}-\d{2}/.test(closeDate) ? closeDate.slice(0, 10) : null,
    ownerName: [field(owner?.firstName), field(owner?.lastName)].filter((part): part is string => part !== null && part.trim() !== '').join(' ').trim(),
    updatedAt, deletedAt: field(record.deletedAt),
  };
}

/** An id Desk puts into a path or a filter: Twenty's are UUIDs, so anything else is no id of Twenty's. */
const ID = /^[A-Za-z0-9_-]+$/;

/** Desk's order: (`updatedAt`, `id`), the times as instants. */
const compare = (a: CrmCursor, b: CrmCursor): number => (time(a.updatedAt) - time(b.updatedAt)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The newest stage change in a deal's history; null when it has none. */
function stageChangeOf(json: unknown): string | null {
  const page = pageOf(json, 'timelineActivities');
  let newest: string | null = null;
  for (const entry of page?.records ?? []) {
    const moved = asJson(asJson(asJson(entry.properties)?.diff)?.stage);
    const at = field(entry.happensAt);
    if (moved === null || at === null || !Number.isFinite(time(at))) continue;
    if (newest === null || time(at) > time(newest)) newest = at;
  }
  return newest;
}

interface Model {
  opportunityId: string;
  companyId: string;
  stageFieldId: string;
  /** The stage options as Twenty has them, every property kept, to be sent back as they are. */
  options: Json[];
  partnerLink: CrmSetup['partnerLink'];
}

/** The field partner, as Desk can use it: a link from many deals to one company, turned on. */
function partnerLinkOf(field: Json | undefined, companyObjectId: string): CrmSetup['partnerLink'] {
  if (field === undefined) return 'missing';
  if (field.type !== 'RELATION' || field.isActive === false) return 'wrong_type';
  const relationType = asJson(field.settings)?.relationType;
  if (relationType !== undefined && relationType !== 'MANY_TO_ONE') return 'wrong_type';
  const target = text(field.relationTargetObjectMetadataId);
  return target !== null && target !== companyObjectId ? 'wrong_type' : 'present';
}

/** Twenty answered that the name partner is taken (create-field-duplicate.json). */
function nameTaken(res: CrmResponse): boolean {
  if (res.status !== 400 || !('json' in res)) return false;
  const fields = asJson(asJson(res.json)?.errors)?.fieldMetadata;
  return Array.isArray(fields) && fields.some((f) => {
    const errors = asJson(f)?.errors;
    return Array.isArray(errors) && errors.some((e) => asJson(e)?.code === 'NOT_AVAILABLE' && asJson(e)?.value === PARTNER_FIELD.name);
  });
}

/** Twenty's cloud: the app on a workspace's own name, the API on api.twenty.com. */
const TWENTY_CLOUD = '.twenty.com';

/**
 * Two host names that may share the key: the same name, or both on Twenty's cloud. Nothing else: a parent domain alone
 * isn't one site (`acme.co.uk` and `evil.co.uk`, two apps on one hosting platform).
 */
function sameSite(a: string, b: string): boolean {
  const bare = (host: string) => host.toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '');
  const [x, y] = [bare(a), bare(b)];
  return x === y || (x.endsWith(TWENTY_CLOUD) && y.endsWith(TWENTY_CLOUD));
}

/** The longest word of a company name, to search by: the name is then compared as Desk compares names. */
const searchWord = (name: string): string => (name.match(/[\p{L}\p{N}]+/gu) ?? []).reduce((longest, word) => (word.length > longest.length ? word : longest), '');

// ----------------------------------------------------------------------------------------------------------------------
// Totals: Twenty adds up itself (live check 2026-11-30, fixtures/totals-*.json). `POST /graphql`, with the key the /rest
// calls carry, `opportunitiesGroupBy` grouped by the amount's currency: one row per currency, its count and its sum of
// micros; `[null]` the deals with no amount. One root a request (two are refused), so one request a total. The trash never
// counts. A stage value Twenty doesn't have fails the whole call (Ruling H): only stages Twenty's deals are at are sent.

/** A day Desk sends, as `YYYY-MM-DD`, one the calendar has (2026-02-30 and 2026-13-01 are none). */
const isDay = (day: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const at = Date.parse(`${day}T00:00:00.000Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day);
};
/**
 * A value Desk writes into a query as it is, unquoted, as GraphQL writes an enum value: a name in GraphQL's sense. Every
 * stage value of Twenty's is one (its stages are an enum); nothing else can reach the query's text.
 */
const ENUM_NAME = /^[_A-Za-z][_0-9A-Za-z]*$/;
/** The first and the last millisecond of a day, as Twenty's close dates are compared: as `dealOf` reads them, in UTC. */
const startOfDay = (day: string) => `"${day}T00:00:00.000Z"`;
const endOfDay = (day: string) => `"${day}T23:59:59.999Z"`;
const atStages = (stages: readonly string[]) => `{stage: {in: [${stages.join(', ')}]}}`;
/**
 * One total: the deals that meet every filter, by currency, with their sums and the count of those with an amount
 * (`sums`; `countNotEmptyAmount`, live check totals-count-not-empty-amount.json), or counted only.
 */
const totalQuery = (filters: readonly string[], sums: boolean) => `{ opportunitiesGroupBy(groupBy: [{amount: {currencyCode: true}}], filter: {and: [${
  filters.join(', ')}]}) { groupByDimensionValues totalCount${sums ? ' sumAmountAmountMicros countNotEmptyAmount' : ''} } }`;
/** The stages Twenty's deals are at, the trash left out. */
const STAGES_IN_USE = '{ opportunitiesGroupBy(groupBy: [{stage: true}]) { groupByDimensionValues totalCount } }';

/**
 * One row of a group-by: its values (a currency, or a stage), its count, its sum of micros (null: none to add), and how
 * many of its deals have an amount (null: not asked, or an answer without it).
 */
interface Group { value: unknown; count: number; micros: number | null; priced: number | null }

/** A number Twenty gives, or a numeric text for a big one; null when it is neither. */
function numberOf(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.slice(0, TEXT_MAX)) : NaN;
  return Number.isFinite(value) ? value : null;
}

/** The rows of `opportunitiesGroupBy` (totals-won-range.json), each with its first value; null when the answer isn't one. */
function groupsOf(rows: unknown): Group[] | null {
  if (!Array.isArray(rows)) return null;
  const groups: Group[] = [];
  for (const raw of rows) {
    const row = asJson(raw);
    const values = row?.groupByDimensionValues;
    const count = numberOf(row?.totalCount);
    if (!Array.isArray(values) || count === null || !Number.isSafeInteger(count) || count < 0) return null;
    const sum = row!.sumAmountAmountMicros;
    const micros = sum === null || sum === undefined ? null : numberOf(sum);
    if (sum !== null && sum !== undefined && micros === null) return null;
    const amounts = row!.countNotEmptyAmount;
    const priced = amounts === null || amounts === undefined ? null : numberOf(amounts);
    if (amounts !== null && amounts !== undefined && (priced === null || !Number.isSafeInteger(priced) || priced < 0 || priced > count)) return null;
    groups.push({ value: values[0] ?? null, count, micros, priced });
  }
  return groups;
}

/**
 * A total of rows by currency: every deal in the number; the sums in `currency` (any case) in the value; the deals of
 * another currency that have an amount in `otherCurrency` (`priced`, final wave S4; an answer without it: every deal of
 * a currency with a sum). No currency, or no amount (one cleared by hand keeps its currency in Twenty), is no amount:
 * the number only, as `dealOf` reads such a deal.
 */
function totalOf(groups: readonly Group[], currency: string): CrmTotal {
  let deals = 0;
  let micros = 0;
  let otherCurrency = 0;
  for (const group of groups) {
    deals += group.count;
    const code = typeof group.value === 'string' ? group.value.trim().toUpperCase() : '';
    if (code === '' || group.micros === null) continue;
    if (code === currency) micros += group.micros;
    else otherCurrency += group.priced ?? group.count;
  }
  return { deals, value: micros / 1_000_000, otherCurrency };
}

/**
 * Twenty's GraphQL errors (it answers them with 200: totals-unknown-stage.json) in Desk's words, never its own: the key
 * refused, a request refused (an unknown stage, two roots). A key Twenty doesn't take is FORBIDDEN on /graphql (live
 * check: totals-bad-key.json), so FORBIDDEN and UNAUTHENTICATED are both `auth` (Ruling M): the key is asked for again.
 */
function graphFailureOf(errors: readonly unknown[]): CrmFailure {
  const codes = errors.map((error) => text(asJson(asJson(error)?.extensions)?.code));
  if (codes.includes('UNAUTHENTICATED') || codes.includes('FORBIDDEN')) return fail('auth', COPY.CRM_KEY_REFUSED(NAME));
  if (codes.some((code) => code === 'BAD_USER_INPUT' || code === 'GRAPHQL_VALIDATION_FAILED' || code === 'GRAPHQL_PARSE_FAILED')) {
    return fail('invalid', COPY.CRM_UNREACHABLE(NAME));
  }
  return unreachable();
}

export function createTwentyAdapter(options: TwentyOptions): CrmAdapter {
  const typed = withoutSlash(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? CRM_CALL_TIMEOUT_MS;
  /** What `inspect` says of the key: not known until a setup tried to change the data model. */
  let mayChangeModel: boolean | null = null;
  let config: Promise<CrmResult<{ version: string; api: string }>> | null = null;

  /** One call; never longer than what is left of its read's deadline, so no call waits past it. */
  const send = (url: string, method: CrmMethod, init: { key: boolean; body?: unknown; maxBytes?: number; left?: Left }) => crmRequest(url, {
    method, headers: init.key ? { authorization: `Bearer ${options.key}` } : {}, ...(init.body === undefined ? {} : { body: init.body }),
    timeoutMs: Math.max(1, Math.min(timeoutMs, (init.left ?? NO_DEADLINE)())), allowPrivate: options.allowPrivate, maxBytes: init.maxBytes ?? MAX_BYTES,
    ...(options.resolve ? { resolve: options.resolve } : {}),
  });

  /** client-config, once per adapter (Ruling H): the version, and where the API is (`apiOf`). A failure to reach it is tried again. */
  function ready(left: Left = NO_DEADLINE): Promise<CrmResult<{ version: string; api: string }>> {
    config ??= readConfig(left).then((out) => {
      if (!out.ok && (out.error === 'unavailable' || out.error === 'not_found')) config = null;
      return out;
    });
    return config;
  }

  async function readConfig(left: Left): Promise<CrmResult<{ version: string; api: string }>> {
    const res = await send(`${typed}/client-config`, 'GET', { key: false, left });
    if (!succeeded(res) || !('json' in res)) return failureOf(res);
    const body = asJson(res.json);
    const raw = text(body?.appVersion)?.trim() ?? '';
    if (raw === '') return unreachable();
    const version = raw.replace(/^v/i, '');
    if (!atLeastOldest(version)) return fail('old_version', COPY.CRM_OLD_VERSION(NAME, version));
    return ok({ version, api: apiOf(text(body?.serverUrl)?.trim() ?? '') });
  }

  /**
   * Where the /rest calls go, with the key: the API address client-config names, only on the typed address's own host
   * name or, both on Twenty's cloud, on another `*.twenty.com` name (`sameSite`), and in a form the typed one could have (http(s),
   * https unless allowed, no user name). Anything else, a Twenty left on `SERVER_URL=http://localhost:3000` among them,
   * gets the typed address: the key never goes to another site. crmRequest's guard checks the address at each call.
   */
  function apiOf(server: string): string {
    let named: URL;
    let own: URL;
    try {
      named = new URL(server);
      own = new URL(typed);
    } catch {
      return typed;
    }
    const allowed = named.protocol === 'https:' || (options.allowPrivate && named.protocol === 'http:');
    if (!allowed || named.username !== '' || named.password !== '' || !sameSite(named.hostname, own.hostname)) return typed;
    return withoutSlash(server);
  }

  /**
   * One call to the API (/rest, /graphql) with the key, after client-config. Gives the raw answer, for a caller that reads a
   * refusal. Past its read's deadline (`left`), before either call, `unavailable` without asking.
   */
  async function restRaw(
    method: CrmMethod, path: string, body?: unknown, maxBytes?: number, left: Left = NO_DEADLINE,
  ): Promise<CrmResult<CrmResponse>> {
    if (left() <= 0) return unreachable();
    const cfg = await ready(left);
    if (!cfg.ok) return cfg;
    if (left() <= 0) return unreachable();
    return ok(await send(`${cfg.value.api}${path}`, method, { key: true, left, ...(body === undefined ? {} : { body }), ...(maxBytes ? { maxBytes } : {}) }));
  }

  async function rest(method: CrmMethod, path: string, body?: unknown, maxBytes?: number, left: Left = NO_DEADLINE): Promise<CrmResult<unknown>> {
    const out = await restRaw(method, path, body, maxBytes, left);
    if (!out.ok) return out;
    return succeeded(out.value) && 'json' in out.value ? ok(out.value.json) : failureOf(out.value);
  }

  /**
   * One group-by of opportunities (`gql`, a query of one root) through `POST /graphql`, to the API's address as the /rest
   * calls: its rows. An answer with errors is never part of a total, rows beside them or not.
   */
  async function groupBy(gql: string, left: Left): Promise<CrmResult<Group[]>> {
    const out = await restRaw('POST', '/graphql', { query: gql }, undefined, left);
    if (!out.ok) return out;
    if (!succeeded(out.value) || !('json' in out.value)) return failureOf(out.value);
    const body = asJson(out.value.json);
    if (Array.isArray(body?.errors) && body.errors.length > 0) return graphFailureOf(body.errors);
    const groups = groupsOf(asJson(body?.data)?.opportunitiesGroupBy);
    return groups === null ? unreachable() : ok(groups);
  }

  /** The opportunity and company objects, the stage field and the field partner. */
  async function readModel(left: Left): Promise<CrmResult<Model>> {
    const objects: Json[] = [];
    let after: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const out = await rest('GET', `/rest/metadata/objects${after === null ? '' : `?${query({ starting_after: after })}`}`, undefined, MODEL_MAX_BYTES, left);
      if (!out.ok) return out;
      const body = asJson(out.value);
      if (!Array.isArray(body?.data)) return unreachable();
      objects.push(...body.data.map(asJson).filter((o): o is Json => o !== null));
      const info = asJson(body.pageInfo);
      const found = ['opportunity', 'company'].every((name) => objects.some((o) => o.nameSingular === name));
      if (found || info?.hasNextPage !== true || text(info.endCursor) === null) break;
      after = text(info.endCursor);
    }
    const opportunity = objects.find((o) => o.nameSingular === 'opportunity');
    const company = objects.find((o) => o.nameSingular === 'company');
    const opportunityId = text(opportunity?.id);
    const companyId = text(company?.id);
    const fields = Array.isArray(opportunity?.fields) ? opportunity.fields.map(asJson).filter((f): f is Json => f !== null) : [];
    const stage = fields.find((f) => f.name === 'stage' && f.type === 'SELECT');
    const stageFieldId = text(stage?.id);
    if (opportunityId === null || companyId === null || stageFieldId === null) return fail('not_found', COPY.CRM_UNREACHABLE(NAME));
    const options = Array.isArray(stage!.options) ? stage!.options.map(asJson).filter((o): o is Json => o !== null) : [];
    return ok({ opportunityId, companyId, stageFieldId, options, partnerLink: partnerLinkOf(fields.find((f) => f.name === PARTNER_FIELD.name), companyId) });
  }

  const stagesOf = (model: Model): CrmStage[] => model.options
    .map((o, i) => ({ value: text(o.value) ?? '', label: text(o.label) ?? '', position: typeof o.position === 'number' ? o.position : i }))
    .filter((s) => s.value !== '').sort((a, b) => a.position - b.position);

  const setupOf = (model: Model): CrmSetup => {
    const stages = stagesOf(model);
    return { partnerLink: model.partnerLink, stages, lostStage: stages.some((s) => s.value === LOST.value), mayChangeModel };
  };

  /**
   * One list of deals read from Twenty's pages, those after `cursor` kept. Twenty orders by microseconds and shows
   * milliseconds, so a deal may come after another of the same millisecond in Twenty's order and before it in Desk's:
   * `horizon` is the millisecond of the last deal read from an unfinished list, and only deals before it are certain.
   * Pages are read until `limit` of those are, or the list ends, or the read's deadline comes (`left`), or the read keeps
   * all it may (`room`, in characters, shared by both lists): then the list is unfinished, as after `limit`; before its
   * first page, `unavailable` at the deadline, and nothing certain with no room left.
   */
  async function collect(filter: string | null, cursor: CrmCursor | null, limit: number, left: Left, room: { left: number }):
    Promise<CrmResult<{ deals: CrmDeal[]; horizon: number | null }>> {
    const deals: CrmDeal[] = [];
    let after: string | null = null;
    let horizon = -Infinity;
    for (let page = 0; page < LIST_PAGES; page += 1) {
      if (room.left <= 0 || (page > 0 && left() <= 0)) break;
      const out = await rest('GET', `/rest/opportunities?${query({
        filter, order_by: 'updatedAt[AscNullsFirst]', depth: '1', limit: String(Math.min(PAGE, limit)), starting_after: after,
      })}`, undefined, undefined, left);
      if (!out.ok) return out;
      const list = pageOf(out.value, 'opportunities');
      if (list === null) return unreachable();
      for (const record of list.records) {
        const deal = dealOf(record);
        if (deal === null) continue;
        horizon = Math.max(horizon, time(deal.updatedAt));
        if (cursor === null || compare(deal, cursor) > 0) {
          deals.push(deal);
          room.left -= JSON.stringify(deal).length;
        }
      }
      if (!list.hasNextPage) return ok({ deals, horizon: null });
      if (list.endCursor === null) return unreachable();
      if (deals.filter((d) => time(d.updatedAt) < horizon).length >= limit) break;
      after = list.endCursor;
    }
    return ok({ deals, horizon });
  }

  /**
   * When a deal last moved to another stage, from its history: the newest entry that changed the stage. A history Twenty
   * can't give now is `unavailable` (or the error it gave); the caller leaves the date unknown, except for auth and address.
   */
  async function stageChangedAtOf(id: string, left: Left): Promise<CrmResult<string | null>> {
    const out = await rest('GET', `/rest/timelineActivities?${query({
      filter: `targetOpportunityId[eq]:"${id}"`, order_by: 'happensAt[DescNullsLast]', limit: String(HISTORY),
    })}`, undefined, undefined, left);
    return out.ok ? ok(stageChangeOf(out.value)) : out;
  }

  /**
   * One deal by its id (one Twenty can have, `ID`), with its company, partner and owner (depth=1), its stage date left
   * unknown. `GET /rest/opportunities/{id}` answers `{ data: { opportunity } }`, and 404 for a deal in the trash too (live
   * check): null.
   */
  async function dealById(id: string, left: Left): Promise<CrmResult<CrmDeal | null>> {
    const out = await restRaw('GET', `/rest/opportunities/${encodeURIComponent(id)}?${query({ depth: '1' })}`, undefined, undefined, left);
    if (!out.ok) return out;
    if (out.value.status === 404) return ok(null);
    if (!succeeded(out.value) || !('json' in out.value)) return failureOf(out.value);
    const record = asJson(asJson(asJson(out.value.json)?.data)?.opportunity);
    const deal = record === null ? null : dealOf(record);
    if (deal === null || deal.id !== id) return unreachable();
    return ok(deal.deletedAt === null ? deal : null);
  }

  return {
    kind: 'twenty',
    // A deal names its partner by a company (the field Partner); Twenty lists its trash in its changes, and refuses a
    // second company with one website (live check). It adds up its deals itself, in a few small calls (live check
    // 2026-11-30): its totals are read live, fresh for a minute (Rulings G, X), core's one limit (Ruling P).
    traits: { partners: 'companies', trashInChanges: true, uniqueWebsites: true, totalsFreshMs: CRM_TOTALS_FRESH_MS.twenty },

    async check(deadline) {
      const left = leftOf(deadline);
      if (left() <= 0) return unreachable();
      const cfg = await ready(left);
      if (!cfg.ok) return cfg;
      const out = await rest('GET', `/rest/opportunities?${query({ limit: '1' })}`, undefined, undefined, left);
      return out.ok ? ok({ version: cfg.value.version }) : out;
    },

    async inspect(deadline) {
      const model = await readModel(leftOf(deadline));
      return model.ok ? ok(setupOf(model.value)) : model;
    },

    // Each of its calls keeps the deadline: one it stops before leaves what was added, and a second setup adds the rest.
    async setUp(wanted, deadline) {
      const left = leftOf(deadline);
      const read = await readModel(left);
      if (!read.ok) return read;
      let model = read.value;
      let wrote = false;
      if (wanted.partnerLink && model.partnerLink === 'missing') {
        const out = await restRaw('POST', '/rest/metadata/fields', {
          objectMetadataId: model.opportunityId, type: 'RELATION', name: PARTNER_FIELD.name, label: PARTNER_FIELD.label, icon: PARTNER_FIELD.icon,
          description: PARTNER_FIELD.description, isNullable: true,
          relationCreationPayload: {
            type: 'MANY_TO_ONE', targetObjectMetadataId: model.companyId, targetFieldLabel: PARTNER_FIELD.targetFieldLabel, targetFieldIcon: PARTNER_FIELD.icon,
          },
        }, undefined, left);
        if (!out.ok) return out;
        if (succeeded(out.value)) wrote = true;
        else if (!nameTaken(out.value)) {
          if (out.value.status === 403) mayChangeModel = false;
          return failureOf(out.value);
        }
        // Made meanwhile, or made now: present only once its type is read again.
        const again = await readModel(left);
        if (!again.ok) return again;
        // A name Twenty says is taken by a field Desk can't see is one Desk can't use either.
        model = !wrote && again.value.partnerLink === 'missing' ? { ...again.value, partnerLink: 'wrong_type' } : again.value;
      }
      if (wanted.lostStage && !model.options.some((o) => o.value === LOST.value)) {
        const position = model.options.reduce((next, o) => (typeof o.position === 'number' ? Math.max(next, o.position + 1) : next), model.options.length);
        // Every option sent back as it is, with its id: Twenty keeps those it gets, and only those.
        const out = await restRaw('PATCH', `/rest/metadata/fields/${encodeURIComponent(model.stageFieldId)}`, {
          options: [...model.options, { label: LOST.label, value: LOST.value, position, color: LOST.color }],
        }, undefined, left);
        if (!out.ok) return out;
        if (!succeeded(out.value)) {
          if (out.value.status === 403) mayChangeModel = false;
          return failureOf(out.value);
        }
        wrote = true;
        const again = await readModel(left);
        if (!again.ok) return again;
        model = again.value;
      }
      if (wrote) mayChangeModel = true;
      return ok(setupOf(model));
    },

    async findCompanies({ website, name }, deadline) {
      const left = leftOf(deadline);
      if (left() <= 0) return unreachable();
      const cfg = await ready(left);
      if (!cfg.ok) return cfg;
      const domain = domainOf(website);
      const key = companyKey(name);
      const word = searchWord(name);
      const searches = [
        ...(domain === null ? [] : [`domainName.primaryLinkUrl[ilike]:"%${domain}%"`]),
        ...(key === '' || word === '' ? [] : [`name[ilike]:"%${word}%"`]),
      ];
      const found = new Map<string, CrmCompany>();
      for (const filter of searches) {
        const out = await rest('GET', `/rest/companies?${query({ filter, limit: '60' })}`, undefined, undefined, left);
        if (!out.ok) return out;
        const list = pageOf(out.value, 'companies');
        if (list === null) return unreachable();
        for (const record of list.records) {
          const company = companyOf(record);
          if (company === null || found.has(company.id)) continue;
          if ((domain !== null && domainOf(company.website) === domain) || (key !== '' && companyKey(company.name) === key)) found.set(company.id, company);
        }
      }
      return ok([...found.values()]);
    },

    async searchCompanies(name, deadline) {
      const left = leftOf(deadline);
      if (left() <= 0) return unreachable();
      // Letters and digits only: nothing a person types can reach Twenty's filter but words, each one a LIKE.
      const words = (name.match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, SEARCH_WORDS);
      if (words.length === 0) return ok([]);
      const likes = words.map((word) => `name[ilike]:"%${word}%"`);
      const filter = likes.length === 1 ? likes[0]! : `and(${likes.join(',')})`;
      // One page as a rule; a Twenty whose pages are smaller is asked for the next, until there are 20.
      const found: CrmCompany[] = [];
      let after: string | null = null;
      for (let page = 0; page < SEARCH_MAX && found.length < SEARCH_MAX; page += 1) {
        const out = await rest('GET', `/rest/companies?${query({ filter, limit: String(SEARCH_MAX - found.length), starting_after: after })}`, undefined, undefined, left);
        if (!out.ok) return out;
        const list = pageOf(out.value, 'companies');
        if (list === null) return unreachable();
        for (const record of list.records) {
          const company = companyOf(record);
          if (company !== null && !found.some((other) => other.id === company.id)) found.push(company);
        }
        if (!list.hasNextPage || list.endCursor === null) break;
        after = list.endCursor;
      }
      return ok(found.slice(0, SEARCH_MAX).sort((a, b) => a.name.localeCompare(b.name)));
    },

    async changedSince(cursor, limit, deadline, options) {
      const started = Date.now();
      const left = leftOf(deadline);
      if (left() <= 0) return unreachable();
      const cfg = await ready(left);
      if (!cfg.ok) return cfg;
      const take = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 1;
      const from = cursor !== null && Number.isFinite(time(cursor.updatedAt)) ? cursor : null;
      // A millisecond early: Twenty keeps microseconds, so a deal shown at the cursor's millisecond may lie just before it.
      const since = from === null ? null : new Date(time(from.updatedAt) - 1).toISOString();
      const room = { left: READ_MAX_BYTES };
      const empty = ok({ deals: [] as CrmDeal[], horizon: null });
      // Two lists (Ruling D): a normal list never holds a deal in the trash; one in the trash shows only when asked for.
      // The trash first: a deal changed while the lists are read then comes with the second, so the cursor never passes
      // a change it didn't read. A deal moved to the trash meanwhile is read next time, or by the full pass at the latest.
      // A first walk (`partnersOnly`) reads the live list only, of the deals that name a partner (B-I2).
      const partners = options?.partnersOnly === true;
      const trashed = partners ? empty
        : await collect(since === null ? 'deletedAt[is]:NOT_NULL' : `and(deletedAt[is]:NOT_NULL,updatedAt[gte]:"${since}")`, from, take, left, room);
      if (!trashed.ok) return trashed;
      const changed = since === null ? null : `updatedAt[gte]:"${since}"`;
      const filter = !partners ? changed : changed === null ? 'partnerId[is]:NOT_NULL' : `and(partnerId[is]:NOT_NULL,${changed})`;
      const live = await collect(filter, from, take, left, room);
      if (!live.ok) return live;

      // A deal taken out of the trash between the two reads is in both: its later state wins.
      const latest = new Map<string, CrmDeal>();
      for (const deal of [...trashed.value.deals, ...live.value.deals]) {
        const known = latest.get(deal.id);
        if (known === undefined || compare(deal, known) > 0) latest.set(deal.id, deal);
      }
      const horizons = [trashed.value.horizon, live.value.horizon].filter((h): h is number => h !== null);
      const certain = horizons.length === 0 ? Infinity : Math.min(...horizons);
      const merged = [...latest.values()].sort(compare);
      const page = merged.filter((deal) => time(deal.updatedAt) < certain).slice(0, take);
      const more = merged.length > page.length || horizons.length > 0;
      const last = page.at(-1);
      if (more && last === undefined) return unreachable();

      // When each deal last moved stage: at most one call per deal on the page, only for those that name a partner and
      // aren't in the trash (Desk reads no other's stage). A history Twenty can't give now, or past the read's deadline,
      // leaves the date unknown, and the rest of the page asks no more, so a busy Twenty isn't asked again and again.
      let history = true;
      for (const deal of page) {
        if (!history || deal.deletedAt !== null || deal.partnerCompanyIds.length === 0 || !ID.test(deal.id)) continue;
        const out = await stageChangedAtOf(deal.id, left);
        if (!out.ok) {
          if (out.error === 'auth' || out.error === 'address') return out;
          history = false;
          continue;
        }
        deal.stageChangedAt = out.value;
      }
      const next = more && last ? { updatedAt: last.updatedAt, id: last.id } : null;
      // A walk's last page: every partner deal changed before the read began was given (Ruling 31).
      const caughtUp = partners && next === null ? { caughtUp: { updatedAt: new Date(started - CAUGHT_UP_MARGIN_MS).toISOString(), id: LOWEST_ID } } : {};
      return ok({ deals: page, next, ...caughtUp });
    },

    async deal(id, deadline) {
      if (!ID.test(id)) return ok(null);
      const left = leftOf(deadline);
      const out = await dealById(id, left);
      if (!out.ok || out.value === null) return out;
      const deal = out.value;
      // Its stage date as a list's deal gets it: only for a deal that names a partner, and best effort (the deadline too).
      if (deal.partnerCompanyIds.length > 0) {
        const history = await stageChangedAtOf(deal.id, left);
        if (history.ok) deal.stageChangedAt = history.value;
        else if (history.error === 'auth' || history.error === 'address') return history;
      }
      return ok(deal);
    },

    async partnerDealIds(deadline) {
      const left = leftOf(deadline);
      const ids = new Set<string>();
      // The ids kept, in characters: past READ_MAX_BYTES the list is never part of it, so `unavailable` (B-I3).
      let kept = 0;
      let after: string | null = null;
      for (let page = 0; page < ID_PAGES; page += 1) {
        // Past the deadline, `unavailable` (rest): never part of the list.
        const out = await rest('GET', `/rest/opportunities?${query({
          filter: 'partnerId[is]:NOT_NULL', order_by: 'updatedAt[AscNullsFirst]', limit: String(PAGE), starting_after: after,
        })}`, undefined, undefined, left);
        if (!out.ok) return out;
        const list = pageOf(out.value, 'opportunities');
        if (list === null) return unreachable();
        for (const record of list.records) {
          const id = field(record.id);
          if (id === null || field(record.partnerId) === null || field(record.deletedAt) !== null || ids.has(id)) continue;
          ids.add(id);
          kept += id.length;
        }
        if (kept > READ_MAX_BYTES) return unreachable();
        if (!list.hasNextPage) return ok([...ids]);
        if (list.endCursor === null) return unreachable();
        after = list.endCursor;
      }
      // Never part of the list: the full pass would take what it didn't see for removed.
      return unreachable();
    },

    // The writes, and the read of a company's deals they go with. Every id Desk sends is one Twenty can have (`ID`), else
    // `not_found` without a call.

    /**
     * One page as a rule; a Twenty whose pages are smaller is asked for the next, until there are 20. Each deal's stage
     * date is left unknown [builder's call]: its history would cost a call a deal, 20 more, and no caller shows it. Costs
     * if wrong: a call per deal, when one needs it.
     */
    async dealsAt(companyId, deadline) {
      if (!ID.test(companyId)) return notFound();
      const left = leftOf(deadline);
      const found: CrmDealAt[] = [];
      let after: string | null = null;
      for (let page = 0; page < DEALS_AT_MAX && found.length < DEALS_AT_MAX; page += 1) {
        // Live check 2026-11-29 (opportunities-at-company.json): answers as list-page1.json does, and `partner`
        // (depth=1) is the related company with its `name`.
        const out = await rest('GET', `/rest/opportunities?${query({
          filter: `companyId[eq]:"${companyId}"`, depth: '1', order_by: 'updatedAt[DescNullsLast]', limit: String(DEALS_AT_MAX - found.length),
          starting_after: after,
        })}`, undefined, undefined, left);
        if (!out.ok) return out;
        const list = pageOf(out.value, 'opportunities');
        if (list === null) return unreachable();
        for (const record of list.records) {
          const deal = dealOf(record);
          if (deal === null || deal.deletedAt !== null || deal.company?.id !== companyId || found.some((other) => other.id === deal.id)) continue;
          found.push({ ...deal, partnerName: deal.partnerCompanyIds.length === 0 ? '' : field(asJson(record.partner)?.name) ?? '' });
        }
        if (!list.hasNextPage || list.endCursor === null) break;
        after = list.endCursor;
      }
      return ok(found.sort((a, b) => compare(b, a)).slice(0, DEALS_AT_MAX));
    },

    // Twenty keeps a website without its scheme or `www.` (live check); a company with none is sent without one.
    async createCompany({ name, website }, deadline) {
      const domain = domainOf(website);
      // Live check 2026-11-29 (create-company-no-domain.json, ...-second.json): sent without `domainName`, a company is made with none (201), and several can be.
      const body = { name, ...(domain === null ? {} : { domainName: { primaryLinkUrl: domain } }) };
      const out = await restRaw('POST', '/rest/companies', body, undefined, leftOf(deadline));
      if (!out.ok) return out;
      // Its website is taken, by a company in the trash as a rule: the caller looked for a live one first.
      if (domain !== null && duplicateEntry(out.value)) return fail('conflict', COPY.CRM_IN_TRASH(NAME, domain));
      if (!succeeded(out.value) || !('json' in out.value)) return failureOf(out.value);
      const record = written(out.value.json, 'createCompany');
      const company = record === null ? null : companyOf(record);
      return company === null ? unreachable() : ok(company);
    },

    /**
     * Only what Desk names (the plan): the name, the stage, the customer, the partner and the amount in whole micros;
     * no owner, no close date. Then read back once (depth=1) for the customer's and the partner's names: should that
     * read fail, the deal Twenty answered is given (its company by id), so the caller can still move it to the trash.
     * An amount whose whole micros aren't a safe integer is refused (`invalid`) without a call (T4 M2): Twenty would get
     * another number than the one typed.
     */
    async createDeal(input, deadline) {
      if ((input.companyId !== null && !ID.test(input.companyId)) || !ID.test(input.partnerCompanyId)) return notFound();
      const micros = input.amount === null ? null : Math.round(input.amount.value * 1_000_000);
      if (micros !== null && !Number.isSafeInteger(micros)) return fail('invalid', COPY.CRM_UNREACHABLE(NAME));
      const left = leftOf(deadline);
      // Live check 2026-11-29 (create-opportunity-bare.json): sent without `companyId` or `amount`, a deal is made with none (201).
      const out = await restRaw('POST', '/rest/opportunities', {
        name: input.name, stage: input.stage, ...(input.companyId === null ? {} : { companyId: input.companyId }), partnerId: input.partnerCompanyId,
        ...(input.amount === null ? {} : { amount: { amountMicros: micros, currencyCode: input.amount.currency } }),
      }, undefined, left);
      if (!out.ok) return out;
      if (!succeeded(out.value) || !('json' in out.value)) return failureOf(out.value);
      const record = written(out.value.json, 'createOpportunity');
      const made = record === null ? null : dealOf(record);
      if (made === null || !ID.test(made.id)) {
        // Twenty took it, but gave no deal Desk can read (T4 M1). With an id of Twenty's, that deal is read once, so the
        // caller can still undo it; else as a call whose answer never came.
        const id = record === null ? null : field(record.id);
        if (id === null || !ID.test(id)) return unreachable();
        const found = await dealById(id, left);
        return found.ok && found.value !== null ? ok(found.value) : unreachable();
      }
      // A new deal hasn't moved stage: its history has only its creation (timeline.json), so no call for it.
      const back = await dealById(made.id, left);
      return ok(back.ok && back.value !== null ? back.value : made);
    },

    /**
     * The deal as Twenty answers the change: its company by id only, its stage date unknown [builder's call]; the
     * caller reads it again when it needs more. Costs if wrong: a call more for a caller that shows the company's name.
     */
    async setPartner(dealId, partnerCompanyId, deadline) {
      if (!ID.test(dealId) || (partnerCompanyId !== null && !ID.test(partnerCompanyId))) return notFound();
      // Live check 2026-11-29 (clear-partner.json, patch-missing.json): `{ partnerId: null }` clears the partner and answers
      // as any change; a missing deal is a 404, and one in the trash is changed and answered with its `deletedAt` set.
      const out = await rest('PATCH', `/rest/opportunities/${encodeURIComponent(dealId)}`, { partnerId: partnerCompanyId }, undefined, leftOf(deadline));
      if (!out.ok) return out;
      const record = written(out.value, 'updateOpportunity');
      const deal = record === null ? null : dealOf(record);
      if (deal === null || deal.id !== dealId) return unreachable();
      return deal.deletedAt === null ? ok(deal) : notFound();
    },

    /**
     * Only ever to Twenty's trash: without `soft_delete=true` Twenty deletes a deal for good (live check), and Desk never
     * does. Only the answer's status is read.
     */
    async trashDeal(dealId, deadline) {
      if (!ID.test(dealId)) return notFound();
      // Live check 2026-11-29 (soft-delete.json, soft-delete-again.json, soft-delete-missing.json): 200 (its body is
      // never read), and 404 for a deal Twenty doesn't have or has in the trash already.
      const out = await restRaw('DELETE', `/rest/opportunities/${encodeURIComponent(dealId)}?soft_delete=true`, undefined, undefined, leftOf(deadline));
      if (!out.ok) return out;
      return succeeded(out.value) ? ok(null) : failureOf(out.value);
    },

    /**
     * Twenty's own counts and sums (Ruling G), each total one group-by by currency, as the live check of 2026-11-30 asked
     * it, the trash never counted: first the stages Twenty's deals are at, then each range's won deals with a close date
     * from its first day to its last (today at the latest), the won deals with no close date or one after today, and the
     * open deals. Only a stage some deal is at is sent (Ruling H): Twenty refuses a stage it doesn't have, which fails the
     * whole call, and a stage no deal is at adds nothing [builder's call: one small call more instead of reading the data
     * model, up to 32 MB, at every read; costs if wrong, a Twenty whose group-by gave fewer stages than its deals are at
     * would leave the others' deals out]. A range after today, or no stage to count, asks nothing. Any call that fails
     * fails the totals; nothing of a deal is kept but the numbers.
     */
    async totals(query, deadline) {
      if (![query.today, ...query.ranges.flatMap((range) => [range.from, range.to])].every(isDay)) return fail('invalid', COPY.CRM_UNREACHABLE(NAME));
      const left = leftOf(deadline);
      const currency = query.currency.trim().toUpperCase();
      const none = (): CrmTotal => ({ deals: 0, value: 0, otherCurrency: 0 });
      const named = (stages: readonly string[]) => [...new Set(stages)].filter((stage) => ENUM_NAME.test(stage));
      let won = named(query.wonStages);
      let open = named(query.openStages);
      if (won.length + open.length > 0) {
        const inUse = await groupBy(STAGES_IN_USE, left);
        if (!inUse.ok) return inUse;
        const stages = new Set(inUse.value.map((group) => group.value));
        won = won.filter((stage) => stages.has(stage));
        open = open.filter((stage) => stages.has(stage));
      }

      const ranges: Array<[string, CrmTotal]> = [];
      for (const range of query.ranges) {
        const to = range.to < query.today ? range.to : query.today;
        if (won.length === 0 || range.from > to) {
          ranges.push([range.key, none()]);
          continue;
        }
        const out = await groupBy(totalQuery([atStages(won), `{closeDate: {gte: ${startOfDay(range.from)}}}`, `{closeDate: {lte: ${endOfDay(to)}}}`], true), left);
        if (!out.ok) return out;
        ranges.push([range.key, totalOf(out.value, currency)]);
      }
      let undated = 0;
      if (won.length > 0) {
        const out = await groupBy(totalQuery([atStages(won), `{or: [{closeDate: {is: NULL}}, {closeDate: {gt: ${endOfDay(query.today)}}}]}`], false), left);
        if (!out.ok) return out;
        undated = out.value.reduce((sum, group) => sum + group.count, 0);
      }
      let openTotal = none();
      if (open.length > 0) {
        const out = await groupBy(totalQuery([atStages(open)], true), left);
        if (!out.ok) return out;
        openTotal = totalOf(out.value, currency);
      }
      return ok({ won: Object.fromEntries(ranges), open: openTotal, undated });
    },

    dealUrl: (id) => `${typed}/object/opportunity/${encodeURIComponent(id)}`,
  };
}
