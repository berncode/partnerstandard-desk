// The Deals file as the CRM commands read and write it: as it is now (or the empty book before the first deal), and one
// write of what a plan makes of it, planned again once when the file changed meanwhile. Not exported from the package.
// Its own file so `crm.ts`, `crm-choices.ts` and `crm-push.ts` share it without importing each other (Ruling 24).
import type { ChangeStamp, DealBook, DealBookChange } from '@partner-desk/core';
import type { Snapshot } from '@partner-desk/storage';
import type { Actor } from './actor';
import { emptyBook, ensureDealBook, withCompany } from './deals';
import type { Deps } from './deps';
import { fromStore, type Failure } from './result';

/** The Deals file as it is now, or the empty book before the company's first deal. */
export async function bookOf(deps: Deps, company: string, fileId: string | null): Promise<{ ok: true; snapshot: Snapshot<DealBook> } | Failure> {
  if (fileId === null) return { ok: true, snapshot: { value: emptyBook(company), issues: [] } };
  const read = await deps.dealBooks.read({ fileId });
  return read.ok ? { ok: true, snapshot: withCompany(read.snapshot, company) } : fromStore(read);
}

export type Written = { ok: true; fileId: string | null; snapshot: Snapshot<DealBook>; dealIds: string[]; wrote: boolean };

/**
 * Writes what `plan` makes of the Deals file as it is now, in one write, and nothing when it makes nothing. The file is
 * made only for a plan that writes. A write that meets another (a deal added or removed meanwhile, `conflict` or
 * `not_found`) reads the file again and plans once more: the conflict check of a read.
 */
export async function writePlan(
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
