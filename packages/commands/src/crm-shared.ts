// What the CRM commands share: reaching the company's CRM with its key, a CRM's failure in Desk's words, a command's
// deadline, the stamp of what a read writes, the owner's today, and the company's currency. Not exported from the
// package. It imports nothing of the Deals file's commands, so `deals.ts` (Remove asks the CRM) uses it as `crm.ts`,
// `crm-push.ts` and `crm-totals.ts` do, without an import going round in a circle.
import {
  localTime, newCompanyFacts, newId, type ChangeStamp, type CrmAdapter, type CrmDeadline, type CrmFailure, type CrmKind, type IsoDate,
  type IsoDateTime,
} from '@partner-desk/core';
import { COPY, CRM_NAMES, crmUnreachable } from '@partner-desk/copy';
import { can } from './access';
import type { Actor } from './actor';
import type { CrmConnection } from './crm-connections';
import type { Deps } from './deps';
import { ownerTimeZone } from './map-shared';
import { fromStore, isOwner, NOT_FOUND_FILE, type Failure } from './result';

/** Before a connection, or another person's: nothing to work on. */
export const NOT_CONNECTED: Failure = { ok: false, error: 'not_found', message: COPY.GONE };

/**
 * The one deadline of connecting, setting up, matching (its read included), the match screen's search, and every write
 * of deals to the CRM (crm-push.ts, Remove), for every call to the CRM they make: a server action runs up to 60 seconds,
 * and a slow CRM must never hold it past that.
 */
export const CRM_COMMAND_BUDGET_MS = 40_000;
/** A read's budget when the caller gives none: "Read now", a pick, and the CRM's totals. */
export const CRM_READ_BUDGET_MS = 25_000;

/** A deadline `ms` from now, on the commands' own clock (a test's clock too). */
export function deadlineIn(deps: Deps, ms: number): CrmDeadline {
  const now = () => Date.parse(deps.clock());
  return { until: now() + ms, now };
}
export const pastOf = (deadline: CrmDeadline): boolean => (deadline.now ?? Date.now)() >= deadline.until;

/**
 * The CRM at a connection's address; null without `crmFor`, which the commands then answer as a CRM that can't be
 * reached (final review, A4). Never a fake CRM: an empty one's full pass would remove every CRM deal. The commands'
 * test deps set the fake on purpose.
 */
export function crmOf(deps: Deps, connection: Pick<CrmConnection, 'kind' | 'baseUrl'> & { partnerField?: string | null }, key: string): CrmAdapter | null {
  return deps.crmFor ? deps.crmFor({ kind: connection.kind, baseUrl: connection.baseUrl, partnerField: connection.partnerField ?? null }, key) : null;
}
/** No CRM adapter to call (`crmOf` null): the CRM couldn't be reached, in its own words (copy's `crmUnreachable`). */
export const noCrm = (kind: CrmKind): Failure => ({ ok: false, error: 'unavailable', message: crmUnreachable(kind) });

/** The CRM refused the key: a new one must be pasted on Integrations. */
export const keyRefused = (crm: string): Failure => ({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED(crm) });

/**
 * A CRM's failure in Desk's words, never the CRM's own text, named by the CRM's kind. An old version is the adapter's,
 * naming the version found. A key that lacks a right the CRM names (HubSpot's) says which (Ruling 6); without one, the
 * key was refused.
 */
export function fromCrm(failure: CrmFailure, kind: CrmKind): Failure {
  switch (failure.error) {
    case 'forbidden':
      if (failure.right !== undefined) return { ok: false, error: 'invalid', message: COPY.HUBSPOT_RIGHT_MISSING(failure.right) };
      return keyRefused(CRM_NAMES[kind]);
    case 'auth':
      return keyRefused(CRM_NAMES[kind]);
    case 'address':
      return { ok: false, error: 'invalid', message: COPY.CRM_ADDRESS };
    case 'old_version':
      return { ok: false, error: 'invalid', message: failure.message };
    default:
      return { ok: false, error: 'unavailable', message: crmUnreachable(kind) };
  }
}

export type Connected = { ok: true; connection: CrmConnection; crm: CrmAdapter; name: string };

/** The company's connection, the actor's own, with its CRM reached with its key; refused while the key is refused. */
export async function connectedOf(deps: Deps, actor: Actor, company: string): Promise<Connected | Failure> {
  const connection = await deps.crmConnections.forCompany(company);
  // Disconnected (`off`) is no connection: nothing is read or written, and there is no key.
  if (!connection || connection.userId !== actor.userId || connection.status === 'off') return NOT_CONNECTED;
  const name = CRM_NAMES[connection.kind];
  if (connection.status === 'needs_key') return keyRefused(name);
  const key = await deps.crmConnections.key(connection.id);
  // A key that can't be decrypted any more (the server's secret changed) is no key: a new one must be pasted.
  if (key === null) {
    await deps.crmConnections.markNeedsKey(connection.id);
    return keyRefused(name);
  }
  const crm = crmOf(deps, connection, key);
  return crm === null ? noCrm(connection.kind) : { ok: true, connection, crm, name };
}

/** A call to the CRM failed: a refused key marks the connection, so nothing is read until a new one is saved. */
export async function crmFailed(deps: Deps, connection: CrmConnection, failure: CrmFailure): Promise<Failure> {
  if (failure.error === 'auth') await deps.crmConnections.markNeedsKey(connection.id);
  return fromCrm(failure, connection.kind);
}

/** The stamp of what a read writes: its time, and "From Twenty" as the one who wrote it. Each new row gets a new id. */
export const crmStamp = (at: IsoDateTime, crm: string): ChangeStamp => ({ now: at, actor: COPY.CRM_STAMP(crm), newId });

/**
 * "Today" of a read of the CRM at `at`: the date in the owner's time zone (Settings), as the totals read and the Overview
 * count (final wave F2). A CRM gives a close date as a day of its own zone, so the UTC date would raise a false "Set the
 * close date" after local midnight.
 */
export async function ownerDayAt(deps: Deps, actor: Actor, at: IsoDateTime): Promise<IsoDate> {
  return localTime(new Date(at), await ownerTimeZone(deps, actor.userId)).date;
}

/** The company's currency, from Company facts: the starting one before the file is made; a file that can't be read fails. */
export async function currencyOf(deps: Deps, actor: Actor, company: string): Promise<{ ok: true; currency: string } | Failure> {
  const entry = await deps.directory.companyFacts(company);
  if (!entry) return { ok: true, currency: newCompanyFacts('').currency };
  if (!isOwner(actor, entry) || !can(actor, 'companyFacts.read', entry)) return NOT_FOUND_FILE;
  const read = await deps.companyFacts.read({ fileId: entry.fileId });
  return read.ok ? { ok: true, currency: read.snapshot.value.currency } : fromStore(read);
}
