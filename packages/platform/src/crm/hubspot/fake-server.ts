// A HubSpot in memory, for tests and the end-to-end checks: a node:http server on 127.0.0.1 that keeps deals, companies,
// owners, the deal properties (their groups and dropdown choices) and the deal pipelines, and answers the calls the
// HubSpot adapter makes, in the shapes the live check of 2026-11-29 recorded (fixtures/, live-check.md). Stateful, not a
// replay: the CRM contract suite seeds and changes data through `seed`, a CrmSeeder.
//
// As HubSpot did in the live check: every call needs the key (`Authorization: Bearer`), and each its right (a 403
// MISSING_SCOPES names it); access-token-info lists the key's rights, and answers a key it doesn't know with an HTML 404
// page, with the header or without (token-info-unknown-key.json); a search leaves out deleted (archived) deals,
// takes one sort at most and a limit of 200 at most, compares hs_object_id as a number and hs_lastmodifieddate in
// milliseconds or ISO text; a batch read answers 207 with what it found and an error entry for the rest, and reads a
// property's history for 50 at most; association
// ids are numbers; a dropdown can't be made empty, its labels are unique (a hidden one's too, the exact text), a PATCH
// of its options replaces them all, puts the hidden ones last when no order is sent, and changes nothing when the list
// is empty; a second group or property of one name is a 409; a choice or a currency the account doesn't have is a 400
// INVALID_OPTION; '' clears a field; DELETE answers 204 for any id; a create, a change and a delete move the deal's
// hs_lastmodifieddate; with `searchCap`, a search finds that many records at most (HubSpot: 10,000).
// Stricter than HubSpot where that catches a mistake: deals that tie in a sort come in an order Desk mustn't rely on
// (the higher id first); an unknown filter, operator or sort is a 400; a deal, a company or a property sent with a field
// Desk never sends is refused; values are sent as text.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { domainOf, pipelineOf, type CrmAccountField, type CrmCompany, type CrmDeal, type CrmSeeder } from '@partner-desk/core';

type Json = Record<string, unknown>;

export const FAKE_HUBSPOT_KEY = 'fake-hubspot-service-key-for-tests-0000';

/** The rights of a Service Key made for Desk (the plan's seven), as access-token-info lists them. */
export const FAKE_HUBSPOT_SCOPES: readonly string[] = [
  'crm.objects.deals.read', 'crm.objects.deals.write', 'crm.objects.companies.read', 'crm.objects.companies.write',
  'crm.schemas.deals.read', 'crm.schemas.deals.write', 'crm.objects.owners.read',
];

const asJson = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null);
// `__dirname`, not `import.meta.url`: Playwright loads this file as CommonJS (the end-to-end checks), Vitest gives it too.
const fixture = (name: string): Json => JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as Json;
const bodyOf = (name: string): Json => asJson(fixture(name).body) ?? {};

export interface FakeHubSpotAccount {
  portalId: number;
  uiDomain: string;
  timeZone: string;
  companyCurrency: string;
  additionalCurrencies: string[];
}

export interface FakeHubSpotOptions {
  /** Where it listens on 127.0.0.1. Default: a free port. */
  port?: number;
  /** The key it takes. Default FAKE_HUBSPOT_KEY. */
  key?: string;
  /** The key's rights; a call that needs another answers 403 MISSING_SCOPES naming it. Default: Desk's seven. */
  scopes?: readonly string[];
  /** The account's details over the live check's (account-details.json), which gets EUR besides USD for the suite. */
  account?: Partial<FakeHubSpotAccount>;
  /**
   * How many records one search finds at most: HubSpot's is 10,000 (live check 2026-11-30: past it untested). A search
   * that matches more finds only the first of them in its order, says that many in `total`, and refuses a page past
   * them. Default: no cap.
   */
  searchCap?: number;
}

export interface FakeHubSpotRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  /** The JSON body sent, or null. */
  body: unknown;
  /** An Authorization header was sent, right or wrong. */
  hadKey: boolean;
  /** When it came, in milliseconds (Date.now). */
  at: number;
}

/** A deal pipeline, its stages in order, each with HubSpot's probability (1 won, 0 lost). */
export interface FakeHubSpotPipeline {
  id: string;
  label: string;
  stages: Array<{ id: string; label: string; probability: number }>;
}

/** What Desk last wrote to a deal: the body of its create or of its last change. */
export interface FakeHubSpotChange {
  properties: Json;
  associations?: unknown;
}

export interface HubSpotSeedExtras {
  /** A deal property the account made itself, besides any Desk makes; its name replaces a property of that name. */
  accountField(field: CrmAccountField): Promise<void>;
  /** The account's deal pipelines, in order, instead of the two it starts with. */
  pipelines(pipelines: FakeHubSpotPipeline[]): void;
  /**
   * The next request answers `status` (with `body`, or one of the fake's) instead, once: the next of all, or the next
   * whose path starts with `where.path`, after `where.skip` of them.
   */
  failNext(status: number, body?: unknown, where?: { path?: string; skip?: number }): void;
  /** The owner of this name leaves the account, as a person removing a user in HubSpot: only the archived list has them. */
  archiveOwner(name: string): void;
  /** Every request, in the order they came. */
  readonly requests: FakeHubSpotRequest[];
  /** What Desk last wrote to the deal, or null. */
  lastChange(id: string): FakeHubSpotChange | null;
}

export interface FakeHubSpot {
  /** Where it listens, `http://127.0.0.1:{port}`: the adapter's `apiUrl`. */
  url: string;
  key: string;
  seed: CrmSeeder & HubSpotSeedExtras;
  close(): Promise<void>;
}

interface Option { label: string; value: string; displayOrder: number; hidden: boolean; description?: string }
/** A deal property: what HubSpot answers of it, its options apart. */
interface Property { json: Json; options: Option[] }
interface Deal {
  id: string;
  /** Every property it has, as text, '' and null for none. */
  props: Record<string, string | null>;
  createdAt: string;
  archivedAt: string | null;
  /** The primary company. */
  companyId: string | null;
  /** The stage's history, newest first. */
  history: Array<{ value: string; timestamp: string }>;
}
interface Company { id: string; name: string; domain: string; createdAt: string; updatedAt: string }
interface Owner { id: string; firstName: string; lastName: string; archived: boolean; createdAt: string }

/** What Desk writes into an account (owner, point 4). */
const DESK_FIELD = 'partnerstandard_desk_partner';
const DESK_GROUP = 'partnerstandard_desk';
const DESK_DESCRIPTION = 'Set by PartnerStandard Desk. A deal with a partner here is shared with that partner in Desk.';
/** HubSpot's association types from a deal to a company: the primary one, and a plain one. */
const PRIMARY = 5;
const UNLABELED = 341;
/** Properties every deal answer has, besides those asked for (live check). */
const ALWAYS = ['createdate', 'hs_lastmodifieddate', 'hs_object_id'];
/** Properties HubSpot sets itself. */
const READ_ONLY = new Set(['createdate', 'hs_lastmodifieddate', 'hs_object_id']);

const READ_DEALS = 'crm.objects.deals.read';
const WRITE_DEALS = 'crm.objects.deals.write';
const READ_COMPANIES = 'crm.objects.companies.read';
const WRITE_COMPANIES = 'crm.objects.companies.write';
const READ_SCHEMAS = 'crm.schemas.deals.read';
const WRITE_SCHEMAS = 'crm.schemas.deals.write';
const READ_OWNERS = 'crm.objects.owners.read';

/** A refusal: thrown while a request is answered, sent as it is. */
class Refused extends Error {
  constructor(readonly status: number, readonly body: Json) {
    super(String(body.message));
  }
}
const problem = (message: string, extra: Json = {}): Json => ({ status: 'error', message, ...extra });
function invalid(message: string, extra: Json = {}): never {
  throw new Refused(400, problem(message, { category: 'VALIDATION_ERROR', ...extra }));
}
/** As invalid-choice.json and invalid-currency.json: a value a property doesn't take. */
function invalidValue(name: string, message: string, code = 'INVALID_OPTION'): never {
  return invalid(
    `Property values were not valid: [${JSON.stringify({ isValid: false, message, error: code, name })}]`,
    { errors: [{ message, code, context: { propertyName: [name] } }] },
  );
}

/** A time HubSpot takes in a filter or a value: milliseconds, or ISO text. */
const timeOf = (value: string): number => (/^\d+$/.test(value) ? Number(value) : Date.parse(value));
/** hs_object_id: as a number when both are digits (live check), else as text. */
function compareIds(a: string, b: string): number {
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    const x = BigInt(a);
    const y = BigInt(b);
    return x < y ? -1 : x > y ? 1 : 0;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

export async function startFakeHubSpot(options: FakeHubSpotOptions = {}): Promise<FakeHubSpot> {
  const key = options.key ?? FAKE_HUBSPOT_KEY;
  const scopes = new Set(options.scopes ?? FAKE_HUBSPOT_SCOPES);
  const account = { ...bodyOf('account-details'), additionalCurrencies: ['EUR'], ...options.account } as Json & FakeHubSpotAccount;
  const home = () => `https://${account.uiDomain}/contacts/${account.portalId}`;
  const requests: FakeHubSpotRequest[] = [];
  const failures: Array<{ status: number; body: unknown; path: string; skip: number }> = [];
  const changes = new Map<string, FakeHubSpotChange>();
  const started = '2026-08-20T09:06:04.063Z';
  /** The latest time the fake holds or gave, in milliseconds. */
  let clock = 0;
  let nextDeal = 549684958419;
  let nextCompany = 475001948350;
  let nextOwner = 1111111;

  // The deal properties and pipelines as the live account listed them, and a second pipeline as the live check made it.
  const properties = new Map<string, Property>();
  const keepProperty = (json: Json) => {
    const options = Array.isArray(json.options) ? json.options.map(asJson).filter((o): o is Json => o !== null).map(optionOf) : [];
    const rest = { ...json };
    delete rest.options;
    properties.set(String(json.name), { json: rest, options });
  };
  for (const p of bodyOf('properties').results as Json[]) keepProperty(p);
  const groups = new Set(['dealinformation', 'deal_activity', 'deal_revenue']);
  let pipelines: Json[] = [...(bodyOf('pipelines').results as Json[]), bodyOf('create-pipeline')];
  const deals = new Map<string, Deal>();
  const companies = new Map<string, Company>();
  const owners: Owner[] = [];

  const keepTime = (iso: string | null) => {
    const at = iso === null ? NaN : Date.parse(iso);
    if (Number.isFinite(at)) clock = Math.max(clock, at);
  };
  const tick = () => {
    clock += 1000;
    return new Date(clock).toISOString();
  };

  function optionOf(o: Json, index: number): Option {
    return {
      label: String(o.label), value: String(o.value), displayOrder: typeof o.displayOrder === 'number' ? o.displayOrder : index, hidden: o.hidden === true,
      ...(typeof o.description === 'string' ? { description: o.description } : {}),
    };
  }
  /** A new property, answered as create-property.json. */
  function newProperty(p: { name: string; label: string; type: string; fieldType: string; groupName: string; description: string; options: Option[] }): Property {
    const at = new Date().toISOString();
    return {
      json: {
        updatedAt: at, createdAt: at, name: p.name, label: p.label, type: p.type, fieldType: p.fieldType, description: p.description, groupName: p.groupName,
        createdUserId: '2222222', updatedUserId: '2222222', displayOrder: -1, calculated: false, externalOptions: false, archived: false,
        hasUniqueValue: false, hidden: false, modificationMetadata: { archivable: true, readOnlyDefinition: false, readOnlyValue: false },
        formField: false, dataSensitivity: 'non_sensitive',
      },
      options: p.options,
    };
  }
  const propertyJson = (p: Property): Json => ({ ...p.json, options: p.options.map((o) => ({ ...o })) });
  const isDropdown = (p: Property) => p.json.type === 'enumeration' && p.json.externalOptions !== true;

  /** The options sent, in the order HubSpot keeps: by displayOrder, or, without one, the visible first (live check). */
  function optionsSent(raw: unknown): Option[] {
    if (!Array.isArray(raw)) invalid('options must be a list');
    const sent = (raw as unknown[]).map((o) => {
      const json = asJson(o);
      const fits = json !== null && typeof json.label === 'string' && typeof json.value === 'string'
        && Object.keys(json).every((k) => ['label', 'value', 'hidden', 'displayOrder', 'description'].includes(k));
      if (!fits) invalid('Each option needs a label and a value, and nothing else Desk doesn’t send.');
      return json!;
    });
    const ordered = sent.every((o) => typeof o.displayOrder === 'number')
      ? sent.map((o, i) => ({ o, i })).sort((a, b) => (a.o.displayOrder as number) - (b.o.displayOrder as number) || a.i - b.i).map(({ o }) => o)
      : [...sent.filter((o) => o.hidden !== true), ...sent.filter((o) => o.hidden === true)];
    const options = ordered.map((o, i) => ({ ...optionOf(o, i), displayOrder: i }));
    const labels = options.map((o) => o.label);
    const twice = labels.filter((label, i) => labels.indexOf(label) !== i);
    if (twice.length > 0) {
      // As patch-options-duplicate-label.json.
      invalid(`Property option labels must be unique. For the property of object type '0-3' these labels are duplicated: ${[...new Set(twice)].join(', ')}`, {
        context: { objectTypeId: ['0-3'], labels: [...new Set(twice)] }, subCategory: 'PropertyValidationError.NON_UNIQUE_OPTION_LABELS',
      });
    }
    const values = options.map((o) => o.value);
    if (values.some((value, i) => values.indexOf(value) !== i)) invalid('Property option values must be unique.');
    return options;
  }

  const stagesOf = (pipelineId: string | null): string[] => {
    const pipeline = pipelines.find((p) => p.id === pipelineId);
    return Array.isArray(pipeline?.stages) ? pipeline.stages.map((s) => String(asJson(s)?.id)) : [];
  };
  const currencies = () => [account.companyCurrency, ...account.additionalCurrencies];

  // ------------------------------------------------------------------------------------------------------------------
  // Answers, in the fixtures' shapes.

  const valueOf = (d: Deal, name: string): string | null => (name === 'createdate' ? d.createdAt : name === 'hs_object_id' ? d.id : d.props[name] ?? null);
  const historyJson = (d: Deal) => d.history.map((h) => ({ ...h, sourceType: 'INTEGRATION', sourceId: '7654321' }));
  function dealJson(d: Deal, wanted: readonly string[], history = false): Json {
    const props: Json = {};
    for (const name of [...ALWAYS, ...wanted]) props[name] = valueOf(d, name);
    return {
      id: d.id, properties: props, ...(history ? { propertiesWithHistory: { dealstage: historyJson(d) } } : {}), createdAt: d.createdAt,
      updatedAt: d.props.hs_lastmodifieddate, archived: d.archivedAt !== null, ...(d.archivedAt !== null ? { archivedAt: d.archivedAt } : {}),
      url: `${home()}/record/0-3/${d.id}`,
    };
  }
  const everyProperty = (d: Deal) => Object.keys(d.props).filter((name) => d.props[name] !== undefined);
  function companyJson(c: Company): Json {
    return {
      id: c.id, properties: { createdate: c.createdAt, domain: c.domain === '' ? null : c.domain, hs_lastmodifieddate: c.updatedAt, hs_object_id: c.id, name: c.name },
      createdAt: c.createdAt, updatedAt: c.updatedAt, archived: false, url: `${home()}/record/0-2/${c.id}`,
    };
  }
  const ownerJson = (o: Owner): Json => ({
    id: o.id, email: `owner-${o.id}@example.com`, type: 'PERSON', firstName: o.firstName, lastName: o.lastName, userId: Number(o.id),
    userIdIncludingInactive: Number(o.id), createdAt: o.createdAt, updatedAt: o.createdAt, archived: o.archived,
  });
  /** A batch answer: 207 with an error entry when some weren't found (batch-history.json), else 200. */
  function batchAnswer(results: Json[], errors: Json[]): [number, Json] {
    const at = new Date().toISOString();
    return [errors.length > 0 ? 207 : 200, {
      completedAt: at, status: 'COMPLETE', startedAt: at, results, ...(errors.length > 0 ? { errors, numErrors: errors.length } : {}),
    }];
  }
  function inputsOf(body: Json | null, max: number): string[] {
    if (!Array.isArray(body?.inputs) || body.inputs.length > max) invalid(`inputs must be a list of at most ${max}`);
    return (body!.inputs as unknown[]).map((input) => {
      const id = asJson(input)?.id;
      if (typeof id !== 'string') invalid('Each input needs an id as text.');
      return id as string;
    });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Searches.

  type Kind = 'time' | 'id' | 'text' | 'association';
  interface Filter { propertyName: string; operator: string; value?: unknown; values?: unknown }
  interface Search<T> { kindOf(name: string): Kind | null; read(row: T, name: string): string | null; idOf(row: T): string }

  /** The rows a search body keeps, sorted, and the page asked for (search-*.json). */
  function search<T>(body: unknown, rows: T[], how: Search<T>, answer: (row: T, wanted: string[]) => Json): Json {
    const b = asJson(body) ?? invalid('Invalid input JSON');
    const known = ['filterGroups', 'sorts', 'properties', 'limit', 'after'];
    const unknown = Object.keys(b).filter((k) => !known.includes(k));
    if (unknown.length > 0) invalid(`The fake HubSpot doesn’t take ${unknown.join(', ')}.`);
    const limit = b.limit ?? 10;
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 0 || limit > 200) {
      invalid(`limit must be in range [0..200] (actual value: ${String(limit)})`, { context: { limit: [String(limit)] } });
    }
    const sorts = (b.sorts ?? []) as unknown[];
    if (!Array.isArray(sorts)) invalid('sorts must be a list');
    if (sorts.length > 1) invalid(`too many sorts (count: ${sorts.length}, max allowed: 1)`);
    const filterGroups = (b.filterGroups ?? []) as unknown[];
    if (!Array.isArray(filterGroups) || filterGroups.length > 5) invalid('filterGroups must be a list of at most 5');
    const wanted = Array.isArray(b.properties) ? (b.properties as unknown[]).filter((p): p is string => typeof p === 'string') : [];
    const after = b.after;
    const offset = after === undefined ? 0 : typeof after === 'string' && /^\d+$/.test(after) ? Number(after) : invalid('after must be digits');

    const groups = filterGroups.map((g) => {
      const filters = asJson(g)?.filters;
      if (!Array.isArray(filters) || filters.length > 6) invalid('Each filter group needs at most 6 filters.');
      return (filters as unknown[]).map((f) => predicateOf(asJson(f) as Filter | null, how));
    });
    const kept = rows.filter((row) => groups.length === 0 || groups.some((group) => group.every((test) => test(row))));
    const sort = asJson(sorts[0]);
    if (sort !== null) {
      const name = String(sort.propertyName);
      const kind = how.kindOf(name);
      if (kind === null || kind === 'association' || !['ASCENDING', 'DESCENDING'].includes(String(sort.direction))) invalid(`Unsupported sort: ${JSON.stringify(sort)}`);
      const sign = sort.direction === 'DESCENDING' ? -1 : 1;
      // Ties: the higher id first, an order Desk mustn't rely on.
      kept.sort((x, y) => sign * compareAs(kind!, how.read(x, name), how.read(y, name)) || compareIds(how.idOf(y), how.idOf(x)));
    } else {
      kept.sort((x, y) => compareIds(how.idOf(x), how.idOf(y)));
    }
    // Past the cap: only the first in the search's order, and no page beyond them.
    const found = options.searchCap === undefined ? kept : kept.slice(0, options.searchCap);
    if (options.searchCap !== undefined && offset > 0 && offset >= options.searchCap) {
      invalid(`A search gives its first ${options.searchCap} results at most (after: ${offset}).`);
    }
    const page = found.slice(offset, offset + (limit as number));
    const more = offset + (limit as number) < found.length;
    return {
      total: found.length, results: page.map((row) => answer(row, wanted)),
      ...(more ? { paging: { next: { after: String(offset + (limit as number)), link: '?after=' } } } : {}),
    };
  }

  function compareAs(kind: Kind, a: string | null, b: string | null): number {
    if (a === null || b === null) return a === b ? 0 : a === null ? -1 : 1;
    if (kind === 'time') return timeOf(a) - timeOf(b);
    if (kind === 'id') return compareIds(a, b);
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }

  /** One filter, as HubSpot reads it (live check): text compares in any case; CONTAINS_TOKEN takes `*` wildcards. */
  function predicateOf<T>(filter: Filter | null, how: Search<T>): (row: T) => boolean {
    const name = typeof filter?.propertyName === 'string' ? filter.propertyName : '';
    const kind = how.kindOf(name);
    if (filter === null || kind === null) return invalid(`Unsupported filter: ${JSON.stringify(filter)}`);
    const has = (v: string | null) => v !== null && v !== '';
    const value = typeof filter.value === 'string' ? filter.value : typeof filter.value === 'number' ? String(filter.value) : null;
    const op = filter.operator;
    if (op === 'HAS_PROPERTY') return (row) => has(how.read(row, name));
    if (op === 'NOT_HAS_PROPERTY') return (row) => !has(how.read(row, name));
    if (op === 'IN' || op === 'NOT_IN') {
      if (!Array.isArray(filter.values)) invalid(`${op} needs values`);
      const values = (filter.values as unknown[]).map(String);
      return (row) => {
        const v = how.read(row, name);
        const found = v !== null && values.some((x) => compareAs(kind, v, x) === 0);
        return op === 'IN' ? found : !found;
      };
    }
    if (value === null) return invalid(`${String(op)} needs a value`);
    if (kind === 'association') {
      if (op !== 'EQ') invalid('associations take EQ only');
      return (row) => how.read(row, name) === value;
    }
    if (op === 'CONTAINS_TOKEN') {
      if (kind !== 'text') invalid('CONTAINS_TOKEN is for text');
      const pattern = new RegExp(`^${value.toLowerCase().split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'u');
      return (row) => (how.read(row, name) ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).some((token) => token !== '' && pattern.test(token));
    }
    const test: Record<string, (c: number) => boolean> = {
      EQ: (c) => c === 0, NEQ: (c) => c !== 0, LT: (c) => c < 0, LTE: (c) => c <= 0, GT: (c) => c > 0, GTE: (c) => c >= 0,
    };
    const check = test[String(op)];
    if (check === undefined) return invalid(`Unsupported operator: ${String(op)}`);
    if (kind === 'time' && !Number.isFinite(timeOf(value))) invalid(`Not a time: ${value}`);
    return (row) => {
      const v = how.read(row, name);
      return v !== null && v !== '' && check(compareAs(kind, v, value));
    };
  }

  const dealSearch: Search<Deal> = {
    kindOf: (name) => {
      if (name === 'hs_object_id') return 'id';
      if (['hs_lastmodifieddate', 'createdate', 'closedate'].includes(name)) return 'time';
      if (name === 'associations.company') return 'association';
      return properties.has(name) ? 'text' : null;
    },
    read: (d, name) => (name === 'associations.company' ? d.companyId : valueOf(d, name)),
    idOf: (d) => d.id,
  };
  const companySearch: Search<Company> = {
    kindOf: (name) => (name === 'hs_object_id' ? 'id' : name === 'hs_lastmodifieddate' ? 'time' : ['name', 'domain'].includes(name) ? 'text' : null),
    read: (c, name) => (name === 'hs_object_id' ? c.id : name === 'hs_lastmodifieddate' ? c.updatedAt : name === 'name' ? c.name : c.domain),
    idOf: (c) => c.id,
  };

  // ------------------------------------------------------------------------------------------------------------------
  // Writes of deals, checked as HubSpot checks them.

  /** Throws the 400 HubSpot answers for a value a deal property doesn't take. */
  function checkValue(name: string, value: unknown, pipelineId: string | null): void {
    if (typeof value !== 'string') invalid(`The fake HubSpot takes ${name} as text.`);
    const v = value as string;
    const property = properties.get(name);
    if (property === undefined) invalidValue(name, `Property ${name} does not exist`, 'PROPERTY_DOESNT_EXIST');
    if (READ_ONLY.has(name)) invalidValue(name, `${name} is a read only property; its value cannot be set.`, 'READ_ONLY_VALUE');
    if (v === '') return;
    if (name === 'deal_currency_code') {
      if (!currencies().includes(v)) invalidValue(name, `"${v}" is not a part of the current effective currency codes for portal ${account.portalId}`);
    } else if (name === 'pipeline') {
      if (!pipelines.some((p) => p.id === v)) invalidValue(name, `${v} is not a valid pipeline`);
    } else if (name === 'dealstage') {
      if (!stagesOf(pipelineId).includes(v)) invalidValue(name, `${v} is not a valid deal stage of the pipeline ${String(pipelineId)}`);
    } else if (name === 'hubspot_owner_id') {
      if (!owners.some((o) => o.id === v)) invalidValue(name, `${v} is not a valid owner id`);
    } else if (name === 'amount') {
      if (!Number.isFinite(Number(v))) invalidValue(name, `${v} is not a valid number`, 'INVALID_FLOAT');
    } else if (isDropdown(property!) && !property!.options.some((o) => o.value === v)) {
      // As invalid-choice.json.
      invalidValue(name, `${v} was not one of the allowed options: [${property!.options.map((o) => o.value).join(', ')}]`);
    }
  }

  function createDeal(body: Json | null): [number, Json] {
    if (body === null || Object.keys(body).some((k) => k !== 'properties' && k !== 'associations')) invalid('The fake HubSpot takes properties and associations only.');
    const props = asJson(body!.properties);
    if (props === null || typeof props.dealname !== 'string' || typeof props.pipeline !== 'string' || typeof props.dealstage !== 'string') {
      invalid('The fake HubSpot needs a deal’s name, pipeline and stage.');
    }
    for (const [name, value] of Object.entries(props!)) checkValue(name, value, props!.pipeline as string);
    let companyId: string | null = null;
    if (body!.associations !== undefined) {
      const links = body!.associations;
      const link = Array.isArray(links) && links.length === 1 ? asJson(links[0]) : null;
      const to = asJson(link?.to)?.id;
      const types = Array.isArray(link?.types) ? link.types.map(asJson) : [];
      const primary = types.length === 1 && types[0]?.associationCategory === 'HUBSPOT_DEFINED' && types[0]?.associationTypeId === PRIMARY;
      if (typeof to !== 'string' || !primary) invalid('The fake HubSpot links a deal to one company, as its primary.');
      if (!companies.has(to as string)) invalid(`No company ${String(to)} to link the deal to.`);
      companyId = to as string;
    }
    const id = String(nextDeal++);
    const at = tick();
    const deal: Deal = {
      id, props: { ...(props as Record<string, string>), hs_lastmodifieddate: at }, createdAt: at, archivedAt: null, companyId,
      history: [{ value: props!.dealstage as string, timestamp: at }],
    };
    deals.set(id, deal);
    changes.set(id, { properties: { ...props }, ...(body!.associations !== undefined ? { associations: body!.associations } : {}) });
    return [201, dealJson(deal, everyProperty(deal))];
  }

  function patchDeal(id: string, body: Json | null): [number, unknown] {
    const deal = deals.get(id);
    // As patch-missing.json: a deal HubSpot doesn't have, or has deleted.
    if (deal === undefined || deal.archivedAt !== null) return [404, problem('resource not found')];
    const props = asJson(body?.properties);
    if (body === null || Object.keys(body).some((k) => k !== 'properties') || props === null || Object.keys(props).length === 0) invalid('The fake HubSpot changes properties only.');
    const pipeline = typeof props!.pipeline === 'string' ? props!.pipeline : deal.props.pipeline ?? null;
    for (const [name, value] of Object.entries(props!)) checkValue(name, value, pipeline);
    const at = tick();
    const before = deal.props.dealstage;
    Object.assign(deal.props, props, { hs_lastmodifieddate: at });
    if (deal.props.dealstage !== before) deal.history.unshift({ value: String(deal.props.dealstage), timestamp: at });
    changes.set(id, { properties: { ...props } });
    return [200, dealJson(deal, everyProperty(deal))];
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The server.

  const send = (res: ServerResponse, status: number, body?: unknown) => {
    if (body === undefined || body === '') return void res.writeHead(status).end();
    res.writeHead(status, { 'content-type': 'application/json;charset=utf-8' }).end(JSON.stringify(body));
  };
  /** As missing-scope-owners.json, naming the right. */
  const missingScope = (scope: string) => {
    const body = bodyOf('missing-scope-owners');
    return { ...body, errors: [{ message: 'One or more of the following scopes are required.', context: { requiredGranularScopes: [scope] } }] };
  };
  /** As account-details-bad-key.json: a key HubSpot doesn't know, on any call but the rights'. */
  const unauthorized = bodyOf('account-details-bad-key');
  /** As token-info-unknown-key.json: the rights of a key HubSpot doesn't know, an HTML page. */
  const unknownKey = (res: ServerResponse) => {
    const page = fixture('token-info-unknown-key');
    res.writeHead(404, { 'content-type': String(asJson(page.headers)?.['content-type']) }).end(String(page.body));
  };

  const DEALS = '/crm/objects/2026-09/deals';
  const COMPANIES = '/crm/objects/2026-09/companies';
  const PROPS = '/crm/properties/2026-09/deals';

  function route(method: string, url: URL, body: unknown): [number, unknown] {
    const path = url.pathname;
    const json = asJson(body);
    const need = (scope: string) => {
      if (!scopes.has(scope)) throw new Refused(403, missingScope(scope));
    };
    if (method === 'POST' && path === '/oauth/v2/private-apps/get/access-token-info') {
      return [200, { userId: 1111111, hubId: account.portalId, appId: 7654321, scopes: ['oauth', ...scopes], isUserToken: false }];
    }
    if (method === 'GET' && path === '/account-info/2026-09/details') return [200, { ...account }];

    if (method === 'GET' && path === PROPS) {
      need(READ_SCHEMAS);
      return [200, { results: [...properties.values()].map(propertyJson) }];
    }
    if (method === 'POST' && path === `${PROPS}/groups`) {
      need(WRITE_SCHEMAS);
      if (json === null || typeof json.name !== 'string' || typeof json.label !== 'string') invalid('A group needs a name and a label.');
      if (groups.has(json!.name as string)) return [409, bodyOf('group-exists')];
      groups.add(json!.name as string);
      return [201, { name: json!.name, label: json!.label, displayOrder: groups.size, archived: false }];
    }
    const propertyPath = new RegExp(`^${PROPS}/([^/]+)$`).exec(path);
    if (method === 'GET' && propertyPath) {
      need(READ_SCHEMAS);
      const property = properties.get(decodeURIComponent(propertyPath[1]!));
      return property === undefined ? [404, problem('Unable to find property', { category: 'OBJECT_NOT_FOUND' })] : [200, propertyJson(property)];
    }
    if (method === 'POST' && path === PROPS) {
      need(WRITE_SCHEMAS);
      const known = ['name', 'label', 'type', 'fieldType', 'groupName', 'description', 'options'];
      if (json === null || Object.keys(json).some((k) => !known.includes(k)) || typeof json.name !== 'string' || typeof json.label !== 'string') {
        invalid('The fake HubSpot makes a property of a name, a label, a type, a group, a description and options only.');
      }
      if (json!.type !== 'enumeration' || json!.fieldType !== 'select') invalid('The fake HubSpot makes dropdowns only.');
      if (properties.has(json!.name as string)) {
        const exists = bodyOf('property-exists');
        return [409, { ...exists, message: `A property named '${String(json!.name)}' already exists.`, context: { name: [json!.name] } }];
      }
      if (typeof json!.groupName !== 'string' || !groups.has(json!.groupName)) invalid(`No group ${String(json!.groupName)}.`);
      const options = optionsSent(json!.options);
      // live-check.md, point 3: a dropdown needs a choice.
      if (options.length === 0) invalid('Options are required for enumeration properties.', { subCategory: 'PropertyValidationError.MISSING_OPTIONS' });
      const property = newProperty({
        name: json!.name as string, label: json!.label as string, type: 'enumeration', fieldType: 'select', groupName: json!.groupName as string,
        description: typeof json!.description === 'string' ? json!.description : '', options,
      });
      properties.set(json!.name as string, property);
      return [201, propertyJson(property)];
    }
    if (method === 'PATCH' && propertyPath) {
      need(WRITE_SCHEMAS);
      const property = properties.get(decodeURIComponent(propertyPath[1]!));
      if (property === undefined) return [404, problem('Unable to find property', { category: 'OBJECT_NOT_FOUND' })];
      if (json === null || Object.keys(json).some((k) => k !== 'options')) invalid('The fake HubSpot changes the options only.');
      const options = optionsSent(json!.options);
      // live-check.md, point 3 (patch-options-empty.json): an empty list changes nothing.
      if (options.length > 0) property.options = options;
      property.json.updatedAt = new Date().toISOString();
      return [200, propertyJson(property)];
    }
    if (method === 'GET' && path === '/crm/pipelines/2026-09/deals') {
      need(READ_DEALS);
      return [200, { results: pipelines }];
    }

    if (method === 'POST' && path === `${DEALS}/search`) {
      need(READ_DEALS);
      const live = [...deals.values()].filter((d) => d.archivedAt === null);
      return [200, search(body, live, dealSearch, (d, wanted) => dealJson(d, wanted))];
    }
    if (method === 'POST' && path === `${DEALS}/batch/read`) {
      need(READ_DEALS);
      const history = Array.isArray(json?.propertiesWithHistory) && json!.propertiesWithHistory.includes('dealstage');
      // HubSpot reads a property's history for 50 objects at a time.
      const ids = inputsOf(json, history ? 50 : 100);
      const wanted = Array.isArray(json?.properties) ? (json!.properties as unknown[]).map(String) : [];
      const found = ids.map((id) => deals.get(id)).filter((d): d is Deal => d !== undefined && d.archivedAt === null);
      const missing = ids.filter((id) => !found.some((d) => d.id === id));
      return batchAnswer(found.map((d) => dealJson(d, wanted, history)), missing.length === 0 ? [] : [{
        status: 'error', category: 'OBJECT_NOT_FOUND', message: 'Could not get some DEAL objects, they may be deleted or not exist. Check that ids are valid.',
        context: { ids: missing },
      }]);
    }
    if (method === 'POST' && path === DEALS) {
      need(WRITE_DEALS);
      return createDeal(json);
    }
    const dealPath = new RegExp(`^${DEALS}/([^/]+)$`).exec(path);
    if (method === 'GET' && dealPath) {
      need(READ_DEALS);
      const deal = deals.get(decodeURIComponent(dealPath[1]!));
      // As get-deleted.json: 404 with an empty body, unless the deleted ones are asked for.
      if (deal === undefined || (deal.archivedAt !== null && url.searchParams.get('archived') !== 'true')) return [404, ''];
      const wanted = (url.searchParams.get('properties') ?? '').split(',').filter((p) => p !== '');
      const answer = dealJson(deal, wanted, url.searchParams.get('propertiesWithHistory') === 'dealstage');
      // As deal-with-history.json: the primary company twice, as primary and as plain.
      if (url.searchParams.get('associations') === 'companies' && deal.companyId !== null) {
        answer.associations = { companies: { results: [{ id: deal.companyId, type: 'deal_to_company' }, { id: deal.companyId, type: 'deal_to_company_unlabeled' }] } };
      }
      return [200, answer];
    }
    if (method === 'PATCH' && dealPath) {
      need(WRITE_DEALS);
      return patchDeal(decodeURIComponent(dealPath[1]!), json);
    }
    if (method === 'DELETE' && dealPath) {
      need(WRITE_DEALS);
      const deal = deals.get(decodeURIComponent(dealPath[1]!));
      if (deal !== undefined && deal.archivedAt === null) {
        const at = tick();
        deal.archivedAt = at;
        deal.props.hs_lastmodifieddate = at;
      }
      // delete-deal.json, delete-again.json, delete-missing.json: 204 for any id.
      return [204, ''];
    }
    if (method === 'POST' && path === '/crm/associations/2026-09/deals/companies/batch/read') {
      need(READ_DEALS);
      const ids = inputsOf(json, 1000);
      const linked = ids.map((id) => deals.get(id)).filter((d): d is Deal => d !== undefined && d.companyId !== null);
      // associations.json: the company's id a number, as HubSpot's (an id that isn't digits, as text).
      const results = linked.map((d) => ({
        from: { id: d.id },
        to: [{
          toObjectId: /^\d+$/.test(d.companyId!) ? Number(d.companyId) : d.companyId,
          associationTypes: [
            { category: 'HUBSPOT_DEFINED', typeId: PRIMARY, label: 'Primary', fromObjectTypeId: null, toObjectTypeId: null },
            { category: 'HUBSPOT_DEFINED', typeId: UNLABELED, label: null, fromObjectTypeId: null, toObjectTypeId: null },
          ],
        }],
      }));
      const errors = ids.filter((id) => !linked.some((d) => d.id === id)).map((id) => ({
        status: 'error', category: 'OBJECT_NOT_FOUND', subCategory: 'crm.associations.NO_ASSOCIATIONS_FOUND', message: `No company is associated with deal ${id}.`,
        context: { fromObjectId: [id], fromObjectType: ['deal'], toObjectType: ['company'] },
      }));
      return batchAnswer(results, errors);
    }

    if (method === 'POST' && path === `${COMPANIES}/search`) {
      need(READ_COMPANIES);
      return [200, search(body, [...companies.values()], companySearch, (c) => companyJson(c))];
    }
    if (method === 'POST' && path === `${COMPANIES}/batch/read`) {
      need(READ_COMPANIES);
      const ids = inputsOf(json, 100);
      const found = ids.map((id) => companies.get(id)).filter((c): c is Company => c !== undefined);
      const missing = ids.filter((id) => !companies.has(id));
      return batchAnswer(found.map(companyJson), missing.length === 0 ? [] : [{
        status: 'error', category: 'OBJECT_NOT_FOUND', message: 'Could not get some COMPANY objects, they may be deleted or not exist.', context: { ids: missing },
      }]);
    }
    if (method === 'POST' && path === COMPANIES) {
      need(WRITE_COMPANIES);
      const props = asJson(json?.properties);
      const fits = json !== null && Object.keys(json).every((k) => k === 'properties') && props !== null && typeof props.name === 'string'
        && Object.keys(props).every((k) => k === 'name' || k === 'domain') && (props.domain === undefined || typeof props.domain === 'string');
      if (!fits) invalid('The fake HubSpot makes a company of a name and a domain only.');
      // create-company-same-domain.json: a second company with a domain taken is made.
      const at = tick();
      const company: Company = { id: String(nextCompany++), name: props!.name as string, domain: (props!.domain as string | undefined) ?? '', createdAt: at, updatedAt: at };
      companies.set(company.id, company);
      const answer = companyJson(company);
      return [201, { ...answer, properties: { ...(answer.properties as Json), website: company.domain === '' ? null : company.domain } }];
    }

    if (method === 'GET' && path === '/crm/owners/2026-09') {
      need(READ_OWNERS);
      const limit = Number(url.searchParams.get('limit') ?? 100);
      const after = Number(url.searchParams.get('after') ?? 0);
      if (!Number.isInteger(limit) || limit < 1 || limit > 500 || !Number.isInteger(after) || after < 0) invalid('Invalid limit or after');
      const archived = url.searchParams.get('archived') === 'true';
      const listed = owners.filter((o) => o.archived === archived);
      const page = listed.slice(after, after + limit);
      return [200, { results: page.map(ownerJson), ...(after + limit < listed.length ? { paging: { next: { after: String(after + limit) } } } : {}) }];
    }
    return [404, problem(`Not found: ${method} ${path}`)];
  }

  function answer(req: IncomingMessage, raw: string, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://fake-hubspot');
    const method = req.method ?? 'GET';
    let body: unknown = null;
    try {
      body = raw === '' ? null : JSON.parse(raw);
    } catch {
      return send(res, 400, problem('Invalid input JSON', { category: 'VALIDATION_ERROR' }));
    }
    requests.push({
      method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, hadKey: req.headers.authorization !== undefined, at: Date.now(),
    });
    const failing = failures.findIndex((f) => url.pathname.startsWith(f.path));
    if (failing !== -1) {
      const f = failures[failing]!;
      if (f.skip > 0) f.skip -= 1;
      else {
        failures.splice(failing, 1);
        return send(res, f.status, f.body ?? problem('The fake HubSpot failed on purpose.'));
      }
    }
    // The rights' call reads the key in its body, the header or not.
    if (method === 'POST' && url.pathname === '/oauth/v2/private-apps/get/access-token-info' && asJson(body)?.tokenKey !== key) return unknownKey(res);
    if (req.headers.authorization !== `Bearer ${key}`) return send(res, 401, unauthorized);
    try {
      const [status, out] = route(method, url, body);
      return send(res, status, out);
    } catch (error) {
      if (error instanceof Refused) return send(res, error.status, error.body);
      throw error;
    }
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The seeder: Desk's shape in, HubSpot's records kept.

  const keepCompany = (c: CrmCompany) => {
    companies.set(c.id, { id: c.id, name: c.name, domain: domainOf(c.website) ?? '', createdAt: started, updatedAt: started });
  };
  const ownerFor = (name: string): string | null => {
    const trimmed = name.trim();
    if (trimmed === '') return null;
    const [firstName, ...rest] = trimmed.split(' ');
    const lastName = rest.join(' ');
    const found = owners.find((o) => o.firstName === firstName && o.lastName === lastName);
    if (found) return found.id;
    const owner: Owner = { id: String(nextOwner++), firstName: firstName!, lastName, archived: false, createdAt: started };
    owners.push(owner);
    return owner.id;
  };
  /** The field Desk uses, as a deal's partner is seeded: Desk's own, made first (labeled Partner) when there is none. */
  const deskField = (): Property => {
    let field = properties.get(DESK_FIELD);
    if (field === undefined) {
      groups.add(DESK_GROUP);
      field = newProperty({ name: DESK_FIELD, label: 'Partner', type: 'enumeration', fieldType: 'select', groupName: DESK_GROUP, description: DESK_DESCRIPTION, options: [] });
      properties.set(DESK_FIELD, field);
    }
    return field;
  };
  const partnerOf = (ids: readonly string[]): string | null => {
    if (ids.length > 1) throw new Error('A HubSpot deal names one partner.');
    const value = ids[0] ?? null;
    if (value === null) return null;
    const field = deskField();
    if (!field.options.some((o) => o.value === value)) field.options.push({ label: value, value, displayOrder: field.options.length, hidden: false });
    return value;
  };
  /** A stage's value split into HubSpot's pipeline and stage; a value without a pipeline is in `default`. */
  const stageOf = (value: string): { pipeline: string; stage: string } => {
    const pipeline = pipelineOf(value);
    return pipeline === null ? { pipeline: 'default', stage: value } : { pipeline, stage: value.slice(pipeline.length + 1) };
  };
  const dealOf = (id: string) => {
    const deal = deals.get(id);
    if (deal === undefined) throw new Error(`The fake HubSpot has no deal ${id}.`);
    return deal;
  };
  // A close day as HubSpot keeps a datetime: noon UTC, the same day in the account's time zone.
  const closeOf = (day: string | null) => (day === null ? null : `${day}T12:00:00.000Z`);

  const seed: CrmSeeder & HubSpotSeedExtras = {
    async company(company) {
      keepCompany(company);
    },
    async partner(p) {
      const field = deskField();
      const at = field.options.findIndex((o) => o.value === p.id);
      if (at === -1) field.options.push({ label: p.name, value: p.id, displayOrder: field.options.length, hidden: false });
      else field.options[at] = { ...field.options[at]!, label: p.name, hidden: false };
    },
    async accountField(field) {
      const options = (field.choices ?? []).map((c, i) => ({ label: c.label, value: c.value, displayOrder: i, hidden: c.hidden }));
      const select = field.type === 'select';
      properties.set(field.name, newProperty({
        name: field.name, label: field.label, type: select ? 'enumeration' : 'string', fieldType: select ? 'select' : 'text', groupName: 'dealinformation',
        description: '', options,
      }));
    },
    async putDeal(deal: CrmDeal) {
      if (deal.company !== null && !companies.has(deal.company.id)) keepCompany(deal.company);
      const { pipeline, stage } = stageOf(deal.stage);
      deals.set(deal.id, {
        id: deal.id,
        props: {
          dealname: deal.name, pipeline, dealstage: stage, amount: deal.amount === null ? null : String(deal.amount.value),
          deal_currency_code: deal.amount?.currency ?? null, closedate: closeOf(deal.closeDate), hubspot_owner_id: ownerFor(deal.ownerName),
          hs_lastmodifieddate: deal.updatedAt, [DESK_FIELD]: partnerOf(deal.partnerCompanyIds),
        },
        createdAt: deal.updatedAt, archivedAt: deal.deletedAt, companyId: deal.company?.id ?? null,
        history: deal.stageChangedAt === null ? [] : [{ value: stage, timestamp: deal.stageChangedAt }],
      });
      keepTime(deal.updatedAt);
    },
    async update(id, patch) {
      const deal = dealOf(id);
      const updatedAt = patch.updatedAt ?? tick();
      const next = patch.stage === undefined ? null : stageOf(patch.stage);
      const moved = next !== null && (next.pipeline !== deal.props.pipeline || next.stage !== deal.props.dealstage);
      const stageNow = next?.stage ?? String(deal.props.dealstage);
      if (patch.stageChangedAt !== undefined) deal.history = patch.stageChangedAt === null ? [] : [{ value: stageNow, timestamp: patch.stageChangedAt }];
      else if (moved) deal.history.unshift({ value: stageNow, timestamp: updatedAt });
      if (next !== null) Object.assign(deal.props, { pipeline: next.pipeline, dealstage: next.stage });
      if (patch.name !== undefined) deal.props.dealname = patch.name;
      if (patch.company !== undefined) {
        if (patch.company !== null && !companies.has(patch.company.id)) keepCompany(patch.company);
        deal.companyId = patch.company?.id ?? null;
      }
      if (patch.partnerCompanyIds !== undefined) deal.props[DESK_FIELD] = partnerOf(patch.partnerCompanyIds);
      if (patch.amount !== undefined) {
        deal.props.amount = patch.amount === null ? null : String(patch.amount.value);
        deal.props.deal_currency_code = patch.amount?.currency ?? null;
      }
      if (patch.closeDate !== undefined) deal.props.closedate = closeOf(patch.closeDate);
      if (patch.ownerName !== undefined) deal.props.hubspot_owner_id = ownerFor(patch.ownerName);
      if (patch.deletedAt !== undefined) deal.archivedAt = patch.deletedAt;
      deal.props.hs_lastmodifieddate = updatedAt;
      keepTime(updatedAt);
    },
    async remove(id, mode) {
      const deal = dealOf(id);
      if (mode === 'destroy') {
        deals.delete(id);
        return;
      }
      const at = tick();
      deal.archivedAt = at;
      deal.props.hs_lastmodifieddate = at;
    },
    pipelines(list) {
      pipelines = list.map((p, order) => ({
        id: p.id, label: p.label, displayOrder: order, archived: false, createdAt: started, updatedAt: started,
        stages: p.stages.map((s, i) => ({
          id: s.id, label: s.label, displayOrder: i, archived: false, writePermissions: 'CRM_PERMISSIONS_ENFORCEMENT', createdAt: started, updatedAt: started,
          metadata: { isClosed: String(s.probability === 0 || s.probability === 1), probability: s.probability.toFixed(1) },
        })),
      }));
    },
    failNext(status, body, where = {}) {
      failures.push({ status, body, path: where.path ?? '/', skip: where.skip ?? 0 });
    },
    archiveOwner(name) {
      const owner = owners.find((o) => `${o.firstName} ${o.lastName}`.trim() === name.trim());
      if (owner === undefined) throw new Error(`The fake HubSpot has no owner ${name}.`);
      owner.archived = true;
    },
    requests,
    lastChange: (id) => changes.get(id) ?? null,
  };

  const server: Server = createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => { raw += chunk; });
    req.on('end', () => {
      try {
        answer(req, raw, res);
      } catch {
        send(res, 500, problem('The fake HubSpot broke.'));
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`, key, seed,
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}
