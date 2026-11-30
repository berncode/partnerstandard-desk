// The HubSpot adapter: the CRM contract (core/crm/contract.ts) over HubSpot's date-versioned API (2026-09), as the live
// check of 2026-11-29 found it (fixtures/, live-check.md). A deal names its partner by a choice of a dropdown field:
// Desk's own (`partnerstandard_desk_partner`) or the account's. Every call goes through crmRequest to
// https://api.hubapi.com only (another address only with `allowPrivate`: the tests and the e2e), with the key; the key
// goes into no answer and no message: failures carry the copy texts.
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import {
  companyKey, CRM_TOTALS_FRESH_MS, domainOf, pipelineOf, pipelineStageValue, putChoices, sameChoices, sameFieldLabel, type CrmAdapter,
  type CrmChoice, type CrmCompany, type CrmCursor, type CrmDeadline, type CrmDeal, type CrmDealAt, type CrmError, type CrmFailure, type CrmPipeline, type CrmResult, type CrmSetup,
  type CrmStage, type CrmTotal, type IsoDate,
} from '@partner-desk/core';
import { crmRequest, type CrmMethod, type CrmResponse } from '../request';
import { CRM_CALL_TIMEOUT_MS } from '../twenty/adapter';

export interface HubSpotOptions {
  key: string;
  /** The deal field Desk uses, by its internal name, as the connection keeps it (Ruling 1); null: Desk's own. */
  partnerField: string | null;
  /** Where the account opens, as `check` gave it: `https://<uiDomain>/contacts/<portalId>`. */
  home: string;
  /** HubSpot's API, https://api.hubapi.com by default. Another only with `allowPrivate`: the tests and the e2e. */
  apiUrl?: string;
  /** The tests and the e2e: another API address, http and private addresses. Hosted: never. */
  allowPrivate: boolean;
  /** Each call at most; by default as Twenty's. */
  timeoutMs?: number;
  /** Replaces DNS in tests. */
  resolve?: (host: string) => Promise<string[]>;
  /** The clock a change's settling is measured on (Ruling 19); Date.now by default. */
  now?: () => number;
  /** How many deals one search finds at most: HubSpot's 10,000 by default; the tests set fewer, as their test server does. */
  searchCap?: number;
}

const NAME = CRM_NAMES.hubspot;
const API_HOST = 'https://api.hubapi.com';
/** HubSpot's date-versioned API (live check): `check` gives it as the version. */
const VERSION = '2026-09';
const DEALS = `/crm/objects/${VERSION}/deals`;
const COMPANIES = `/crm/objects/${VERSION}/companies`;
const PROPERTIES = `/crm/properties/${VERSION}/deals`;
const PIPELINES = `/crm/pipelines/${VERSION}/deals`;
const OWNERS = `/crm/owners/${VERSION}`;
const ASSOCIATIONS = `/crm/associations/${VERSION}/deals/companies/batch/read`;
const ACCOUNT = `/account-info/${VERSION}/details`;
/** Lists a key's rights (live check 1, Ruling 6): the key in the body as well. */
const TOKEN_INFO = '/oauth/v2/private-apps/get/access-token-info';
/** The rights Desk needs, in the order a missing one is named (Ruling 6). */
const RIGHTS = [
  'crm.objects.deals.read', 'crm.objects.deals.write', 'crm.objects.companies.read', 'crm.objects.companies.write',
  'crm.schemas.deals.read', 'crm.schemas.deals.write', 'crm.objects.owners.read',
] as const;

/**
 * HubSpot's search shows a change a few seconds late (live check: 4 to 6): a read lists only deals changed at least a
 * minute before it, and its cursor never passes that time (Ruling 2).
 */
export const SETTLE_MS = 60_000;
/** An id below every id of HubSpot's (they are digits, compared as numbers): a cursor's at a time no deal is read at yet (Ruling 31). */
const LOWEST_ID = '0';
/** HubSpot's own pipeline, the Sales Pipeline every account has: its id (live check, pipelines.json). */
const DEFAULT_PIPELINE = 'default';
/** Searches at most five a second (HubSpot's limit; live check: a 429 past it), one adapter's 200 ms apart. */
const SEARCH_SPACING_MS = 200;
/** A search's largest page (live check: 201 is refused). */
const PAGE = 200;
/**
 * How many deals one search finds at most (HubSpot's documented limit; past it untested, live check 2026-11-30): a
 * totals search that reaches it is halved by its date window until each part finds fewer.
 */
const SEARCH_CAP = 10_000;
/**
 * Pages of one millisecond's deals at most, read past the cap [builder's call]: 100,000 deals at 200 a page, more than
 * any deadline Desk sets reaches. Costs if wrong: more at one millisecond are never part of the totals.
 */
const CROWDED_PAGES = 500;
/** Ids in one batch read. */
const BATCH = 100;
/** Ids in one batch read that asks for a property's history: HubSpot reads those 50 at a time. */
const HISTORY_BATCH = 50;
/** An answer's body at most, as Twenty's (final review, B-I3). */
const MAX_BYTES = 2 * 1024 * 1024;
/**
 * Every deal property of the account, the largest answer [builder's call]: read only on Settings (inspect, setUp), never
 * by the scheduled job. Costs if wrong: an account with more is unreachable at setup.
 */
const PROPERTIES_MAX_BYTES = 16 * 1024 * 1024;
/** The ids the full pass keeps at most, as Twenty's (B-I3): past it, never part of the list. */
const READ_MAX_BYTES = 8 * 1024 * 1024;
/** Every text read from HubSpot at most, as Twenty's (B-I3). */
const TEXT_MAX = 1_000;
/** A company search's words and answers at most (the contract). */
const SEARCH_WORDS = 5;
const SEARCH_MAX = 20;
/** Companies one company search asks for [builder's call]: more than the 20 kept, as those HubSpot finds are checked again. */
const COMPANY_PAGE = 100;
/** Pages of partner deals, as Twenty's [builder's call]: 20,000 partner deals; more fail the full pass rather than give part of it. */
const ID_PAGES = 100;
/** Owners a page, and pages of each list [builder's call]: 1,000 active and 1,000 archived owners. */
const OWNERS_PAGE = 100;
const OWNER_PAGES = 10;
/** A company's deals at most (the contract). */
const DEALS_AT_MAX = 20;
/** The association type from a deal to its primary company (live check). */
const PRIMARY = 5;

/** What Desk writes into the customer's HubSpot (owner, point 4). */
const DESK_FIELD = 'partnerstandard_desk_partner';
const DESK_GROUP = { name: 'partnerstandard_desk', label: 'PartnerStandard Desk' } as const;
const DESK_DESCRIPTION = 'Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.';
const MODIFIED = 'hs_lastmodifieddate';
const OBJECT_ID = 'hs_object_id';
/** The properties of a deal Desk reads, in the live check's order (deal-with-history.json), the field's last. */
const dealProperties = (field: string) => ['dealname', 'pipeline', 'dealstage', 'amount', 'deal_currency_code', 'closedate', 'hubspot_owner_id', MODIFIED, field];

type Json = Record<string, unknown>;
const asJson = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null);
const jsons = (value: unknown): Json[] => (Array.isArray(value) ? value.map(asJson).filter((v): v is Json => v !== null) : []);
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
/** A text read from HubSpot, cut to TEXT_MAX characters (B-I3). */
const field = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, TEXT_MAX) : null);
/** An id as text: HubSpot gives some as numbers (Ruling 15). */
const idOf = (value: unknown): string | null => {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
  return typeof value === 'string' && value !== '' ? value.slice(0, TEXT_MAX) : null;
};
/** A time HubSpot gives or takes: milliseconds (as a number or digits) or ISO text. NaN for none. */
const instant = (value: unknown): number => {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || value.trim() === '') return NaN;
  return /^\d+$/.test(value) ? Number(value) : Date.parse(value);
};
const ok = <T>(value: T): CrmResult<T> => ({ ok: true, value });
const fail = (error: CrmError, message: string, extra: Pick<CrmFailure, 'right' | 'currency'> = {}): CrmFailure => ({ ok: false, error, message, ...extra });
const unreachable = (): CrmFailure => fail('unavailable', COPY.CRM_UNREACHABLE(NAME));
const notFound = (): CrmFailure => fail('not_found', COPY.CRM_UNREACHABLE(NAME));
/** HubSpot refused what was sent; also a stage, a field or a currency Desk can't send. */
const refusedInput = (extra: Pick<CrmFailure, 'currency'> = {}): CrmFailure => fail('invalid', COPY.CRM_UNREACHABLE(NAME), extra);
const succeeded = (res: CrmResponse): boolean => res.status >= 200 && res.status < 300;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What is left of a call's deadline, in milliseconds on its own clock; Infinity without one. */
type Left = () => number;
const NO_DEADLINE: Left = () => Infinity;
const leftOf = (deadline: CrmDeadline | undefined): Left => (deadline === undefined ? NO_DEADLINE : () => deadline.until - (deadline.now ?? Date.now)());

/** The right a 403 names (live check 2, missing-scope.json): the first HubSpot lists. Only a scope's name, never other text. */
function rightOf(json: unknown): string | undefined {
  const body = asJson(json);
  if (body?.category !== 'MISSING_SCOPES') return undefined;
  const scopes = asJson(asJson(jsons(body.errors)[0]?.context))?.requiredGranularScopes;
  const right = Array.isArray(scopes) ? text(scopes[0]) : null;
  return right !== null && /^[a-z0-9._-]{1,200}$/i.test(right) ? right : undefined;
}

/** Why a call failed, in Desk's words; never HubSpot's own text, which may echo what was sent. */
function failureOf(res: CrmResponse): CrmFailure {
  if (res.status === 0 && 'reason' in res) return res.reason === 'address' ? fail('address', COPY.CRM_ADDRESS) : unreachable();
  if (res.status === 401) return fail('auth', COPY.CRM_KEY_REFUSED(NAME));
  if (res.status === 403) {
    const right = 'json' in res ? rightOf(res.json) : undefined;
    return fail('forbidden', COPY.CRM_KEY_REFUSED(NAME), right === undefined ? {} : { right });
  }
  if (res.status === 404) return notFound();
  if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return refusedInput();
  return unreachable();
}

/** An id Desk puts into a path: HubSpot's are digits, the tests' made-up ones letters and dashes too; anything else is none. */
const ID = /^[A-Za-z0-9_-]+$/;

/** hs_object_id's order, as HubSpot compares it (live check): as numbers when both are digits, else as text. */
function compareIds(a: string, b: string): number {
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    const x = a.replace(/^0+(?=\d)/, '');
    const y = b.replace(/^0+(?=\d)/, '');
    if (x.length !== y.length) return x.length - y.length;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A deal found by a search: its record, its id and when it last changed. */
interface Hit { record: Json; id: string; at: number }
const hitsOf = (records: Json[]): Hit[] => records.flatMap((record) => {
  const id = idOf(record.id);
  const at = instant(asJson(record.properties)?.[MODIFIED] ?? record.updatedAt);
  return id === null || !Number.isFinite(at) ? [] : [{ record, id, at }];
});
/** Desk's order: (`updatedAt`, `id`), the time as an instant, the id as HubSpot compares it. */
const byTimeThenId = (a: { at: number; id: string }, b: { at: number; id: string }) => a.at - b.at || compareIds(a.id, b.id);
const deskOrder = (a: CrmCursor, b: CrmCursor) => byTimeThenId({ at: Date.parse(a.updatedAt), id: a.id }, { at: Date.parse(b.updatedAt), id: b.id });

/** A dropdown Desk can name partners by: one choice of options the account keeps (not options from elsewhere, not locked). */
const isDropdown = (property: Json): boolean => property.type === 'enumeration' && property.fieldType === 'select' && property.externalOptions !== true
  && asJson(property.modificationMetadata)?.readOnlyDefinition !== true && property.calculated !== true;

/** A dropdown's options in HubSpot's order (displayOrder), those Desk can read. */
function optionsOf(property: Json): Json[] {
  return jsons(property.options).filter((o) => typeof o.value === 'string' && typeof o.label === 'string')
    .map((o, i) => ({ o, i, order: typeof o.displayOrder === 'number' ? o.displayOrder : Infinity }))
    .sort((a, b) => a.order - b.order || a.i - b.i).map(({ o }) => o);
}
/** Every option of a dropdown is one Desk can read (an object with a text value and label): else a put would drop one. */
const allReadable = (property: Json): boolean => !Array.isArray(property.options) || property.options.length === optionsOf(property).length;
const choiceOf = (option: Json): CrmChoice => ({ value: field(option.value) ?? '', label: field(option.label) ?? '', hidden: option.hidden === true });

/** A stage's outcome by its probability, text in HubSpot's answer (live check): 1 won, 0 lost, else open. */
function outcomeOf(probability: unknown): CrmStage['outcome'] {
  const value = typeof probability === 'number' ? probability : typeof probability === 'string' && probability.trim() !== '' ? Number(probability) : NaN;
  return value === 1 ? 'won' : value === 0 ? 'lost' : 'open';
}

/** HubSpot's own web addresses: app.hubspot.com, or a data center's, app-<region>.hubspot.com (live check: app-eu1). */
const UI_DOMAIN = /^app(-[a-z0-9]+)?\.hubspot\.com$/;

interface Account {
  portalId: string | null;
  uiDomain: string;
  /** May be a legacy name, `US/Eastern` (live check). */
  timeZone: string;
  /** The company currency, for a deal without its own. */
  currency: string;
  /** The company currency and the additional ones: the only ones a deal may have (Ruling 11). */
  currencies: string[];
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();
/** The day `value` (closedate) falls on in the account's time zone; UTC for a zone this runtime doesn't know. */
function dayOf(value: unknown, timeZone: string): IsoDate | null {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const at = instant(value);
  if (!Number.isFinite(at)) return null;
  let format = dayFormats.get(timeZone);
  if (format === undefined) {
    const options = { year: 'numeric', month: '2-digit', day: '2-digit' } as const;
    try {
      format = new Intl.DateTimeFormat('en-CA', { ...options, timeZone });
    } catch {
      format = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' });
    }
    dayFormats.set(timeZone, format);
  }
  const parts = format.formatToParts(new Date(at));
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const day = `${part('year')}-${part('month')}-${part('day')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

const DAY_MS = 86_400_000;
/** A time a JavaScript date can hold, so it goes into a filter as ISO text: HubSpot's own may be any number. */
const isInstant = (ms: number): boolean => !Number.isNaN(new Date(ms).getTime());
/** A day Desk sends, as `YYYY-MM-DD`, one the calendar has. */
const isDay = (day: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  // A month or a day out of range is no date at all (2026-13-01), or one of another month (2026-02-30).
  const at = Date.parse(`${day}T00:00:00.000Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().startsWith(day);
};
/**
 * The first millisecond of `day` in the account's time zone, as `dayOf` reads days: the instant the day begins there,
 * found by halving. Every time zone is within 14 hours of UTC, so two days before the day's noon in UTC it is an earlier
 * day there, and a day after, the day or a later one.
 */
function startOf(day: IsoDate, timeZone: string): number {
  const noon = Date.parse(`${day}T12:00:00.000Z`);
  let before = noon - 2 * DAY_MS;
  let start = noon + DAY_MS;
  while (start - before > 1) {
    const mid = before + Math.floor((start - before) / 2);
    if ((dayOf(mid, timeZone) ?? '') < day) before = mid;
    else start = mid;
  }
  return start;
}
/** The last millisecond of `day` in the account's time zone. */
const endOf = (day: IsoDate, timeZone: string): number => startOf(new Date(Date.parse(`${day}T12:00:00.000Z`) + DAY_MS).toISOString().slice(0, 10), timeZone) - 1;

/** A deal's amount in its currency, the account's when it has none (Ruling 11); null without an amount or a currency. */
function amountOf(props: Json, account: Account): { value: number; currency: string } | null {
  const raw = props.amount;
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.slice(0, TEXT_MAX)) : NaN;
  const own = field(props.deal_currency_code)?.trim() ?? '';
  const currency = own !== '' ? own : account.currency;
  return Number.isFinite(value) && currency !== '' ? { value, currency } : null;
}

/** A company as HubSpot answers it (companies-batch.json), its website the bare domain. */
function companyOf(record: Json): CrmCompany | null {
  const id = idOf(record.id);
  if (id === null) return null;
  const props = asJson(record.properties) ?? {};
  return { id, name: field(props.name) ?? '', website: domainOf(field(props.domain) ?? '') ?? '' };
}

/** A deal read from a record, its company and owner still to come. */
interface Base {
  deal: CrmDeal;
  ownerId: string | null;
  /** The deal's stage id within its pipeline, as its history has it. */
  stageId: string;
}

/**
 * A deal record (a search's, a batch read's, a read's, a change's answer) in Desk's shape. Null without an id or a time.
 * The value "" of the field is no partner (Ruling 13); a deal without a currency is in the account's (Ruling 11).
 */
function baseOf(record: Json, account: Account, partnerField: string): Base | null {
  const id = idOf(record.id);
  const props = asJson(record.properties) ?? {};
  const at = instant(props[MODIFIED] ?? record.updatedAt);
  if (id === null || !Number.isFinite(at)) return null;
  const pipeline = field(props.pipeline) ?? '';
  const stageId = field(props.dealstage) ?? '';
  const partner = field(props[partnerField]);
  return {
    deal: {
      id, name: field(props.dealname) ?? '', company: null, partnerCompanyIds: partner === null || partner === '' ? [] : [partner],
      stage: pipeline !== '' && stageId !== '' ? pipelineStageValue(pipeline, stageId) : '', stageChangedAt: null,
      amount: amountOf(props, account), closeDate: dayOf(props.closedate, account.timeZone), ownerName: '',
      updatedAt: new Date(at).toISOString(), deletedAt: null,
    },
    ownerId: idOf(props.hubspot_owner_id), stageId,
  };
}

/**
 * When a deal last moved to its stage, from the stage's history (newest first, live check): the oldest of the newest
 * entries with its stage now, so saving the same stage again moves nothing. Null when the newest isn't its stage.
 */
function stageChangeOf(entries: unknown, stageId: string): string | null {
  if (stageId === '') return null;
  const history = jsons(entries).map((e) => ({ value: field(e.value), at: instant(e.timestamp) })).filter((e) => Number.isFinite(e.at)).sort((a, b) => b.at - a.at);
  let since: number | null = null;
  for (const entry of history) {
    if (entry.value !== stageId) break;
    since = entry.at;
  }
  return since === null ? null : new Date(since).toISOString();
}

/** The primary company of a deal read with `associations=companies` (deal-with-history.json), else the first. */
function primaryOf(record: Json): string | null {
  const links = jsons(asJson(asJson(record.associations)?.companies)?.results);
  return idOf((links.find((link) => link.type === 'deal_to_company') ?? links[0])?.id);
}

/** The longest word of a company name, to search by: the name is then compared as Desk compares names. */
const searchWord = (name: string): string => (name.match(/[\p{L}\p{N}]+/gu) ?? []).reduce((longest, word) => (word.length > longest.length ? word : longest), '');

const chunks = <T>(list: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * Where the key goes: HubSpot's API, https://api.hubapi.com, written any way that is that address; any other only with
 * `allowPrivate`. Null: none, and every call answers `address` without a request.
 */
function apiOf(options: HubSpotOptions): string | null {
  const given = (options.apiUrl ?? API_HOST).trim().replace(/\/+$/, '');
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    return null;
  }
  if (url.origin === API_HOST && url.href === `${API_HOST}/` && url.username === '' && url.password === '') return API_HOST;
  return options.allowPrivate ? given : null;
}

/** One filter of a search: `value` for a comparison, `values` for `IN` (live check 2026-11-30). */
interface Filter { propertyName: string; operator: string; value?: string; values?: string[] }
interface Sort { propertyName: string; direction: 'ASCENDING' | 'DESCENDING' }
const BY_ID: Sort = { propertyName: OBJECT_ID, direction: 'ASCENDING' };
const BY_TIME: Sort = { propertyName: MODIFIED, direction: 'ASCENDING' };

/**
 * A totals search: its filters, and the date property (`by`) whose window it covers, in milliseconds with both ends
 * included; null leaves that end open. A search that reaches the cap is halved by this window.
 */
interface Part { filters: Filter[]; by: string; from: number | null; to: number | null }
/** The filters that keep a search to its window, the times as ISO text (live check). */
const windowOf = (part: Part): Filter[] => [
  ...(part.from === null ? [] : [{ propertyName: part.by, operator: 'GTE', value: new Date(part.from).toISOString() }]),
  ...(part.to === null ? [] : [{ propertyName: part.by, operator: 'LTE', value: new Date(part.to).toISOString() }]),
];
/**
 * The deals at `stages` (values `<pipeline id>:<stage id>`): `pipeline IN` and `dealstage IN` (live check), exact as a
 * stage id belongs to one pipeline. Null when no stage names both.
 */
function atStages(stages: readonly string[]): Filter[] | null {
  const pipelines = new Set<string>();
  const ids = new Set<string>();
  for (const value of stages) {
    const pipeline = pipelineOf(value);
    const stage = pipeline === null ? '' : value.slice(pipeline.length + 1);
    if (pipeline === null || pipeline === '' || stage === '') continue;
    pipelines.add(pipeline);
    ids.add(stage);
  }
  if (ids.size === 0) return null;
  return [{ propertyName: 'pipeline', operator: 'IN', values: [...pipelines] }, { propertyName: 'dealstage', operator: 'IN', values: [...ids] }];
}
const CLOSE = 'closedate';
const CREATED = 'createdate';

export function createHubSpotAdapter(options: HubSpotOptions): CrmAdapter {
  const api = apiOf(options);
  const timeoutMs = options.timeoutMs ?? CRM_CALL_TIMEOUT_MS;
  const now = options.now ?? Date.now;
  const cap = options.searchCap ?? SEARCH_CAP;
  const home = options.home.trim().replace(/\/+$/, '');
  /** The field Desk uses: the one a setup picked, else the connection's, else Desk's own. */
  let using: string | null = null;
  const fieldName = () => using ?? options.partnerField ?? DESK_FIELD;
  /** What `inspect` says of the key: not known until a setup tried to change the deal properties. */
  let mayChangeModel: boolean | null = null;
  /** When this adapter's next search may go (SEARCH_SPACING_MS), on the monotonic clock (performance.now). */
  let nextSearch = 0;
  let account: Promise<CrmResult<Account>> | null = null;

  /** One call with the key; past its deadline (`left`), `unavailable` without asking. The raw answer, for a caller that reads a refusal. */
  async function call(method: CrmMethod, path: string, body: unknown, left: Left, maxBytes = MAX_BYTES): Promise<CrmResult<CrmResponse>> {
    if (left() <= 0) return unreachable();
    if (api === null) return fail('address', COPY.CRM_ADDRESS);
    return ok(await crmRequest(`${api}${path}`, {
      method, headers: { authorization: `Bearer ${options.key}` }, ...(body === undefined ? {} : { body }),
      timeoutMs: Math.max(1, Math.min(timeoutMs, left())), allowPrivate: options.allowPrivate, maxBytes, ...(options.resolve ? { resolve: options.resolve } : {}),
    }));
  }
  /** One call whose answer is read: its JSON on success, else the failure. */
  async function json(method: CrmMethod, path: string, body: unknown, left: Left, maxBytes = MAX_BYTES): Promise<CrmResult<unknown>> {
    const out = await call(method, path, body, left, maxBytes);
    if (!out.ok) return out;
    return succeeded(out.value) && 'json' in out.value ? ok(out.value.json) : failureOf(out.value);
  }

  /** The account, once per adapter (Ruling 11): its home, time zone and currencies. A failure is tried again. */
  function accountOf(left: Left): Promise<CrmResult<Account>> {
    account ??= readAccount(left).then((out) => {
      if (!out.ok) account = null;
      return out;
    });
    return account;
  }
  async function readAccount(left: Left): Promise<CrmResult<Account>> {
    const out = await json('GET', ACCOUNT, undefined, left);
    if (!out.ok) return out;
    const body = asJson(out.value);
    if (body === null) return unreachable();
    const portal = body.portalId;
    const portalId = typeof portal === 'number' && Number.isSafeInteger(portal) && portal >= 0 ? String(portal)
      : typeof portal === 'string' && /^\d{1,20}$/.test(portal) ? portal : null;
    const currency = field(body.companyCurrency)?.trim() ?? '';
    const additional = Array.isArray(body.additionalCurrencies)
      ? body.additionalCurrencies.map((c) => field(c)?.trim() ?? '').filter((c) => c !== '') : [];
    return ok({
      portalId, uiDomain: (field(body.uiDomain) ?? '').toLowerCase(), timeZone: field(body.timeZone) ?? 'UTC', currency,
      currencies: [currency, ...additional].filter((c) => c !== ''),
    });
  }

  /**
   * One search, 200 ms after this adapter's last (five a second at most); its page, whether HubSpot has more, and how
   * many it found (`total`; NaN when it doesn't say). A wait that would reach past the deadline asks nothing: `unavailable`.
   */
  async function search(object: string, request: { filters: Filter[]; sort?: Sort; properties: string[]; limit: number }, left: Left):
    Promise<CrmResult<{ records: Json[]; more: boolean; total: number }>> {
    if (left() <= 0) return unreachable();
    // On the monotonic clock, so a wall clock set back never holds a search longer than the spacing.
    const at = performance.now();
    const slot = Math.max(at, nextSearch);
    const wait = slot - at;
    if (wait > 0 && wait >= left()) return unreachable();
    nextSearch = slot + SEARCH_SPACING_MS;
    if (wait > 0) await sleep(wait);
    const out = await json('POST', `${object}/search`, {
      filterGroups: request.filters.length === 0 ? [] : [{ filters: request.filters }], ...(request.sort ? { sorts: [request.sort] } : {}),
      properties: request.properties, limit: request.limit,
    }, left);
    if (!out.ok) return out;
    const body = asJson(out.value);
    if (!Array.isArray(body?.results)) return unreachable();
    const records = jsons(body.results);
    const total = typeof body.total === 'number' && Number.isSafeInteger(body.total) && body.total >= 0 ? body.total : NaN;
    return ok({ records, more: asJson(body.paging)?.next !== undefined || records.length >= request.limit, total });
  }

  /** The deal properties and the pipelines: what `inspect` and `setUp` answer from. */
  async function readModel(left: Left): Promise<CrmResult<{ properties: Json[]; pipelines: Json[] }>> {
    const props = await json('GET', PROPERTIES, undefined, left, PROPERTIES_MAX_BYTES);
    if (!props.ok) return props;
    const properties = asJson(props.value)?.results;
    if (!Array.isArray(properties)) return unreachable();
    const pipes = await json('GET', PIPELINES, undefined, left);
    if (!pipes.ok) return pipes;
    const pipelines = asJson(pipes.value)?.results;
    if (!Array.isArray(pipelines)) return unreachable();
    return ok({ properties: jsons(properties), pipelines: jsons(pipelines) });
  }

  /** The field Desk uses, and the account's own labeled Partner (Ruling 18: the field in use, theirs, wrong_type, missing). */
  function linkOf(properties: Json[]): Pick<CrmSetup, 'partnerLink' | 'partnerField'> {
    const named = (p: Json) => ({ name: field(p.name) ?? '', label: field(p.label) ?? '' });
    const inUse = properties.find((p) => p.name === fieldName());
    if (inUse !== undefined && isDropdown(inUse)) return { partnerLink: 'present', partnerField: { ...named(inUse), ours: inUse.name === DESK_FIELD } };
    const labeled = properties.filter((p) => sameFieldLabel(text(p.label) ?? '', 'Partner'));
    const found = labeled.find(isDropdown) ?? labeled[0];
    if (found === undefined) return { partnerLink: 'missing' };
    return { partnerLink: isDropdown(found) ? 'theirs' : 'wrong_type', partnerField: { ...named(found), ours: false } };
  }

  /** Every stage of every pipeline, in pipeline order then stage order (pipelines.json); HubSpot has Lost in every one. */
  function setupOf(model: { properties: Json[]; pipelines: Json[] }): CrmSetup {
    const ordered = <T extends Json>(list: T[]) => list.filter((x) => idOf(x.id) !== null && x.archived !== true)
      .map((x, i) => ({ x, i, order: typeof x.displayOrder === 'number' ? x.displayOrder : Infinity }))
      .sort((a, b) => a.order - b.order || a.i - b.i).map(({ x }) => x);
    const pipelines: CrmPipeline[] = [];
    const stages: CrmStage[] = [];
    for (const pipeline of ordered(model.pipelines)) {
      const id = idOf(pipeline.id)!;
      pipelines.push({ id, label: field(pipeline.label) ?? '', position: pipelines.length, ...(id === DEFAULT_PIPELINE ? { isDefault: true } : {}) });
      for (const stage of ordered(jsons(pipeline.stages))) {
        stages.push({
          value: pipelineStageValue(id, idOf(stage.id)!), label: field(stage.label) ?? '', position: stages.length, pipelineId: id,
          outcome: outcomeOf(asJson(stage.metadata)?.probability),
        });
      }
    }
    const { partnerLink, partnerField } = linkOf(model.properties);
    return { partnerLink, stages, lostStage: true, mayChangeModel, pipelines, ...(partnerField === undefined ? {} : { partnerField }) };
  }

  /**
   * The field Desk uses, as a dropdown: its options in order, and whether Desk can read every one (`readable`). `not_found`
   * before it is set up (or when it is no dropdown).
   */
  async function readField(left: Left): Promise<CrmResult<{ name: string; options: Json[]; readable: boolean }>> {
    const name = fieldName();
    const out = await call('GET', `${PROPERTIES}/${encodeURIComponent(name)}`, undefined, left);
    if (!out.ok) return out;
    if (out.value.status === 404) return notFound();
    if (!succeeded(out.value) || !('json' in out.value)) return failureOf(out.value);
    const property = asJson(out.value.json);
    if (property === null) return unreachable();
    return isDropdown(property) ? ok({ name, options: optionsOf(property), readable: allReadable(property) }) : notFound();
  }

  /** Each deal's company: the primary, else the first (associations.json, its ids numbers). */
  async function linksOf(ids: string[], left: Left): Promise<CrmResult<Map<string, string>>> {
    const links = new Map<string, string>();
    for (const part of chunks(ids, BATCH)) {
      // 207 with an entry for each deal without a company (live check): no failure.
      const out = await json('POST', ASSOCIATIONS, { inputs: part.map((id) => ({ id })) }, left);
      if (!out.ok) return out;
      const results = asJson(out.value)?.results;
      if (!Array.isArray(results)) return unreachable();
      for (const result of jsons(results)) {
        const from = idOf(asJson(result.from)?.id);
        const to = jsons(result.to);
        const primary = to.find((t) => jsons(t.associationTypes).some((type) => type.typeId === PRIMARY)) ?? to[0];
        const company = idOf(primary?.toObjectId);
        if (from !== null && company !== null) links.set(from, company);
      }
    }
    return ok(links);
  }

  /** Companies by their ids, with their names and domains (companies-batch.json). */
  async function companiesOf(ids: string[], left: Left): Promise<CrmResult<Map<string, CrmCompany>>> {
    const found = new Map<string, CrmCompany>();
    for (const part of chunks(ids, BATCH)) {
      const out = await json('POST', `${COMPANIES}/batch/read`, { properties: ['name', 'domain'], inputs: part.map((id) => ({ id })) }, left);
      if (!out.ok) return out;
      const results = asJson(out.value)?.results;
      if (!Array.isArray(results)) return unreachable();
      for (const company of jsons(results).map(companyOf)) if (company !== null) found.set(company.id, company);
    }
    return ok(found);
  }

  /**
   * The owners' names, from the owners list (owners.json) and, for an owner it lacks, the archived one (who left the
   * account): each list read once a call, only when a deal names an owner.
   */
  async function ownersOf(ids: Set<string>, left: Left): Promise<CrmResult<Map<string, string>>> {
    const names = new Map<string, string>();
    for (const archived of [false, true]) {
      if ([...ids].every((id) => names.has(id))) break;
      let after: string | null = null;
      for (let page = 0; page < OWNER_PAGES; page += 1) {
        const query = new URLSearchParams({ limit: String(OWNERS_PAGE), ...(after === null ? {} : { after }), ...(archived ? { archived: 'true' } : {}) });
        const out = await json('GET', `${OWNERS}?${query.toString()}`, undefined, left);
        if (!out.ok) return out;
        const body = asJson(out.value);
        if (!Array.isArray(body?.results)) return unreachable();
        for (const owner of jsons(body.results)) {
          const id = idOf(owner.id);
          const parts = [field(owner.firstName), field(owner.lastName)].filter((part): part is string => part !== null && part.trim() !== '');
          if (id !== null && !names.has(id)) names.set(id, parts.join(' ').trim());
        }
        after = text(asJson(asJson(body.paging)?.next)?.after);
        if (after === null) break;
      }
    }
    return ok(names);
  }

  /** The deals of `bases` with their customer (`links`, read when not given) and their owner's name. */
  async function withDetails(bases: Base[], links: Map<string, string> | null, left: Left): Promise<CrmResult<CrmDeal[]>> {
    if (bases.length === 0) return ok([]);
    let linked = links;
    if (linked === null) {
      const out = await linksOf(bases.map((b) => b.deal.id), left);
      if (!out.ok) return out;
      linked = out.value;
    }
    const companyIds = [...new Set(bases.map((b) => linked.get(b.deal.id)).filter((id): id is string => id !== undefined))];
    const companies = companyIds.length === 0 ? ok(new Map<string, CrmCompany>()) : await companiesOf(companyIds, left);
    if (!companies.ok) return companies;
    const ownerIds = new Set(bases.map((b) => b.ownerId).filter((id): id is string => id !== null));
    const owners = ownerIds.size === 0 ? ok(new Map<string, string>()) : await ownersOf(ownerIds, left);
    if (!owners.ok) return owners;
    return ok(bases.map((b) => {
      const companyId = linked.get(b.deal.id);
      return {
        ...b.deal, company: companyId === undefined ? null : companies.value.get(companyId) ?? { id: companyId, name: '', website: '' },
        ownerName: b.ownerId === null ? '' : owners.value.get(b.ownerId) ?? '',
      };
    }));
  }

  /**
   * When each deal that names a partner last moved stage (batch-history.json), as Twenty's: Desk reads no other's. Best
   * effort: a history HubSpot can't give now, or past the deadline, leaves the dates unknown; a refused key or address fails.
   */
  async function datedStages(deals: CrmDeal[], bases: Base[], left: Left): Promise<CrmResult<null>> {
    const partners = bases.filter((b) => b.deal.partnerCompanyIds.length > 0);
    const histories = new Map<string, unknown>();
    for (const part of chunks(partners.map((b) => b.deal.id), HISTORY_BATCH)) {
      if (left() <= 0) break;
      const out = await json('POST', `${DEALS}/batch/read`, { properties: ['dealstage', 'pipeline'], propertiesWithHistory: ['dealstage'], inputs: part.map((id) => ({ id })) }, left);
      if (!out.ok) {
        if (out.error === 'auth' || out.error === 'address') return out;
        break;
      }
      for (const record of jsons(asJson(out.value)?.results)) {
        const id = idOf(record.id);
        if (id !== null) histories.set(id, asJson(record.propertiesWithHistory)?.dealstage);
      }
    }
    const stageIds = new Map(partners.map((b) => [b.deal.id, b.stageId]));
    for (const deal of deals) {
      const stageId = stageIds.get(deal.id);
      if (stageId !== undefined && histories.has(deal.id)) deal.stageChangedAt = stageChangeOf(histories.get(deal.id), stageId);
    }
    return ok(null);
  }

  /**
   * The deals after `cursor` HubSpot is sure of (Ruling 2: changed a minute before the read at least), in Desk's order,
   * at most `take`, and whether more may follow. HubSpot sorts by one property only (live check), and deals of one
   * millisecond come in an order of its own: first the rest of the cursor's millisecond by id, then the later ones by
   * time. A page that would end inside one millisecond ends before it; a page that is one millisecond only is read by
   * id. A search that fails after another gave deals ends the page there (its deadline too); before, it is the answer.
   */
  async function gather(from: { at: number; id: string } | null, take: number, settled: number, partnersOnly: boolean, left: Left):
    Promise<CrmResult<{ hits: Hit[]; more: boolean }>> {
    const name = fieldName();
    const properties = dealProperties(name);
    // Every search: settled only (Ruling 2); a first walk (`partnersOnly`), only the deals with a choice.
    const extra: Filter[] = [
      { propertyName: MODIFIED, operator: 'LT', value: String(settled) }, ...(partnersOnly ? [{ propertyName: name, operator: 'HAS_PROPERTY' }] : []),
    ];
    const find = (filters: Filter[], sort: Sort, limit: number) => search(DEALS, { filters: [...filters, ...extra], sort, properties, limit }, left);
    // As HubSpot was asked, whatever it answers: after the cursor, and settled.
    const fits = (hit: Hit) => hit.at < settled && (from === null || byTimeThenId(hit, from) > 0);
    const hits: Hit[] = [];
    if (from !== null) {
      const same = await find([{ propertyName: MODIFIED, operator: 'EQ', value: String(from.at) }, { propertyName: OBJECT_ID, operator: 'GT', value: from.id }], BY_ID, take);
      if (!same.ok) return same;
      hits.push(...hitsOf(same.value.records).filter((h) => h.at === from.at && fits(h)).sort(byTimeThenId).slice(0, take));
      // More of the cursor's millisecond, but none Desk can read: never past them (a later search would skip them).
      if (same.value.more) return hits.length > 0 ? ok({ hits, more: true }) : unreachable();
    }
    const room = take - hits.length;
    if (left() <= 0) return hits.length > 0 ? ok({ hits, more: true }) : unreachable();
    const later = await find(from === null ? [] : [{ propertyName: MODIFIED, operator: 'GT', value: String(from.at) }], BY_TIME, Math.min(PAGE, room + 1));
    if (!later.ok) return hits.length > 0 ? ok({ hits, more: true }) : later;
    const found = hitsOf(later.value.records).filter((h) => (from === null || h.at > from.at) && fits(h)).sort(byTimeThenId);
    if (!later.value.more && found.length <= room) return ok({ hits: [...hits, ...found], more: false });
    const cut = found.slice(0, room);
    const last = cut.at(-1);
    if (last === undefined) return hits.length > 0 ? ok({ hits, more: true }) : unreachable();
    // The one after the page, when HubSpot gave it: at a later time, the page holds the whole of its last millisecond.
    const look = found[room];
    if (look !== undefined && look.at > last.at) return ok({ hits: [...hits, ...cut], more: true });
    const sure = cut.filter((h) => h.at < last.at);
    if (sure.length > 0) return ok({ hits: [...hits, ...sure], more: true });
    // The page is one millisecond only: by id.
    if (left() <= 0) return hits.length > 0 ? ok({ hits, more: true }) : unreachable();
    const one = await find([{ propertyName: MODIFIED, operator: 'EQ', value: String(last.at) }], BY_ID, room);
    if (!one.ok) return hits.length > 0 ? ok({ hits, more: true }) : one;
    const ids = hitsOf(one.value.records).filter((h) => h.at === last.at && fits(h)).sort(byTimeThenId).slice(0, room);
    return [...hits, ...ids].length > 0 ? ok({ hits: [...hits, ...ids], more: true }) : unreachable();
  }

  /** One deal by its id, with its history and companies (deal-with-history.json); null when HubSpot has none or deleted it. */
  async function dealById(id: string, left: Left): Promise<CrmResult<CrmDeal | null>> {
    if (!ID.test(id)) return ok(null);
    const acc = await accountOf(left);
    if (!acc.ok) return acc;
    const name = fieldName();
    const query = new URLSearchParams({ properties: dealProperties(name).join(','), propertiesWithHistory: 'dealstage', associations: 'companies' });
    const out = await call('GET', `${DEALS}/${encodeURIComponent(id)}?${query.toString()}`, undefined, left);
    if (!out.ok) return out;
    // get-deleted.json: a deal in the recycling bin is a 404 too.
    if (out.value.status === 404) return ok(null);
    if (!succeeded(out.value) || !('json' in out.value)) return failureOf(out.value);
    const record = asJson(out.value.json);
    const base = record === null ? null : baseOf(record, acc.value, name);
    if (record === null || base === null || base.deal.id !== id) return unreachable();
    if (record.archived === true) return ok(null);
    const company = primaryOf(record);
    const deals = await withDetails([base], new Map(company === null ? [] : [[id, company]]), left);
    if (!deals.ok) return deals;
    const deal = deals.value[0]!;
    // As a list's deal gets it: only for a deal that names a partner.
    if (deal.partnerCompanyIds.length > 0) deal.stageChangedAt = stageChangeOf(asJson(record.propertiesWithHistory)?.dealstage, base.stageId);
    return ok(deal);
  }

  /**
   * A write HubSpot took (create-deal.json, clear-partner.json), read back in full by its id. Should that read fail, the
   * deal as the write's answer has it (its company by id only), so the caller can still undo it; with no id of HubSpot's
   * in the answer, as a call whose answer never came.
   */
  async function readBack(answer: unknown, companyId: string | null, left: Left): Promise<CrmResult<CrmDeal>> {
    const record = asJson(answer);
    const id = idOf(record?.id);
    if (record === null || id === null || !ID.test(id)) return unreachable();
    const back = await dealById(id, left);
    if (back.ok && back.value !== null) return ok(back.value);
    const acc = await accountOf(left);
    const base = acc.ok ? baseOf(record, acc.value, fieldName()) : null;
    return base === null ? unreachable() : ok({ ...base.deal, company: companyId === null ? null : { id: companyId, name: '', website: '' } });
  }

  /**
   * How many deals a search finds: its total alone (`limit: 0`, live check), the halves' when it reaches the cap. Deals
   * of one millisecond, which no halving parts, are counted by paging their ids (Ruling L).
   */
  async function countOf(part: Part, left: Left): Promise<CrmResult<number>> {
    const out = await search(DEALS, { filters: [...part.filters, ...windowOf(part)], properties: [OBJECT_ID], limit: 0 }, left);
    if (!out.ok) return out;
    const { total } = out.value;
    if (Number.isNaN(total)) return unreachable();
    if (total < cap) return ok(total);
    const halves = await halvesOf(part, left);
    if (!halves.ok) return halves;
    if (halves.value === null) {
      let counted = 0;
      const read = await eachDeal(part, [OBJECT_ID], new Set(), () => { counted += 1; }, left, true);
      return read.ok ? ok(counted) : read;
    }
    let sum = 0;
    for (const half of halves.value) {
      const counted = await countOf(half, left);
      if (!counted.ok) return counted;
      sum += counted.value;
    }
    return ok(sum);
  }

  /**
   * A search's window closed at the first and the last deal HubSpot has in it (two searches of one deal, sorted by the
   * window's property), then halved. Null when those are one millisecond: no halving parts them.
   */
  async function halvesOf(part: Part, left: Left): Promise<CrmResult<[Part, Part] | null>> {
    const edge = async (direction: Sort['direction']): Promise<CrmResult<number>> => {
      const out = await search(DEALS, { filters: [...part.filters, ...windowOf(part)], sort: { propertyName: part.by, direction }, properties: [part.by], limit: 1 }, left);
      if (!out.ok) return out;
      const at = instant(asJson(out.value.records[0]?.properties)?.[part.by]);
      return isInstant(at) ? ok(at) : unreachable();
    };
    const first = await edge('ASCENDING');
    if (!first.ok) return first;
    const last = await edge('DESCENDING');
    if (!last.ok) return last;
    const from = first.value;
    const to = last.value;
    if (from > to) return unreachable();
    if (from === to) return ok(null);
    const mid = from + Math.floor((to - from) / 2);
    return ok([{ ...part, from, to: mid }, { ...part, from: mid + 1, to }]);
  }

  /**
   * Every deal a search finds, each once to `take` with the `properties` asked: page by page by id, each page a search
   * of its own (`hs_object_id GT` the last), as `partnerDealIds`. A search whose total reaches the cap is halved first.
   * Deals of one millisecond (`crowded`, or found so) are paged on without halving (Ruling L): each search starts at its
   * first result, so the cap never cuts one short, and a page is read on from while its search still reaches the cap.
   */
  async function eachDeal(part: Part, properties: string[], seen: Set<string>, take: (props: Json) => void, left: Left, crowded = false):
    Promise<CrmResult<null>> {
    let after: string | null = null;
    // Under the cap, a search has its pages: one more never ends; one millisecond's deals, CROWDED_PAGES.
    for (let page = 0; page <= (crowded ? CROWDED_PAGES : Math.ceil(cap / PAGE)); page += 1) {
      const out = await search(DEALS, {
        filters: [...part.filters, ...windowOf(part), ...(after === null ? [] : [{ propertyName: OBJECT_ID, operator: 'GT', value: after }])],
        sort: BY_ID, properties, limit: PAGE,
      }, left);
      if (!out.ok) return out;
      const { total } = out.value;
      if (Number.isNaN(total)) return unreachable();
      if (page === 0 && !crowded && total >= cap) {
        const halves = await halvesOf(part, left);
        if (!halves.ok) return halves;
        if (halves.value === null) crowded = true;
        else {
          for (const half of halves.value) {
            const read = await eachDeal(half, properties, seen, take, left);
            if (!read.ok) return read;
          }
          return ok(null);
        }
      }
      let last: string | null = null;
      for (const record of out.value.records) {
        const id = idOf(record.id);
        if (id === null) continue;
        if (last === null || compareIds(id, last) > 0) last = id;
        // A deal that moved from one half to the other while they were read counts once.
        if (seen.has(id)) continue;
        seen.add(id);
        take(asJson(record.properties) ?? {});
      }
      // A search that reaches the cap may have more than its pages show.
      if (!out.value.more && total < cap) return ok(null);
      if (last === null || (after !== null && compareIds(last, after) <= 0)) return unreachable();
      after = last;
    }
    return unreachable();
  }

  const choices: NonNullable<CrmAdapter['choices']> = {
    async list(deadline) {
      const read = await readField(leftOf(deadline));
      return read.ok ? ok(read.value.options.map(choiceOf)) : read;
    },

    /**
     * Read before every write: the account's choices as they are now. The whole list goes back (HubSpot replaces it,
     * Ruling 10), each choice with its place, so HubSpot moves none; a choice that doesn't change goes back exactly as
     * read. A field with an option Desk can't read is never written (`unavailable`): the list sent back would drop it.
     * Answers the choices as HubSpot then has them, and whether it wrote.
     */
    async put(wanted, deadline) {
      const left = leftOf(deadline);
      const read = await readField(left);
      if (!read.ok) return read;
      if (!read.value.readable) return unreachable();
      const raw = new Map(read.value.options.map((o) => [choiceOf(o).value, o]));
      const kept = read.value.options.map(choiceOf);
      const next = putChoices(kept, wanted);
      if (sameChoices(next, kept)) return ok({ choices: next, wrote: false });
      const options = next.map((choice, displayOrder) => {
        const was = raw.get(choice.value);
        const same = was !== undefined && choiceOf(was).label === choice.label && choiceOf(was).hidden === choice.hidden;
        const description = typeof was?.description === 'string' ? { description: was.description } : {};
        return same
          ? { label: was.label, value: was.value, hidden: was.hidden === true, displayOrder, ...description }
          : { label: choice.label, value: was?.value ?? choice.value, hidden: choice.hidden, displayOrder, ...description };
      });
      const out = await json('PATCH', `${PROPERTIES}/${encodeURIComponent(read.value.name)}`, { options }, left);
      if (!out.ok) return out;
      const property = asJson(out.value);
      return property === null || !Array.isArray(property.options) ? unreachable() : ok({ choices: optionsOf(property).map(choiceOf), wrote: true });
    },
  };

  return {
    kind: 'hubspot',
    // A deal names its partner by a choice; HubSpot's search never shows a deleted deal, and takes a second company with
    // one domain (live check). It counts in one search but sums only by paging through deals: its totals stay fresh 15
    // minutes (live check), core's one limit (Ruling P).
    traits: { partners: 'choices', trashInChanges: false, uniqueWebsites: false, totalsFreshMs: CRM_TOTALS_FRESH_MS.hubspot },
    choices,

    /** The account's currencies, read once with the account (Ruling 11): asked before anything is written (Ruling 33). */
    async takes(currency, deadline) {
      const acc = await accountOf(leftOf(deadline));
      return acc.ok ? ok(acc.value.currencies.includes(currency)) : acc;
    },

    /**
     * The account first: a key HubSpot doesn't know is a 401 there (account-details-bad-key.json); then the key's rights
     * in one call (Ruling 6), which answers a key it doesn't know with a 404 page (token-info-unknown-key.json): also
     * `auth` (Ruling 21). Answers where the account opens.
     */
    async check(deadline) {
      const left = leftOf(deadline);
      const acc = await accountOf(left);
      if (!acc.ok) return acc;
      const info = await json('POST', TOKEN_INFO, { tokenKey: options.key }, left);
      if (!info.ok) {
        if (info.error === 'not_found') return fail('auth', COPY.CRM_KEY_REFUSED(NAME));
        // The endpoint changed: unavailable, until the adapter reads the rights another way (Ruling 6).
        return info.error === 'auth' || info.error === 'forbidden' || info.error === 'address' ? info : unreachable();
      }
      const scopes = asJson(info.value)?.scopes;
      if (!Array.isArray(scopes)) return unreachable();
      const missing = RIGHTS.find((right) => !scopes.includes(right));
      if (missing !== undefined) return fail('forbidden', COPY.CRM_KEY_REFUSED(NAME), { right: missing });
      const { uiDomain, portalId } = acc.value;
      if (!UI_DOMAIN.test(uiDomain) || portalId === null) return refusedInput();
      return ok({ version: VERSION, home: `https://${uiDomain}/contacts/${portalId}` });
    },

    async inspect(deadline) {
      const model = await readModel(leftOf(deadline));
      return model.ok ? ok(setupOf(model.value)) : model;
    },

    /**
     * Only the field: HubSpot has Lost in every pipeline. `make` adds the group (one there is fine), then Desk's field
     * with its choices (Ruling 7; one there of Desk's name is fine, a label another field has is `conflict`, Ruling 9);
     * `use` takes the account's dropdown, writing nothing. Without a field, `invalid` unless the field in use is there
     * (Ruling 17). Each call keeps the deadline: a setup it stops adds the rest when run again.
     */
    async setUp(wanted, deadline) {
      const left = leftOf(deadline);
      const pick = wanted.field;
      if (wanted.partnerLink && pick !== undefined && 'make' in pick && pick.choices.length === 0) return refusedInput();
      const read = await readModel(left);
      if (!read.ok) return read;
      const model = read.value;
      if (!wanted.partnerLink) return ok(setupOf(model));
      const named = (name: string) => model.properties.find((p) => p.name === name);
      if (pick === undefined) return linkOf(model.properties).partnerLink === 'present' ? ok(setupOf(model)) : refusedInput();
      if ('use' in pick) {
        // Only the field inspect names, the one in use or the account's own labeled Partner; never one HubSpot defines (Ruling 34).
        const link = linkOf(model.properties);
        const property = named(pick.use);
        const found = (link.partnerLink === 'present' || link.partnerLink === 'theirs') && link.partnerField?.name === pick.use;
        if (property === undefined || !isDropdown(property) || property.hubspotDefined === true || !found) return refusedInput();
        using = pick.use;
        return ok(setupOf(model));
      }
      const ours = named(DESK_FIELD);
      if (ours !== undefined) {
        if (!isDropdown(ours)) return refusedInput();
        using = DESK_FIELD;
        return ok(setupOf(model));
      }
      if (model.properties.some((p) => sameFieldLabel(text(p.label) ?? '', pick.make))) return fail('conflict', COPY.CRM_UNREACHABLE(NAME));
      let wrote = false;
      const writes = [
        { path: `${PROPERTIES}/groups`, body: { name: DESK_GROUP.name, label: DESK_GROUP.label, displayOrder: -1 } },
        {
          path: PROPERTIES, body: {
            name: DESK_FIELD, label: pick.make, type: 'enumeration', fieldType: 'select', groupName: DESK_GROUP.name, description: DESK_DESCRIPTION,
            options: putChoices([], pick.choices).map((c, displayOrder) => ({ label: c.label, value: c.value, hidden: c.hidden, displayOrder })),
          },
        },
      ];
      for (const write of writes) {
        const out = await call('POST', write.path, write.body, left);
        if (!out.ok) return out;
        // group-exists.json, property-exists.json: made before, or meanwhile.
        if (succeeded(out.value)) wrote = true;
        else if (out.value.status !== 409) {
          if (out.value.status === 403) mayChangeModel = false;
          return failureOf(out.value);
        }
      }
      const again = await readModel(left);
      if (!again.ok) return again;
      using = DESK_FIELD;
      if (wrote) mayChangeModel = true;
      return ok(setupOf(again.value));
    },

    async findCompanies({ website, name }, deadline) {
      const left = leftOf(deadline);
      if (left() <= 0) return unreachable();
      const domain = domainOf(website);
      const key = companyKey(name);
      const word = searchWord(name).toLowerCase();
      // live-check.md: domain EQ ignores case; CONTAINS_TOKEN finds by a word of the name, `*` filling the rest.
      const filters: Filter[] = [
        ...(domain === null ? [] : [{ propertyName: 'domain', operator: 'EQ', value: domain }]),
        ...(key === '' || word === '' ? [] : [{ propertyName: 'name', operator: 'CONTAINS_TOKEN', value: `*${word}*` }]),
      ];
      const found = new Map<string, CrmCompany>();
      for (const filter of filters) {
        const out = await search(COMPANIES, { filters: [filter], properties: ['name', 'domain'], limit: COMPANY_PAGE }, left);
        if (!out.ok) return out;
        for (const company of out.value.records.map(companyOf)) {
          if (company === null || found.has(company.id)) continue;
          if ((domain !== null && domainOf(company.website) === domain) || (key !== '' && companyKey(company.name) === key)) found.set(company.id, company);
        }
      }
      return ok([...found.values()]);
    },

    async searchCompanies(name, deadline) {
      const left = leftOf(deadline);
      if (left() <= 0) return unreachable();
      // Letters and digits only: nothing a person types reaches HubSpot's search but words.
      const words = (name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, SEARCH_WORDS);
      if (words.length === 0) return ok([]);
      const out = await search(COMPANIES, {
        filters: words.map((word) => ({ propertyName: 'name', operator: 'CONTAINS_TOKEN', value: `*${word}*` })),
        sort: { propertyName: 'name', direction: 'ASCENDING' }, properties: ['name', 'domain'], limit: COMPANY_PAGE,
      }, left);
      if (!out.ok) return out;
      const found = new Map<string, CrmCompany>();
      for (const company of out.value.records.map(companyOf)) {
        if (company !== null && words.every((word) => company.name.toLowerCase().includes(word))) found.set(company.id, company);
      }
      return ok([...found.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, SEARCH_MAX));
    },

    async changedSince(cursor, limit, deadline, options) {
      const left = leftOf(deadline);
      const acc = await accountOf(left);
      if (!acc.ok) return acc;
      const take = Number.isFinite(limit) ? Math.min(PAGE, Math.max(1, Math.floor(limit))) : 1;
      const at = cursor === null ? NaN : instant(cursor.updatedAt);
      const from = cursor !== null && Number.isFinite(at) && cursor.id !== '' ? { at, id: cursor.id } : null;
      const name = fieldName();
      const settled = now() - SETTLE_MS;
      const walking = options?.partnersOnly === true;
      const gathered = await gather(from, take, settled, walking, left);
      if (!gathered.ok) return gathered;
      const bases = gathered.value.hits.map((hit) => baseOf(hit.record, acc.value, name)).filter((b): b is Base => b !== null);
      const deals = await withDetails(bases, null, left);
      if (!deals.ok) return deals;
      const dated = await datedStages(deals.value, bases, left);
      if (!dated.ok) return dated;
      const last = deals.value.at(-1);
      // More to come, but no deal to go on from: never "nothing left".
      if (gathered.value.more && last === undefined) return unreachable();
      const next = gathered.value.more && last ? { updatedAt: last.updatedAt, id: last.id } : null;
      // A walk's last page: every partner deal settled by the settle line was given (Ruling 31).
      const caughtUp = walking && next === null ? { caughtUp: { updatedAt: new Date(settled).toISOString(), id: LOWEST_ID } } : {};
      return ok({ deals: deals.value, next, ...caughtUp });
    },

    deal: (id, deadline) => dealById(id, leftOf(deadline)),

    async partnerDealIds(deadline) {
      const left = leftOf(deadline);
      const name = fieldName();
      const ids: string[] = [];
      const seen = new Set<string>();
      // The ids kept, in characters: past READ_MAX_BYTES the list is never part of it, so `unavailable` (B-I3).
      let kept = 0;
      let after: string | null = null;
      // By id, each page a search of its own (`hs_object_id GT` the last), so none reaches HubSpot's 10,000 results.
      for (let page = 0; page < ID_PAGES; page += 1) {
        const out = await search(DEALS, {
          filters: [{ propertyName: name, operator: 'HAS_PROPERTY' }, ...(after === null ? [] : [{ propertyName: OBJECT_ID, operator: 'GT', value: after }])],
          sort: BY_ID, properties: [name], limit: PAGE,
        }, left);
        if (!out.ok) return out;
        let last: string | null = null;
        for (const record of out.value.records) {
          const id = idOf(record.id);
          if (id === null) continue;
          if (last === null || compareIds(id, last) > 0) last = id;
          const value = field(asJson(record.properties)?.[name]);
          if (value === null || value === '' || seen.has(id)) continue;
          seen.add(id);
          ids.push(id);
          kept += id.length;
        }
        if (kept > READ_MAX_BYTES) return unreachable();
        if (!out.value.more) return ok(ids);
        if (last === null) return unreachable();
        after = last;
      }
      // Never part of the list: the full pass would take what it didn't see for removed.
      return unreachable();
    },

    /**
     * The company's deals the last changed first (search-at-company.json), their partner's name the choice's label.
     * Each stage date is left unknown, as Twenty's [builder's call]: no caller shows it.
     */
    async dealsAt(companyId, deadline) {
      if (!ID.test(companyId)) return notFound();
      const left = leftOf(deadline);
      const acc = await accountOf(left);
      if (!acc.ok) return acc;
      const name = fieldName();
      const out = await search(DEALS, {
        filters: [{ propertyName: 'associations.company', operator: 'EQ', value: companyId }], sort: { propertyName: MODIFIED, direction: 'DESCENDING' },
        properties: dealProperties(name), limit: DEALS_AT_MAX,
      }, left);
      if (!out.ok) return out;
      const bases = out.value.records.map((record) => baseOf(record, acc.value, name)).filter((b): b is Base => b !== null);
      const deals = await withDetails(bases, null, left);
      if (!deals.ok) return deals;
      const labels = new Map<string, string>();
      if (deals.value.some((deal) => deal.partnerCompanyIds.length > 0)) {
        const read = await readField(left);
        if (read.ok) for (const choice of read.value.options.map(choiceOf)) labels.set(choice.value, choice.label);
        else if (read.error !== 'not_found') return read;
      }
      return ok(deals.value.sort((a, b) => deskOrder(b, a)).slice(0, DEALS_AT_MAX).map((deal): CrmDealAt => ({
        ...deal, partnerName: deal.partnerCompanyIds.length === 0 ? '' : labels.get(deal.partnerCompanyIds[0]!) ?? '',
      })));
    },

    // create-company-same-domain.json: a company is made with its bare domain, or none for no website.
    async createCompany({ name, website }, deadline) {
      const domain = domainOf(website);
      const out = await json('POST', COMPANIES, { properties: { name, ...(domain === null ? {} : { domain }) } }, leftOf(deadline));
      if (!out.ok) return out;
      const record = asJson(out.value);
      const company = record === null ? null : companyOf(record);
      return company === null ? unreachable() : ok(company);
    },

    /**
     * Only what Desk names (create-deal.json): the name, the pipeline and stage of the stage's value, the amount and its
     * currency, the partner's choice, and the customer as the primary company; then read back. A currency the account
     * doesn't have is refused before a call (Ruling 11), and a stage without a pipeline is no stage of HubSpot's.
     */
    async createDeal(input, deadline) {
      if (input.companyId !== null && !ID.test(input.companyId)) return notFound();
      const pipeline = pipelineOf(input.stage);
      const stage = pipeline === null ? '' : input.stage.slice(pipeline.length + 1);
      if (pipeline === null || pipeline === '' || stage === '') return refusedInput();
      if (input.amount !== null && !Number.isFinite(input.amount.value)) return refusedInput();
      const left = leftOf(deadline);
      const acc = await accountOf(left);
      if (!acc.ok) return acc;
      const currency = input.amount?.currency;
      if (currency !== undefined && !acc.value.currencies.includes(currency)) return refusedInput({ currency });
      const out = await json('POST', DEALS, {
        properties: {
          dealname: input.name, pipeline, dealstage: stage,
          ...(input.amount === null ? {} : { amount: String(input.amount.value), deal_currency_code: input.amount.currency }),
          [fieldName()]: input.partnerCompanyId,
        },
        ...(input.companyId === null ? {} : {
          associations: [{ to: { id: input.companyId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: PRIMARY }] }],
        }),
      }, left);
      if (!out.ok) return out;
      return readBack(out.value, input.companyId, left);
    },

    /** `''` clears the field (clear-partner.json); a deal HubSpot doesn't have, or has deleted, is a 404 (patch-missing.json). */
    async setPartner(dealId, partnerCompanyId, deadline) {
      if (!ID.test(dealId)) return notFound();
      const left = leftOf(deadline);
      const acc = await accountOf(left);
      if (!acc.ok) return acc;
      const out = await json('PATCH', `${DEALS}/${encodeURIComponent(dealId)}`, { properties: { [fieldName()]: partnerCompanyId ?? '' } }, left);
      if (!out.ok) return out;
      return readBack(out.value, null, left);
    },

    /**
     * To HubSpot's recycling bin, never deleted for good. HubSpot answers 204 for any id, one deleted already or never
     * there too (Ruling 12): done.
     */
    async trashDeal(dealId, deadline) {
      if (!ID.test(dealId)) return notFound();
      const out = await call('DELETE', `${DEALS}/${encodeURIComponent(dealId)}`, undefined, leftOf(deadline));
      if (!out.ok) return out;
      return succeeded(out.value) ? ok(null) : failureOf(out.value);
    },

    /**
     * HubSpot's search, as the live check of 2026-11-30 asked it, each answer a count or a page of `amount` and
     * `deal_currency_code`; nothing of a deal kept but the numbers. Won: the won deals of the widest range read once and
     * counted by their close day in the account's time zone, into every range it falls in (none after today). Undated:
     * the totals alone of the won deals with no close date and of those closing after today. Open: the open deals read
     * once. A deal with no currency is in the account's (live check: HubSpot fills it). A search that reaches the cap is
     * halved by close date (won) or creation date until each part finds fewer, or is one millisecond's deals, read by
     * their ids (Ruling L). Any search that fails fails the totals.
     */
    async totals(query, deadline) {
      if (![query.today, ...query.ranges.flatMap((range) => [range.from, range.to])].every(isDay)) return refusedInput();
      const left = leftOf(deadline);
      const acc = await accountOf(left);
      if (!acc.ok) return acc;
      const { timeZone } = acc.value;
      const currency = query.currency.trim().toUpperCase();
      const add = (total: CrmTotal, props: Json) => {
        total.deals += 1;
        const amount = amountOf(props, acc.value);
        if (amount === null) return;
        if (amount.currency.toUpperCase() === currency) total.value += amount.value;
        else total.otherCurrency += 1;
      };
      const none = (): CrmTotal => ({ deals: 0, value: 0, otherCurrency: 0 });
      // Each range up to today at most; one that starts later has none.
      const ranges = query.ranges.map((range) => ({ key: range.key, from: range.from, to: range.to < query.today ? range.to : query.today, total: none() }));
      const dated = ranges.filter((range) => range.from <= range.to);
      // The widest range, from its first day's start to its last day's end in the account's time zone.
      const span = dated.length === 0 ? null : {
        from: startOf(dated.reduce((first, range) => (range.from < first ? range.from : first), dated[0]!.from), timeZone),
        to: endOf(dated.reduce((last, range) => (range.to > last ? range.to : last), dated[0]!.to), timeZone),
      };
      const endOfToday = endOf(query.today, timeZone);
      const won = atStages(query.wonStages);
      const open = atStages(query.openStages);
      let undated = 0;

      if (won !== null) {
        if (span !== null) {
          const read = await eachDeal({ filters: won, by: CLOSE, ...span }, ['amount', 'deal_currency_code', CLOSE], new Set(), (props) => {
            const day = dayOf(props[CLOSE], timeZone);
            if (day === null) return;
            for (const range of dated) if (day >= range.from && day <= range.to) add(range.total, props);
          }, left);
          if (!read.ok) return read;
        }
        const noDate = await countOf({ filters: [...won, { propertyName: CLOSE, operator: 'NOT_HAS_PROPERTY' }], by: CREATED, from: null, to: null }, left);
        if (!noDate.ok) return noDate;
        const later = await countOf({ filters: won, by: CLOSE, from: endOfToday + 1, to: null }, left);
        if (!later.ok) return later;
        undated = noDate.value + later.value;
      }

      const openTotal = none();
      if (open !== null) {
        const read = await eachDeal({ filters: open, by: CREATED, from: null, to: null }, ['amount', 'deal_currency_code'], new Set(), (props) => add(openTotal, props), left);
        if (!read.ok) return read;
      }
      return ok({ won: Object.fromEntries(ranges.map((range) => [range.key, range.total])), open: openTotal, undated });
    },

    dealUrl: (id) => `${home}/record/0-3/${encodeURIComponent(id)}`,
  };
}
