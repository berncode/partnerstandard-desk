// A Twenty in memory, for tests and the end-to-end checks: a node:http server on 127.0.0.1 (a free port) that keeps
// companies, opportunities, the opportunity object's fields and stage options, workspace members and the stage history,
// and answers the REST calls the adapter makes in the shapes Twenty v2.50.1 answered in the live check (fixtures/).
// Stateful, not a replay: the CRM contract suite seeds and changes data through `seed`, a CrmSeeder.
//
// As the live server did: a list leaves out deals in the trash unless its filter asks for `deletedAt[is]:NOT_NULL`;
// lists are paged by an opaque cursor (`starting_after`); `depth=1` adds the company, the partner and the owner; a wrong
// key is a 401 on every /rest call; a second field named partner is a 400 METADATA_VALIDATION_ERROR (NOT_AVAILABLE); a
// company's website is unique, the trash included (a 400 "duplicate entry"); a create, a change and a soft delete move
// the deal's `updatedAt`.
// Stricter than Twenty where that catches a mistake: an unknown filter, order or field is a 400, a stage change that
// leaves out an existing option is refused, a deal or company sent with a field Desk never sends is refused, and a
// DELETE without `soft_delete=true` (Twenty's delete for good) is refused.
//
// GraphQL (`POST /graphql`): only the group-by of opportunities the adapter's totals send, as the live check of
// 2026-11-30 asked and Twenty answered it (fixtures/totals-*.json): a count, a sum of micros and a count of deals with an
// amount, grouped by stage or by the amount's currency, filtered
// by `and`, `or`, the stage (`in`) and the close date (`gte`, `lte`, `gt`, `is: NULL`), the trash never counted. As Twenty
// did, it refuses a second root ("Duplicate root resolver"), a stage it doesn't have (the enum's error) and a wrong key
// (FORBIDDEN, totals-bad-key.json), each with 200.
// Stricter: any other root, argument, filter, field, alias of a field or variable is refused (a 400).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { CrmCompany, CrmDeal, CrmSeeder } from '@partner-desk/core';

type Json = Record<string, unknown>;

export const FAKE_TWENTY_KEY = 'fake-twenty-api-key-for-tests-0000';

/** The ids the live server's objects had (fixtures), and one for the company object, which the fixtures leave out. */
const OPPORTUNITY_OBJECT_ID = '4a52d8b4-92cb-4d0b-bd55-eccb3388233e';
const COMPANY_OBJECT_ID = 'a9b0c1d2-3e4f-4a5b-8c6d-7e8f9a0b1c2d';
const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001';

// `__dirname`, not `import.meta.url`: Playwright loads this file as CommonJS (the end-to-end checks), Vitest gives it too.
const fixture = (name: string): Json => JSON.parse(readFileSync(join(__dirname, 'fixtures', `${name}.json`), 'utf8')) as Json;
const asJson = (value: unknown): Json | null => (typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null);

export interface FakeTwentyOptions {
  /** What `client-config` gives as `appVersion`. Default 'v2.50.1', as the live server. */
  version?: string;
  /** The key the fake accepts. Default FAKE_TWENTY_KEY. */
  key?: string;
  /** False: the key may not change the data model, and every metadata write answers 403. Default true. */
  mayChangeModel?: boolean;
  /** At most this many records a page, whatever `limit` asks. Default 200. */
  maxPageSize?: number;
}

export interface FakeTwentyRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  /** The JSON body sent, or null. */
  body: unknown;
  /** An Authorization header was sent, right or wrong. */
  hadKey: boolean;
}

export interface FakeTwentyField {
  name: string;
  type: string;
  label?: string;
  isActive?: boolean;
  settings?: Json;
  relationTargetObjectMetadataId?: string | null;
}

export interface FakeTwenty {
  /** Where it listens, `http://127.0.0.1:{port}`: the address a person would type. */
  url: string;
  key: string;
  seed: CrmSeeder;
  /** Every request, in the order they came. */
  readonly requests: FakeTwentyRequest[];
  /** What `client-config` answers; a test may change it (another API address, another version). */
  config: { appVersion: string; serverUrl: string; frontDomain: string };
  /** Revokes the key, as a person would in Twenty: every /rest call after it is a 401. */
  revokeKey(): void;
  /** A new key, as a person makes one in Twenty after the old one was revoked: only it is accepted from then on. */
  useKey(next: string): void;
  /** Adds a field to the opportunity object, as a person would by hand. */
  addField(field: FakeTwentyField): void;
  /** Adds the partner relation as Desk's setup makes it, as a second tab would. */
  addPartnerRelation(): void;
  /** Moves a company to the trash, as a person would in Twenty: no list finds it, and its website stays taken. */
  trashCompany(id: string): void;
  /** The next request whose path starts with `path`, after `skip` of them, answers `status` instead. Once. */
  failNext(path: string, status: number, skip?: number): void;
  /** Orders a deal within its millisecond, as Twenty's finer clock does (its `updatedAt` shows milliseconds only). */
  setSubMillisecond(dealId: string, micros: number): void;
  /** Empties a deal's amount and keeps its currency, as a person clearing the amount by hand in Twenty does. */
  clearAmount(dealId: string): void;
  /** Runs before each request is answered. */
  onRequest: ((request: FakeTwentyRequest) => void) | null;
  close(): Promise<void>;
}

interface Field {
  id: string;
  name: string;
  label: string;
  type: string;
  isActive: boolean;
  options: Array<{ id: string; color: string; label: string; value: string; position: number }> | null;
  settings: Json | null;
  relationTargetObjectMetadataId: string | null;
  description: string | null;
  icon: string | null;
  isNullable: boolean;
  createdAt: string;
}

interface Company { id: string; name: string; url: string; createdAt: string; updatedAt: string; deletedAt: string | null }

interface Opportunity {
  id: string; name: string; companyId: string | null; partnerId: string | null; ownerId: string | null; stage: string;
  amountMicros: number | null; currencyCode: string | null; closeDate: string | null; createdAt: string; updatedAt: string;
  deletedAt: string | null;
  /** Twenty's microseconds within the millisecond `updatedAt` shows. */
  sub: number;
}

interface Member { id: string; firstName: string; lastName: string }
interface Activity { id: string; opportunityId: string; happensAt: string; properties: Json; created: boolean }

const ACTOR = { source: 'API', workspaceMemberId: null, name: 'PartnerStandard Desk', context: {} };
const links = (url: string) => ({ primaryLinkLabel: '', primaryLinkUrl: url, secondaryLinks: [] });
/** As Twenty stores a website: without the scheme, `www.` or a trailing slash. */
const stored = (website: string) => website.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '').replace(/\/+$/, '');

class BadRequest extends Error {}
/** A stage the filter names that Twenty doesn't have: its enum refuses it (totals-unknown-stage.json). */
class UnknownStage extends Error {
  constructor(readonly value: string) {
    super(value);
  }
}

/** A GraphQL value, as far as Desk's queries and the live check's go. */
type GqlValue =
  | { kind: 'string'; value: string } | { kind: 'name'; value: string } | { kind: 'variable'; value: string }
  | { kind: 'list'; items: GqlValue[] } | { kind: 'object'; fields: Array<[string, GqlValue]> };
interface GqlField { alias: string | null; name: string; args: Array<[string, GqlValue]>; selection: GqlField[] | null }

/**
 * The root fields of a GraphQL document of one operation, `{ … }` or `query Name($v: Type) { … }` (its variables'
 * definitions skipped). Commas count as spaces, as in GraphQL. Throws BadRequest for anything else.
 */
function parseGraphql(source: string): GqlField[] {
  let at = 0;
  const fail = (): never => {
    throw new BadRequest(`Syntax Error at ${at}`);
  };
  const peek = (): string | undefined => {
    while (at < source.length && /[\s,]/.test(source[at]!)) at += 1;
    return source[at];
  };
  const take = (c: string) => {
    if (peek() !== c) fail();
    at += 1;
  };
  const name = (): string => {
    peek();
    const match = /^[_A-Za-z][_0-9A-Za-z]*/.exec(source.slice(at));
    if (!match) return fail();
    at += match[0].length;
    return match[0];
  };
  const until = (end: string, read: () => void) => {
    while (peek() !== end) {
      if (at >= source.length) fail();
      read();
    }
    at += 1;
  };
  const value = (): GqlValue => {
    const c = peek();
    if (c === '$') {
      at += 1;
      return { kind: 'variable', value: name() };
    }
    if (c === '"') {
      const match = /^"(?:[^"\\]|\\.)*"/.exec(source.slice(at));
      if (!match) return fail();
      at += match[0].length;
      try {
        return { kind: 'string', value: JSON.parse(match[0]) as string };
      } catch {
        return fail();
      }
    }
    if (c === '[') {
      at += 1;
      const items: GqlValue[] = [];
      until(']', () => items.push(value()));
      return { kind: 'list', items };
    }
    if (c === '{') {
      at += 1;
      const fields: Array<[string, GqlValue]> = [];
      until('}', () => {
        const key = name();
        take(':');
        fields.push([key, value()]);
      });
      return { kind: 'object', fields };
    }
    return { kind: 'name', value: name() };
  };
  const selection = (): GqlField[] => {
    take('{');
    const fields: GqlField[] = [];
    until('}', () => {
      let alias: string | null = null;
      let field = name();
      if (peek() === ':') {
        at += 1;
        alias = field;
        field = name();
      }
      const args: Array<[string, GqlValue]> = [];
      if (peek() === '(') {
        at += 1;
        until(')', () => {
          const key = name();
          take(':');
          args.push([key, value()]);
        });
      }
      fields.push({ alias, name: field, args, selection: peek() === '{' ? selection() : null });
    });
    return fields;
  };
  if (peek() !== '{') {
    if (name() !== 'query') fail();
    if (peek() !== '(' && peek() !== '{') name();
    if (peek() === '(') {
      const end = source.indexOf(')', at);
      if (end === -1) fail();
      at = end + 1;
    }
  }
  const roots = selection();
  if (peek() !== undefined) fail();
  return roots;
}

export async function startFakeTwenty(options: FakeTwentyOptions = {}): Promise<FakeTwenty> {
  let key = options.key ?? FAKE_TWENTY_KEY;
  const maxPageSize = options.maxPageSize ?? 200;
  const mayChangeModel = options.mayChangeModel ?? true;
  let revoked = false;
  const requests: FakeTwentyRequest[] = [];
  const failures: Array<{ path: string; status: number; skip: number }> = [];
  const companies = new Map<string, Company>();
  const opportunities = new Map<string, Opportunity>();
  const members: Member[] = [];
  const activities: Activity[] = [];
  const started = '2026-08-20T09:06:04.063Z';
  /**
   * The latest time the fake holds or gave, in milliseconds. A change it makes is dated a second past it, and never
   * before now, as Twenty dates a change with its own clock: a read caught up at a time before now (Ruling 31) finds it.
   */
  let clock = 0;

  // The opportunity object as the live server listed it, its stage options with their ids and colors.
  const opportunityFields: Field[] = (asJson(fixture('metadata-opportunity').object)!.fields as Json[]).map((f) => ({
    id: f.id as string, name: f.name as string, label: f.label as string, type: f.type as string, isActive: true,
    options: Array.isArray(f.options) ? (f.options as Field['options'])!.map((o) => ({ ...o })) : null,
    settings: asJson(f.settings), relationTargetObjectMetadataId: null, description: null, icon: null, isNullable: true, createdAt: started,
  }));
  const companyFields: Field[] = ['id', 'name', 'domainName', 'createdAt', 'updatedAt', 'deletedAt'].map((name) => ({
    id: randomUUID(), name, label: name, type: name === 'domainName' ? 'LINKS' : name.endsWith('At') ? 'DATE_TIME' : name === 'id' ? 'UUID' : 'TEXT',
    isActive: true, options: null, settings: null, relationTargetObjectMetadataId: null, description: null, icon: null, isNullable: true, createdAt: started,
  }));
  const partnerField = () => opportunityFields.find((f) => f.name === 'partner');
  const hasPartnerRelation = () => partnerField()?.type === 'RELATION';

  const keepTime = (iso: string | null) => {
    const at = iso === null ? NaN : Date.parse(iso);
    if (Number.isFinite(at)) clock = Math.max(clock, at);
  };
  const tick = () => {
    clock = Math.max(clock + 1000, Date.now());
    return new Date(clock).toISOString();
  };

  function addPartnerRelation(meta: { label?: string; icon?: string | null; description?: string | null; targetFieldLabel?: string } = {}): Field {
    const field: Field = {
      id: randomUUID(), name: 'partner', label: meta.label ?? 'Partner', type: 'RELATION', isActive: true, options: null,
      settings: { onDelete: 'SET_NULL', relationType: 'MANY_TO_ONE', joinColumnName: 'partnerId' },
      relationTargetObjectMetadataId: COMPANY_OBJECT_ID, description: meta.description ?? null, icon: meta.icon ?? null, isNullable: true,
      createdAt: new Date().toISOString(),
    };
    opportunityFields.push(field);
    companyFields.push({
      id: randomUUID(), name: 'partnerOpportunities', label: meta.targetFieldLabel ?? 'Partner opportunities', type: 'RELATION', isActive: true,
      options: null, settings: { relationType: 'ONE_TO_MANY' }, relationTargetObjectMetadataId: OPPORTUNITY_OBJECT_ID, description: null, icon: null,
      isNullable: true, createdAt: field.createdAt,
    });
    return field;
  }

  // ------------------------------------------------------------------------------------------------------------------
  // Answers, in the fixtures' shapes.

  const fieldOfObject = (f: Field) => ({
    id: f.id, name: f.name, type: f.type, label: f.label, isActive: f.isActive, ...(f.options ? { options: f.options } : {}),
    ...(f.settings ? { settings: f.settings } : {}), ...(f.type === 'RELATION' ? { relationTargetObjectMetadataId: f.relationTargetObjectMetadataId } : {}),
  });
  /** A field as `POST` and `PATCH /rest/metadata/fields` answer it: at the top level (create-field.json, patch-stage.json). */
  const fieldAnswer = (f: Field, objectId: string) => ({
    id: f.id, universalIdentifier: randomUUID(), label: f.label, name: f.name, objectMetadataId: objectId, type: f.type, workspaceId: WORKSPACE_ID,
    defaultValue: f.name === 'stage' ? '\'NEW\'' : null, isActive: f.isActive, isLabelSyncedWithName: false, isSystem: false, isUIEditable: true,
    isUIReadOnly: false, writability: 'OPEN', options: f.options, createdAt: f.createdAt, updatedAt: new Date().toISOString(),
    description: f.description, icon: f.icon, isNullable: f.isNullable, isUnique: false, isSearchable: false, isAuditLogged: true,
    ...(f.settings ? { settings: f.settings } : {}), applicationId: '1756364d-b20d-43d0-8295-b52093625167',
  });
  const objectsAnswer = () => ({
    data: [
      { id: OPPORTUNITY_OBJECT_ID, nameSingular: 'opportunity', namePlural: 'opportunities', labelSingular: 'Opportunity', fields: opportunityFields.map(fieldOfObject) },
      { id: COMPANY_OBJECT_ID, nameSingular: 'company', namePlural: 'companies', labelSingular: 'Company', fields: companyFields.map(fieldOfObject) },
    ],
    pageInfo: { startCursor: null, endCursor: null, hasNextPage: false, hasPreviousPage: false },
    totalCount: 2,
  });

  const companyJson = (c: Company): Json => ({
    id: c.id, createdAt: c.createdAt, updatedAt: c.updatedAt, deletedAt: c.deletedAt, name: c.name,
    address: { addressStreet1: '', addressStreet2: '', addressCity: '', addressPostcode: '', addressState: '', addressCountry: '', addressLat: null, addressLng: null },
    linkedinLink: links(''), annualRevenue: { amountMicros: null, currencyCode: null }, createdBy: ACTOR, updatedBy: ACTOR, domainName: links(c.url),
    position: 0, accountOwnerId: null,
  });
  const relatedCompany = (id: string | null) => {
    const c = id === null ? undefined : companies.get(id);
    return c ? { id: c.id, name: c.name, domainName: links(c.url) } : null;
  };
  const memberJson = (id: string | null) => {
    const m = members.find((x) => x.id === id);
    return m ? { id: m.id, name: { firstName: m.firstName, lastName: m.lastName }, colorScheme: 'System', locale: 'en' } : null;
  };
  const opportunityJson = (o: Opportunity, depth: number): Json => {
    const partner = hasPartnerRelation();
    const base: Json = {
      id: o.id, createdAt: o.createdAt, updatedAt: o.updatedAt, deletedAt: o.deletedAt, name: o.name,
      amount: { amountMicros: o.amountMicros, currencyCode: o.currencyCode }, closeDate: o.closeDate, createdBy: ACTOR, updatedBy: ACTOR, position: 0,
      companyId: o.companyId, pointOfContactId: null, ownerId: o.ownerId, ...(partner ? { partnerId: o.partnerId } : {}), stage: o.stage,
    };
    if (depth < 1) return base;
    return {
      ...base, pointOfContact: null, owner: memberJson(o.ownerId), company: relatedCompany(o.companyId), noteTargets: [], taskTargets: [],
      calendarEventTargets: [], messageThreadTargets: [], ...(partner ? { partner: relatedCompany(o.partnerId) } : {}), agentChatThreadTargets: [], attachments: [],
    };
  };
  const activityJson = (a: Activity): Json => ({
    id: a.id, createdAt: a.happensAt, updatedAt: a.happensAt, deletedAt: null, createdBy: { ...ACTOR, source: 'MANUAL' }, updatedBy: { ...ACTOR, source: 'MANUAL' },
    happensAt: a.happensAt, linkedRecordCachedName: '', linkedRecordId: null, properties: a.properties, linkedObjectMetadataId: null,
    targetCompanyId: null, targetNoteId: null, targetOpportunityId: a.opportunityId, targetPersonId: null, targetTaskId: null, workspaceMemberId: null,
    timelineActivityTypeSnapshot: a.created
      ? { name: 'recordCreated', label: 'was created by', action: 'created' }
      : { name: 'recordUpdated', label: 'updated', action: 'updated' },
    position: 0,
  });

  // ------------------------------------------------------------------------------------------------------------------
  // Filters, orders and pages, as Twenty's REST API reads them.

  type Row = { json: Json; sub: number };

  /** `and(…)`, `or(…)`, `not(…)` and `path[op]:value`, where value is "quoted", NULL or NOT_NULL. */
  function parseFilter(source: string, fields: readonly string[]): (row: Json) => boolean {
    let at = 0;
    const fail = () => { throw new BadRequest(`Unsupported filter: ${source}`); };
    const expression = (): ((row: Json) => boolean) => {
      const group = /^(and|or|not)\(/.exec(source.slice(at));
      if (group) {
        at += group[0].length;
        const parts = [expression()];
        while (source[at] === ',') {
          at += 1;
          parts.push(expression());
        }
        if (source[at] !== ')') fail();
        at += 1;
        if (group[1] === 'and') return (row) => parts.every((p) => p(row));
        if (group[1] === 'or') return (row) => parts.some((p) => p(row));
        if (parts.length !== 1) fail();
        return (row) => !parts[0]!(row);
      }
      const head = /^([A-Za-z.]+)\[([a-zA-Z]+)\]:/.exec(source.slice(at));
      if (!head) return fail();
      at += head[0].length;
      const [, path, op] = head as unknown as [string, string, string];
      if (!fields.includes(path)) fail();
      let value: string | null;
      if (source[at] === '"') {
        const end = source.indexOf('"', at + 1);
        if (end === -1) fail();
        value = source.slice(at + 1, end);
        at = end + 1;
      } else {
        const bare = /^(NOT_NULL|NULL)/.exec(source.slice(at));
        if (!bare) return fail();
        value = bare[1]!;
        at += bare[0].length;
      }
      const read = (row: Json): unknown => path.split('.').reduce<unknown>((v, k) => asJson(v)?.[k], row);
      const compare = (a: unknown, b: string): number => {
        const x = typeof a === 'string' ? Date.parse(a) : NaN;
        const y = Date.parse(b);
        if (Number.isFinite(x) && Number.isFinite(y) && /^\d{4}-/.test(b)) return x - y;
        const s = String(a ?? '');
        return s < b ? -1 : s > b ? 1 : 0;
      };
      switch (op) {
        case 'is': return value === 'NULL' ? (row) => read(row) === null : value === 'NOT_NULL' ? (row) => read(row) !== null && read(row) !== undefined : fail();
        case 'eq': return (row) => read(row) !== null && compare(read(row), value!) === 0;
        case 'gte': return (row) => read(row) !== null && compare(read(row), value!) >= 0;
        case 'lte': return (row) => read(row) !== null && compare(read(row), value!) <= 0;
        case 'ilike': {
          const pattern = new RegExp(`^${value!.split('%').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/_/g, '.')).join('.*')}$`, 'i');
          return (row) => typeof read(row) === 'string' && pattern.test(read(row) as string);
        }
        default: return fail();
      }
    };
    const predicate = expression();
    if (at !== source.length) fail();
    return predicate;
  }

  /** `field[AscNullsFirst]` and the like, ties by id: what Twenty's cursor holds. */
  function parseOrder(source: string | null, fields: readonly string[]): (a: Row, b: Row) => number {
    const byId = (a: Row, b: Row) => String(a.json.id) < String(b.json.id) ? -1 : String(a.json.id) > String(b.json.id) ? 1 : 0;
    if (source === null) return byId;
    const match = /^([A-Za-z]+)\[(Asc|Desc)Nulls(First|Last)\]$/.exec(source);
    if (!match || !fields.includes(match[1]!)) throw new BadRequest(`Unsupported order: ${source}`);
    const [, field, direction] = match as unknown as [string, string, string];
    const sign = direction === 'Asc' ? 1 : -1;
    return (a, b) => {
      const x = Date.parse(String(a.json[field])) * 1000 + (field === 'updatedAt' ? a.sub : 0);
      const y = Date.parse(String(b.json[field])) * 1000 + (field === 'updatedAt' ? b.sub : 0);
      return (x !== y ? sign * (x - y) : 0) || byId(a, b);
    };
  }

  const cursorOf = (row: Row) => Buffer.from(JSON.stringify({ id: row.json.id, updatedAt: row.json.updatedAt, happensAt: row.json.happensAt, sub: row.sub })).toString('base64url');
  const rowOfCursor = (cursor: string): Row => {
    try {
      const value = asJson(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
      if (value) return { json: value, sub: typeof value.sub === 'number' ? value.sub : 0 };
    } catch { /* below */ }
    throw new BadRequest('Invalid cursor');
  };

  function list(plural: string, all: Row[], query: URLSearchParams, fields: readonly string[], orders: readonly string[]): Json {
    const filter = query.get('filter');
    const withDeleted = filter !== null && /deletedAt\[is\]:NOT_NULL/.test(filter);
    const keep = filter === null ? () => true : parseFilter(filter, fields);
    const order = parseOrder(query.get('order_by'), orders);
    const rows = all.filter((r) => (withDeleted || r.json.deletedAt === null || r.json.deletedAt === undefined) && keep(r.json)).sort(order);
    const after = query.get('starting_after');
    const from = after === null ? null : rowOfCursor(after);
    const start = from === null ? rows : rows.filter((r) => order(r, from) > 0);
    const asked = Number(query.get('limit') ?? 60);
    if (!Number.isInteger(asked) || asked < 1) throw new BadRequest('Invalid limit');
    const page = start.slice(0, Math.min(asked, maxPageSize));
    return {
      data: { [plural]: page.map((r) => r.json) },
      totalCount: rows.length,
      pageInfo: {
        startCursor: page[0] ? cursorOf(page[0]) : null, endCursor: page.length > 0 ? cursorOf(page.at(-1)!) : null,
        hasNextPage: start.length > page.length, hasPreviousPage: after !== null,
      },
    };
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The server.

  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
  };
  const badRequest = (message: string) => ({ statusCode: 400, error: 'BadRequestException', messages: [message] });
  const forbidden = { statusCode: 403, error: 'FORBIDDEN', messages: ['Permission denied'] };
  /** As Twenty answers a deal it doesn't have, or has in the trash (live check: the status). The body is the fake's. */
  const recordNotFound = { statusCode: 404, error: 'NotFoundException', messages: ['Record not found'] };

  function answer(req: IncomingMessage, raw: string, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://fake-twenty');
    const method = req.method ?? 'GET';
    let body: unknown = null;
    try {
      body = raw === '' ? null : JSON.parse(raw);
    } catch {
      return send(res, 400, badRequest('Invalid JSON'));
    }
    const request: FakeTwentyRequest = {
      method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, hadKey: req.headers.authorization !== undefined,
    };
    requests.push(request);
    fake.onRequest?.(request);
    const failing = failures.findIndex((f) => url.pathname.startsWith(f.path));
    if (failing !== -1) {
      const f = failures[failing]!;
      if (f.skip > 0) f.skip -= 1;
      else {
        failures.splice(failing, 1);
        return send(res, f.status, { statusCode: f.status, error: 'FAKE_FAILURE', messages: ['The fake Twenty failed on purpose.'] });
      }
    }

    if (method === 'GET' && url.pathname === '/client-config') return send(res, 200, fake.config);
    if (method === 'POST' && url.pathname === '/graphql') {
      // As Twenty's GraphQL refused a made-up key: 200 and FORBIDDEN (totals-bad-key.json); its REST says 401 (unauthorized.json).
      if (revoked || req.headers.authorization !== `Bearer ${key}`) return send(res, 200, fixture('totals-bad-key').body);
      return graphql(res, body);
    }
    if (!url.pathname.startsWith('/rest/')) return send(res, 404, { statusCode: 404, error: 'Not Found', messages: [`Cannot ${method} ${url.pathname}`] });
    if (revoked || req.headers.authorization !== `Bearer ${key}`) return send(res, 401, fixture('unauthorized').body);

    try {
      if (method === 'GET' && url.pathname === '/rest/metadata/objects') return send(res, 200, objectsAnswer());
      if (method === 'POST' && url.pathname === '/rest/metadata/fields') return createField(res, asJson(body));
      const patch = /^\/rest\/metadata\/fields\/([^/]+)$/.exec(url.pathname);
      if (method === 'PATCH' && patch) return patchField(res, decodeURIComponent(patch[1]!), asJson(body));
      if (method === 'GET' && url.pathname === '/rest/opportunities') {
        const depth = Number(url.searchParams.get('depth') ?? 0);
        const rows = [...opportunities.values()].map((o) => ({ json: opportunityJson(o, depth), sub: o.sub }));
        const fields = ['id', 'name', 'stage', 'updatedAt', 'deletedAt', 'companyId', ...(hasPartnerRelation() ? ['partnerId'] : [])];
        return send(res, 200, list('opportunities', rows, url.searchParams, fields, ['updatedAt', 'createdAt', 'id']));
      }
      if (method === 'POST' && url.pathname === '/rest/opportunities') return createOpportunity(res, asJson(body));
      const one = /^\/rest\/opportunities\/([^/]+)$/.exec(url.pathname);
      if (method === 'GET' && one) {
        const o = opportunities.get(decodeURIComponent(one[1]!));
        // As Twenty answers (live check): 404 for a deal it doesn't have, and for one in the trash.
        if (!o || o.deletedAt !== null) return send(res, 404, recordNotFound);
        return send(res, 200, { data: { opportunity: opportunityJson(o, Number(url.searchParams.get('depth') ?? 0)) } });
      }
      if (method === 'PATCH' && one) return patchOpportunity(res, decodeURIComponent(one[1]!), asJson(body));
      if (method === 'DELETE' && one) return deleteOpportunity(res, decodeURIComponent(one[1]!), url.searchParams);
      if (method === 'GET' && url.pathname === '/rest/companies') {
        const rows = [...companies.values()].map((c) => ({ json: companyJson(c), sub: 0 }));
        return send(res, 200, list('companies', rows, url.searchParams, ['id', 'name', 'domainName.primaryLinkUrl', 'updatedAt', 'deletedAt'], ['updatedAt', 'id']));
      }
      if (method === 'POST' && url.pathname === '/rest/companies') return createCompany(res, asJson(body));
      if (method === 'GET' && url.pathname === '/rest/timelineActivities') {
        const rows = activities.map((a) => ({ json: activityJson(a), sub: 0 }));
        return send(res, 200, list('timelineActivities', rows, url.searchParams, ['targetOpportunityId', 'happensAt'], ['happensAt', 'id']));
      }
    } catch (error) {
      if (error instanceof BadRequest) return send(res, 400, badRequest(error.message));
      throw error;
    }
    return send(res, 404, { statusCode: 404, error: 'Not Found', messages: [`Cannot ${method} ${url.pathname}`] });
  }

  function createField(res: ServerResponse, body: Json | null) {
    if (!mayChangeModel) return send(res, 403, forbidden);
    if (partnerField()) return send(res, 400, fixture('create-field-duplicate').body);
    const relation = asJson(body?.relationCreationPayload);
    const fits = body !== null && body.objectMetadataId === OPPORTUNITY_OBJECT_ID && body.type === 'RELATION' && body.name === 'partner'
      && typeof body.label === 'string' && relation?.type === 'MANY_TO_ONE' && relation.targetObjectMetadataId === COMPANY_OBJECT_ID;
    if (!fits) return send(res, 400, badRequest('The fake Twenty makes only the partner relation.'));
    const field = addPartnerRelation({
      label: body.label as string, icon: typeof body.icon === 'string' ? body.icon : null, description: typeof body.description === 'string' ? body.description : null,
      targetFieldLabel: typeof relation.targetFieldLabel === 'string' ? relation.targetFieldLabel : undefined,
    });
    return send(res, 201, fieldAnswer(field, OPPORTUNITY_OBJECT_ID));
  }

  function patchField(res: ServerResponse, id: string, body: Json | null) {
    if (!mayChangeModel) return send(res, 403, forbidden);
    const field = opportunityFields.find((f) => f.id === id);
    if (!field) return send(res, 404, { statusCode: 404, error: 'NOT_FOUND', messages: ['Field not found'] });
    if (field.type !== 'SELECT' || !Array.isArray(body?.options)) return send(res, 400, badRequest('The fake Twenty changes only stage options.'));
    const sent = (body.options as unknown[]).map(asJson);
    const keepsAll = field.options!.every((o) => sent.some((s) => s?.id === o.id && s.value === o.value));
    const wellFormed = sent.every((s) => s !== null && typeof s.label === 'string' && typeof s.value === 'string' && typeof s.position === 'number' && typeof s.color === 'string');
    if (!keepsAll || !wellFormed) return send(res, 400, badRequest('Send every option back with its id.'));
    field.options = sent.map((s) => ({
      id: typeof s!.id === 'string' ? s!.id : randomUUID(), color: s!.color as string, label: s!.label as string, value: s!.value as string, position: s!.position as number,
    }));
    return send(res, 200, fieldAnswer(field, OPPORTUNITY_OBJECT_ID));
  }

  /** `POST /rest/companies`, answered as create-company.json; a website taken, the trash included, as the live server refused it. */
  function createCompany(res: ServerResponse, body: Json | null) {
    const domain = asJson(body?.domainName);
    const fits = body !== null && typeof body.name === 'string' && Object.keys(body).every((k) => k === 'name' || k === 'domainName')
      && (body.domainName === undefined || (domain !== null && typeof domain.primaryLinkUrl === 'string'));
    if (!fits) return send(res, 400, badRequest('The fake Twenty makes a company of a name and a website only.'));
    const url = stored(domain === null ? '' : domain.primaryLinkUrl as string);
    if (url !== '' && [...companies.values()].some((c) => c.url === url)) return send(res, 400, fixture('create-company-duplicate-domain').body);
    const at = tick();
    const company: Company = { id: randomUUID(), name: body.name as string, url, createdAt: at, updatedAt: at, deletedAt: null };
    companies.set(company.id, company);
    return send(res, 201, { data: { createCompany: companyJson(company) } });
  }

  /** Why Twenty would refuse a deal's fields, or null; stricter, any field but `keys` is refused too. */
  function refusedDeal(body: Json | null, keys: readonly string[]): string | null {
    if (body === null || Object.keys(body).some((k) => !keys.includes(k))) return `The fake Twenty takes only ${keys.join(', ')} here.`;
    if ('name' in body && typeof body.name !== 'string') return 'Invalid name';
    if ('stage' in body && !stageOptions().some((s) => s.value === body.stage)) return 'Invalid stage';
    const known = (id: unknown) => typeof id === 'string' && companies.has(id);
    if ('companyId' in body && body.companyId !== null && !known(body.companyId)) return 'Unknown company';
    if ('partnerId' in body && (!hasPartnerRelation() || (body.partnerId !== null && !known(body.partnerId)))) return 'Unknown partner';
    const amount = asJson(body.amount);
    if ('amount' in body && (amount === null || !Number.isInteger(amount.amountMicros) || typeof amount.currencyCode !== 'string')) return 'Invalid amount';
    return null;
  }
  const stageOptions = () => opportunityFields.find((f) => f.name === 'stage')?.options ?? [];

  /** `POST /rest/opportunities`, answered as create-opportunity.json; its history starts with its creation (timeline.json). */
  function createOpportunity(res: ServerResponse, body: Json | null) {
    const problem = typeof body?.name !== 'string' || typeof body.stage !== 'string' ? 'A deal needs a name and a stage.'
      : refusedDeal(body, ['name', 'stage', 'companyId', 'partnerId', 'amount']);
    if (problem !== null) return send(res, 400, badRequest(problem));
    const amount = asJson(body!.amount);
    const at = tick();
    const o: Opportunity = {
      id: randomUUID(), name: body!.name as string, companyId: (body!.companyId as string | null | undefined) ?? null,
      partnerId: (body!.partnerId as string | null | undefined) ?? null, ownerId: null, stage: body!.stage as string,
      amountMicros: (amount?.amountMicros as number | undefined) ?? null, currencyCode: (amount?.currencyCode as string | undefined) ?? null,
      closeDate: null, createdAt: at, updatedAt: at, deletedAt: null, sub: 0,
    };
    opportunities.set(o.id, o);
    activities.push({ id: randomUUID(), opportunityId: o.id, happensAt: at, properties: {}, created: true });
    return send(res, 201, { data: { createOpportunity: opportunityJson(o, 0) } });
  }

  /** `PATCH /rest/opportunities/{id}` of the partner, answered as update-opportunity.json, and noted in the history as Twenty does. */
  function patchOpportunity(res: ServerResponse, id: string, body: Json | null) {
    const o = opportunities.get(id);
    // Live check 2026-11-29 (patch-missing.json): a change of a deal Twenty doesn't have is a 404. One in the trash is
    // changed, and answered 200 with its `deletedAt` set: the adapter's setPartner calls that not found.
    if (!o) return send(res, 404, recordNotFound);
    const problem = body !== null && !('partnerId' in body) ? 'Nothing to change' : refusedDeal(body, ['partnerId']);
    if (problem !== null) return send(res, 400, badRequest(problem));
    const before = o.partnerId;
    // Live check 2026-11-29 (clear-partner.json): `partnerId: null` clears the partner, and the answer is as any change's.
    o.partnerId = body!.partnerId as string | null;
    o.updatedAt = tick();
    const diff = { partner: { after: { id: o.partnerId }, before: { id: before } } };
    activities.push({ id: randomUUID(), opportunityId: id, happensAt: o.updatedAt, properties: { diff }, created: false });
    return send(res, 200, { data: { updateOpportunity: opportunityJson(o, 0) } });
  }

  /** `DELETE /rest/opportunities/{id}?soft_delete=true`: to the trash, its `updatedAt` moved (live check). */
  function deleteOpportunity(res: ServerResponse, id: string, query: URLSearchParams) {
    // Without it Twenty deletes for good (live check); Desk never does, so the fake refuses it.
    if (query.get('soft_delete') !== 'true') return send(res, 400, badRequest('The fake Twenty never deletes a deal for good.'));
    const o = opportunities.get(id);
    // Live check 2026-11-29 (soft-delete-again.json, soft-delete-missing.json): a deal Twenty doesn't have, or has in the trash already, is a 404.
    if (!o || o.deletedAt !== null) return send(res, 404, recordNotFound);
    const at = tick();
    o.updatedAt = at;
    o.deletedAt = at;
    // Live check 2026-11-29 (soft-delete.json): a soft delete answers 200 with the deal's id.
    return send(res, 200, { data: { deleteOpportunity: { id } } });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // GraphQL: the totals' group-by (live check 2026-11-30).

  /** A refusal of the fake's own, stricter than Twenty: a 400. */
  const graphqlRefused = (res: ServerResponse, message: string, code = 'GRAPHQL_VALIDATION_FAILED') =>
    send(res, 400, { errors: [{ message, extensions: { code } }] });

  function graphql(res: ServerResponse, body: unknown) {
    const source = asJson(body)?.query;
    if (typeof source !== 'string') return graphqlRefused(res, 'Must provide a query string.');
    let roots: GqlField[];
    try {
      roots = parseGraphql(source);
    } catch (error) {
      if (error instanceof BadRequest) return graphqlRefused(res, error.message, 'GRAPHQL_PARSE_FAILED');
      throw error;
    }
    // As Twenty answered two roots (totals-two-roots.json): 200 and no data. Two of other names too (stricter).
    if (roots.length !== 1) {
      const names = roots.map((root) => root.name);
      const twice = names.find((name, i) => names.indexOf(name) !== i);
      const message = twice === undefined ? 'The fake Twenty answers one root a request.' : `Duplicate root resolver: "${twice}"`;
      return send(res, 200, { data: {}, errors: [{ message, extensions: { code: 'BAD_USER_INPUT' } }] });
    }
    const root = roots[0]!;
    const named = root.alias ?? root.name;
    try {
      return send(res, 200, { data: { [named]: groupOpportunities(root) } });
    } catch (error) {
      // As Twenty answered a stage it doesn't have (totals-unknown-stage.json).
      if (error instanceof UnknownStage) {
        return send(res, 200, {
          data: { [named]: null },
          errors: [{
            message: `invalid input value for enum workspace_0000.opportunity_stage_enum: "${error.value}"`,
            extensions: { userFriendlyMessage: 'Invalid input provided.', code: 'BAD_USER_INPUT' },
          }],
        });
      }
      if (error instanceof BadRequest) return graphqlRefused(res, error.message);
      throw error;
    }
  }

  const objectOf = (value: GqlValue | undefined, what: string): Map<string, GqlValue> => {
    if (value?.kind !== 'object') throw new BadRequest(`${what}: an object, no variable`);
    return new Map(value.fields);
  };
  const isTrue = (value: GqlValue | undefined) => value?.kind === 'name' && value.value === 'true';

  /** A group-by's dimensions, as the live check grouped: `{stage: true}`, `{amount: {currencyCode: true}}`. */
  function dimensionsOf(value: GqlValue | undefined): Array<(o: Opportunity) => unknown> {
    if (value?.kind !== 'list' || value.items.length === 0) throw new BadRequest('groupBy: a list of fields');
    return value.items.map((item) => {
      const fields = objectOf(item, 'groupBy');
      if (fields.size === 1 && isTrue(fields.get('stage'))) return (o: Opportunity) => o.stage;
      const amount = fields.get('amount');
      const parts = amount === undefined ? null : objectOf(amount, 'amount');
      if (fields.size === 1 && parts?.size === 1 && isTrue(parts.get('currencyCode'))) return (o: Opportunity) => o.currencyCode;
      throw new BadRequest('The fake Twenty groups by the stage or the amount’s currency only.');
    });
  }

  /** A filter of opportunities: every key of an object holds, `and` and `or` of a list of them. */
  function filterOf(value: GqlValue): (o: Opportunity) => boolean {
    const parts = [...objectOf(value, 'filter')].map(([key, operand]): ((o: Opportunity) => boolean) => {
      if (key === 'and' || key === 'or') {
        if (operand.kind !== 'list' || operand.items.length === 0) throw new BadRequest(`${key}: a list of filters`);
        const items = operand.items.map(filterOf);
        return key === 'and' ? (o) => items.every((p) => p(o)) : (o) => items.some((p) => p(o));
      }
      const comparisons = [...objectOf(operand, key)];
      const [op, arg] = comparisons[0] ?? ['', undefined];
      if (comparisons.length !== 1 || arg === undefined) throw new BadRequest(`${key}: one comparison`);
      if (key === 'stage' && op === 'in' && arg.kind === 'list' && arg.items.length > 0 && arg.items.every((item) => item.kind === 'name')) {
        const stages = arg.items.map((item) => (item as { value: string }).value);
        const unknown = stages.find((stage) => !stageOptions().some((option) => option.value === stage));
        if (unknown !== undefined) throw new UnknownStage(unknown);
        return (o) => stages.includes(o.stage);
      }
      if (key === 'closeDate' && op === 'is' && arg.kind === 'name' && (arg.value === 'NULL' || arg.value === 'NOT_NULL')) {
        return arg.value === 'NULL' ? (o) => o.closeDate === null : (o) => o.closeDate !== null;
      }
      const bound = arg.kind === 'string' ? Date.parse(arg.value) : NaN;
      if (key === 'closeDate' && Number.isFinite(bound) && (op === 'gte' || op === 'lte' || op === 'gt')) {
        // A deal with no close date meets no comparison, as in SQL.
        const closes = (o: Opportunity) => (o.closeDate === null ? NaN : Date.parse(o.closeDate));
        if (op === 'gte') return (o) => closes(o) >= bound;
        if (op === 'lte') return (o) => closes(o) <= bound;
        return (o) => closes(o) > bound;
      }
      throw new BadRequest(`The fake Twenty doesn't filter by ${key} ${op}.`);
    });
    return (o) => parts.every((p) => p(o));
  }

  const GROUP_FIELDS = ['groupByDimensionValues', 'totalCount', 'sumAmountAmountMicros', 'countNotEmptyAmount'];

  /**
   * `opportunitiesGroupBy(groupBy, filter)`: one row per group, its values, count, sum of micros (null: none) and the
   * count of deals with an amount (`countNotEmptyAmount`, live check totals-count-not-empty-amount.json).
   */
  function groupOpportunities(root: GqlField): Json[] {
    if (root.name !== 'opportunitiesGroupBy' || root.selection === null) throw new BadRequest('The fake Twenty answers opportunitiesGroupBy only.');
    const args = new Map(root.args);
    if (args.size !== root.args.length || root.args.some(([name]) => name !== 'groupBy' && name !== 'filter')) throw new BadRequest('groupBy and filter only');
    const dimensions = dimensionsOf(args.get('groupBy'));
    const filter = args.get('filter');
    const keep = filter === undefined ? () => true : filterOf(filter);
    const fields = root.selection.map((f) => {
      if (f.alias !== null || f.args.length > 0 || f.selection !== null || !GROUP_FIELDS.includes(f.name)) throw new BadRequest(`Cannot query field "${f.name}".`);
      return f.name;
    });
    const groups = new Map<string, { values: unknown[]; deals: Opportunity[] }>();
    for (const o of opportunities.values()) {
      // The trash never counts (live check: totals-won-range-after-trash.json).
      if (o.deletedAt !== null || !keep(o)) continue;
      const values = dimensions.map((dimension) => dimension(o));
      const id = JSON.stringify(values);
      const group = groups.get(id) ?? { values, deals: [] };
      group.deals.push(o);
      groups.set(id, group);
    }
    return [...groups.values()].map(({ values, deals }) => {
      const amounts = deals.map((o) => o.amountMicros).filter((micros): micros is number => micros !== null);
      const row: Json = {
        groupByDimensionValues: values, totalCount: deals.length, sumAmountAmountMicros: amounts.length === 0 ? null : amounts.reduce((a, b) => a + b, 0),
        countNotEmptyAmount: amounts.length,
      };
      return Object.fromEntries(fields.map((f) => [f, row[f]]));
    });
  }

  // ------------------------------------------------------------------------------------------------------------------
  // The seeder: Desk's shape in, Twenty's records kept.

  const keepCompany = (c: CrmCompany) => {
    companies.set(c.id, { id: c.id, name: c.name, url: stored(c.website), createdAt: started, updatedAt: started, deletedAt: null });
  };
  const memberFor = (name: string): string | null => {
    const trimmed = name.trim();
    if (trimmed === '') return null;
    const [firstName, ...rest] = trimmed.split(' ');
    const lastName = rest.join(' ');
    const found = members.find((m) => m.firstName === firstName && m.lastName === lastName);
    if (found) return found.id;
    const member = { id: randomUUID(), firstName: firstName!, lastName };
    members.push(member);
    return member.id;
  };
  const partnerOf = (ids: readonly string[]): string | null => {
    if (ids.length > 1) throw new Error('Twenty names one partner per deal.');
    const id = ids[0] ?? null;
    if (id === null) return null;
    if (!hasPartnerRelation()) addPartnerRelation();
    if (!companies.has(id)) keepCompany({ id, name: '', website: '' });
    return id;
  };
  const stageMoved = (opportunityId: string, at: string, before: string | null, after: string) => {
    activities.push({ id: randomUUID(), opportunityId, happensAt: at, properties: { diff: { stage: { after, before } } }, created: false });
  };
  const forgetStageMoves = (opportunityId: string) => {
    for (let i = activities.length - 1; i >= 0; i--) if (activities[i]!.opportunityId === opportunityId && !activities[i]!.created) activities.splice(i, 1);
  };
  const opportunityOf = (id: string) => {
    const o = opportunities.get(id);
    if (!o) throw new Error(`The fake Twenty has no opportunity ${id}.`);
    return o;
  };

  const seed: CrmSeeder = {
    async company(company) {
      keepCompany(company);
    },
    // Twenty names a deal's partner by a company.
    async partner(p) {
      keepCompany({ id: p.id, name: p.name, website: '' });
    },
    async putDeal(deal: CrmDeal) {
      if (deal.company !== null && !companies.has(deal.company.id)) keepCompany(deal.company);
      const opportunity: Opportunity = {
        id: deal.id, name: deal.name, companyId: deal.company?.id ?? null, partnerId: partnerOf(deal.partnerCompanyIds), ownerId: memberFor(deal.ownerName),
        stage: deal.stage, amountMicros: deal.amount ? Math.round(deal.amount.value * 1_000_000) : null, currencyCode: deal.amount?.currency ?? null,
        closeDate: deal.closeDate === null ? null : `${deal.closeDate}T00:00:00.000Z`, createdAt: deal.updatedAt, updatedAt: deal.updatedAt,
        deletedAt: deal.deletedAt, sub: opportunities.get(deal.id)?.sub ?? 0,
      };
      opportunities.set(deal.id, opportunity);
      for (let i = activities.length - 1; i >= 0; i--) if (activities[i]!.opportunityId === deal.id) activities.splice(i, 1);
      activities.push({ id: randomUUID(), opportunityId: deal.id, happensAt: deal.updatedAt, properties: {}, created: true });
      if (deal.stageChangedAt !== null) stageMoved(deal.id, deal.stageChangedAt, null, deal.stage);
      keepTime(deal.updatedAt);
    },
    async update(id, patch) {
      const o = opportunityOf(id);
      const updatedAt = patch.updatedAt ?? tick();
      const moved = patch.stage !== undefined && patch.stage !== o.stage;
      if (patch.stageChangedAt !== undefined) {
        forgetStageMoves(id);
        if (patch.stageChangedAt !== null) stageMoved(id, patch.stageChangedAt, o.stage, patch.stage ?? o.stage);
      } else if (moved) stageMoved(id, updatedAt, o.stage, patch.stage!);
      if (patch.company !== undefined) {
        if (patch.company !== null && !companies.has(patch.company.id)) keepCompany(patch.company);
        o.companyId = patch.company?.id ?? null;
      }
      if (patch.partnerCompanyIds !== undefined) o.partnerId = partnerOf(patch.partnerCompanyIds);
      if (patch.name !== undefined) o.name = patch.name;
      if (patch.stage !== undefined) o.stage = patch.stage;
      if (patch.amount !== undefined) {
        o.amountMicros = patch.amount ? Math.round(patch.amount.value * 1_000_000) : null;
        o.currencyCode = patch.amount?.currency ?? null;
      }
      if (patch.closeDate !== undefined) o.closeDate = patch.closeDate === null ? null : `${patch.closeDate}T00:00:00.000Z`;
      if (patch.ownerName !== undefined) o.ownerId = memberFor(patch.ownerName);
      if (patch.deletedAt !== undefined) o.deletedAt = patch.deletedAt;
      o.updatedAt = updatedAt;
      keepTime(updatedAt);
    },
    async remove(id, mode) {
      const o = opportunityOf(id);
      if (mode === 'destroy') {
        opportunities.delete(id);
        for (let i = activities.length - 1; i >= 0; i--) if (activities[i]!.opportunityId === id) activities.splice(i, 1);
        return;
      }
      const at = tick();
      o.updatedAt = at;
      o.deletedAt = at;
    },
  };

  const server: Server = createServer((req, res) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk: string) => { raw += chunk; });
    req.on('end', () => {
      try {
        answer(req, raw, res);
      } catch {
        send(res, 500, { statusCode: 500, error: 'INTERNAL_SERVER_ERROR', messages: ['The fake Twenty broke.'] });
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;

  const fake: FakeTwenty = {
    url, key, seed, requests,
    config: { appVersion: options.version ?? 'v2.50.1', serverUrl: url, frontDomain: `127.0.0.1:${port}` },
    revokeKey() {
      revoked = true;
    },
    useKey(next) {
      key = next;
      fake.key = next;
      revoked = false;
    },
    addField(field) {
      opportunityFields.push({
        id: randomUUID(), name: field.name, label: field.label ?? field.name, type: field.type, isActive: field.isActive ?? true, options: null,
        settings: field.settings ?? null, relationTargetObjectMetadataId: field.relationTargetObjectMetadataId ?? null, description: null, icon: null,
        isNullable: true, createdAt: started,
      });
    },
    addPartnerRelation() {
      addPartnerRelation();
    },
    trashCompany(id) {
      const company = companies.get(id);
      if (!company) throw new Error(`The fake Twenty has no company ${id}.`);
      company.deletedAt = tick();
    },
    failNext(path, status, skip = 0) {
      failures.push({ path, status, skip });
    },
    setSubMillisecond(dealId, micros) {
      opportunityOf(dealId).sub = micros;
    },
    clearAmount(dealId) {
      opportunityOf(dealId).amountMicros = null;
    },
    onRequest: null,
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
  return fake;
}
