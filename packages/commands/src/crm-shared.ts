// What the CRM commands share: reaching the company's CRM with its key, a CRM's failure in Desk's words, and a
// command's deadline. Not exported from the package. It imports nothing of the Deals file's commands, so `deals.ts`
// (Remove asks the CRM) uses it as `crm.ts` and `crm-push.ts` do, without an import going round in a circle.
import type { CrmAdapter, CrmDeadline, CrmFailure } from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import type { Actor } from './actor';
import type { CrmConnection } from './crm-connections';
import type { Deps } from './deps';
import type { Failure } from './result';

/** Before a connection, or another person's: nothing to work on. */
export const NOT_CONNECTED: Failure = { ok: false, error: 'not_found', message: COPY.GONE };

/**
 * The one deadline of connecting, setting up, matching (its read included), the match screen's search, and every write
 * of deals to the CRM (crm-push.ts, Remove), for every call to the CRM they make: a server action runs up to 60 seconds,
 * and a slow CRM must never hold it past that.
 */
export const CRM_COMMAND_BUDGET_MS = 40_000;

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
/** The CRM didn't answer: Twenty at its address; HubSpot, which has no address to type, by its own words (Ruling 25). */
const unreachable = (crm: string): string => (crm === CRM_NAMES.hubspot ? COPY.HUBSPOT_UNREACHABLE : COPY.CRM_UNREACHABLE(crm));

/** No CRM adapter to call (`crmOf` null). */
export const noCrm = (crm: string): Failure => ({ ok: false, error: 'unavailable', message: unreachable(crm) });

/** The CRM refused the key: a new one must be pasted on Settings. */
export const keyRefused = (crm: string): Failure => ({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED(crm) });

/**
 * A CRM's failure in Desk's words, never the CRM's own text. An old version is the adapter's, naming the version found.
 * A key that lacks a right the CRM names (HubSpot's) says which (Ruling 6); without one, the key was refused.
 */
export function fromCrm(failure: CrmFailure, crm: string): Failure {
  switch (failure.error) {
    case 'forbidden':
      if (failure.right !== undefined) return { ok: false, error: 'invalid', message: COPY.HUBSPOT_RIGHT_MISSING(failure.right) };
      return keyRefused(crm);
    case 'auth':
      return keyRefused(crm);
    case 'address':
      return { ok: false, error: 'invalid', message: COPY.CRM_ADDRESS };
    case 'old_version':
      return { ok: false, error: 'invalid', message: failure.message };
    default:
      return { ok: false, error: 'unavailable', message: unreachable(crm) };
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
  return crm === null ? noCrm(name) : { ok: true, connection, crm, name };
}

/** A call to the CRM failed: a refused key marks the connection, so nothing is read until a new one is saved. */
export async function crmFailed(deps: Deps, connection: CrmConnection, failure: CrmFailure, name: string): Promise<Failure> {
  if (failure.error === 'auth') await deps.crmConnections.markNeedsKey(connection.id);
  return fromCrm(failure, name);
}
