// The CRM's totals the Overview shows beside the partner deals (design "The Overview, with a CRM connected"): read from
// the CRM with the owner's key and kept as `totals` rows on the Deals file's CRM tab (Ruling 2), only counts and sums,
// never a CRM deal, never in our database. Read when the owner opens the Overview and they are stale (Ruling 3), with the
// daily full pass and with Read now (Ruling 7, crm.ts), one read per company at a time (Ruling 4); Disconnect drops them.
// Events carry ids only. Not exported from the package but `crmTotals`.
import {
  CRM_TOTALS_FRESH_MS, keptTotalsOf, newId, OVERVIEW_PERIODS, periodRange, totalsFresh, totalsQueryOf, totalsRowsOf,
  type CrmDeadline, type CrmKind, type CrmTotalsQuery, type DealBook, type DealBookChange, type TotalsRow,
} from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { z } from 'zod';
import type { Actor } from './actor';
import { bookOf, writePlan } from './crm-book';
import {
  connectedOf, CRM_READ_BUDGET_MS, crmFailed, crmStamp, currencyOf, deadlineIn, fromCrm, keyRefused, NOT_CONNECTED, ownerDayAt, pastOf,
  type Connected,
} from './crm-shared';
import { dealsEntry, stampOf } from './deals';
import type { Deps } from './deps';
import { ownCompanyOnly } from './own-company';
import { invalid, NOT_FOUND_FILE, ok, record, type CommandResult } from './result';
import { logQuietly } from './shared';

const totalsInput = z.object({ companyId: z.string().regex(/^co_[0-9a-z]{10}$/), force: z.boolean().optional() }).strict();

/** The lock scope (`DealBookStore.exclusive`) of every read and drop of the totals rows: one at a time per company. */
const SCOPE = 'crm-totals';

/**
 * `work` while no other read or drop of this Deals file's totals runs (`DealBookStore.exclusive`, Ruling 4); a store
 * without the lock runs it at once. The lock not had within its wait: `waited`, and `work` doesn't run.
 */
async function oneAtATime<T>(deps: Deps, fileId: string, work: () => Promise<CommandResult<T>>): Promise<CommandResult<T> | 'waited'> {
  if (!deps.dealBooks.exclusive) return work();
  let ran = false;
  const out = await deps.dealBooks.exclusive({ fileId }, SCOPE, () => {
    ran = true;
    return work();
  });
  // Once `work` ran, the answer is its own; before, only the lock's.
  if (!ran) return 'waited';
  return out as CommandResult<T>;
}

/** A read that can't ask the CRM any more: its deadline is spent. */
const spent = (kind: CrmKind) => fromCrm({ ok: false, error: 'unavailable', message: '' }, kind);

/**
 * Whether the Deals file as it is at the write still holds the match a totals query was built from: its stage and
 * pipeline rows ask the CRM the same (`totalsQueryOf` of the file gives the same stages). [builder's call] Compared
 * by the query they make, so a stage's label renamed by a match doesn't count as a change. Costs if wrong: none known.
 */
const sameMatch = (query: CrmTotalsQuery, input: Parameters<typeof totalsQueryOf>[1]) => (book: DealBook): boolean => {
  const now = totalsQueryOf(book, input);
  return JSON.stringify([now.wonStages, now.openStages]) === JSON.stringify([query.wonStages, query.openStages]);
};

/**
 * Every totals row of `rows`, each in place of the kept row of its total (or a new one), and every other totals row
 * dropped: another day's ranges, a second row of one total (Ruling N). Each row is put even when its numbers didn't
 * change, so its time says when the totals were read. Nothing at all when the file no longer holds the match they were
 * counted by (`matched`, final wave S2): a match meanwhile dropped the kept totals, and these are of the old one.
 */
function keepTotals(book: DealBook, rows: TotalsRow[], matched: (book: DealBook) => boolean): DealBookChange[] {
  if (!matched(book)) return [];
  const old = book.crm.filter((row) => row.kind === 'totals');
  const reused = new Set<string>();
  const puts = rows.map((row): DealBookChange => {
    const kept = old.find((o) => o.crmId === row.crmId && !reused.has(o.id));
    if (kept) reused.add(kept.id);
    return { kind: 'crmPut', row: { ...row, id: kept?.id ?? newId('crmRow'), kind: 'totals' } };
  });
  return [...old.filter((row) => !reused.has(row.id)).map((row): DealBookChange => ({ kind: 'crmDrop', id: row.id })), ...puts];
}

/** Every totals row dropped: Disconnect, and a new match (Ruling V), so no CRM's earlier totals show under it. */
export const dropTotals = (book: DealBook): DealBookChange[] =>
  book.crm.filter((row) => row.kind === 'totals').map((row): DealBookChange => ({ kind: 'crmDrop', id: row.id }));

/**
 * One read of the CRM's totals into the Deals file, inside the `crm-totals` lock: the file read again there, then
 * skipped (`read: false`) when another read wrote today's totals while this one waited (they changed since a look before
 * the lock, or were read after this read began; forced or not: Review Focus 2), or, unless `force`, when they are fresh
 * for each of today's periods (`totalsFresh`, by the CRM's one limit `CRM_TOTALS_FRESH_MS`, Ruling P). Else the connection is checked again (a Disconnect waited for
 * meanwhile: nothing is asked, nothing written; a key refused meanwhile answers so), and the CRM asked for today's three periods in the company's time zone
 * and its currency (`currencyOf`, as the CRM's reads take it), within `deadline`; a deadline already past asks nothing,
 * and one past before the read begins answers at once, before the file is read or the lock waited for (final wave S1).
 * On success every totals row is put (`keepTotals`), dated when the CRM answered and written as the CRM, and
 * `crm.totals` recorded with the connection's id; nothing when the CRM was disconnected or matched again while it
 * counted (final wave S2). On a failure nothing is written and the failure is the answer: a
 * refused key marks the connection (`crmFailed`), as every read does (Review Focus 5). For `crmTotals`, and for
 * `crmSync`'s Read now and full pass, which reach the CRM already.
 */
export async function readTotals(
  deps: Deps, actor: Actor, company: string, entry: { fileId: string }, connected: Connected,
  options: { force: boolean; deadline: CrmDeadline },
): Promise<CommandResult<{ read: boolean }>> {
  const { connection, crm, name } = connected;
  // A deadline spent already (the job's run budget): nothing is read, not even the file, and no lock is waited for.
  if (pastOf(options.deadline)) return spent(connection.kind);
  const started = deps.clock();
  // The look before the lock (mostly the read cache's copy): the job dates its writes when its run began, so only a
  // change seen while waiting tells its read from an older one. One that fails tells nothing.
  const seen = await bookOf(deps, company, entry.fileId);
  const seenAt = seen.ok ? keptTotalsOf(seen.snapshot.value).readAt : undefined;
  const out = await oneAtATime(deps, entry.fileId, async (): Promise<CommandResult<{ read: boolean }>> => {
    const before = await bookOf(deps, company, entry.fileId);
    if (!before.ok) return before;
    const kept = keptTotalsOf(before.snapshot.value);
    const now = deps.clock();
    const today = await ownerDayAt(deps, actor, now);
    const fresh = totalsFresh(kept, { today, now, freshMs: CRM_TOTALS_FRESH_MS[connection.kind] });
    // [builder's call] Totals of today's periods another read wrote while this one waited are as new as this one's would
    // be, even when forced: two reads at once (two tabs, the job's full pass and Read now or an Overview open) reach the
    // CRM once. Costs if wrong: none known.
    const covered = totalsFresh(kept, { today, now, freshMs: Number.POSITIVE_INFINITY });
    const since = covered && kept.readAt !== null
      && ((seenAt !== undefined && kept.readAt !== seenAt) || Date.parse(kept.readAt) > Date.parse(started));
    if (since || (!options.force && fresh)) return ok({ read: false });

    // A Disconnect while this one waited: no connection; a key refused meanwhile: the refused key, as `connectedOf`
    // answers it (Ruling V).
    const current = await deps.crmConnections.forCompany(company);
    if (current?.id !== connection.id || current.status === 'off') return NOT_CONNECTED;
    if (current.status === 'needs_key') return keyRefused(name);
    const currency = await currencyOf(deps, actor, company);
    if (!currency.ok) return currency;
    if (pastOf(options.deadline)) return spent(connection.kind);
    const input = { today, currency: currency.currency, ranges: OVERVIEW_PERIODS.map((period) => periodRange(period, today)) };
    const query = totalsQueryOf(before.snapshot.value, input);
    const totals = await crm.totals(query, options.deadline);
    if (!totals.ok) return crmFailed(deps, connection, totals);
    // Matched again or disconnected while the CRM counted (a match and Disconnect write outside this lock, final wave
    // S2): these totals are of the old match, or of none, and nothing is written. A new match drops the kept totals; its
    // next read counts by it.
    const after = await deps.crmConnections.forCompany(company);
    if (after?.id !== connection.id || after.status === 'off') return NOT_CONNECTED;
    if (after.matchedAt !== current.matchedAt) return ok({ read: false });
    const rows = totalsRowsOf(totals.value, query);
    const matched = sameMatch(query, input);
    const written = await writePlan(deps, actor, company, entry, (book) => keepTotals(book, rows, matched), crmStamp(deps.clock(), name));
    if (!written.ok) return written;
    if (written.wrote) await record(deps, actor, 'crm.totals', entry.fileId, [connection.id]);
    return ok({ read: written.wrote });
  });
  // Another read held the lock past its wait (Ruling S): it reads them, so this one read nothing, and that is no failure.
  return out === 'waited' ? ok({ read: false }) : out;
}

/**
 * Reads the CRM's totals into the Deals file (`readTotals`): the Overview's background read when the owner opens it and
 * they are stale (`force` not set), and a read when asked (`force`). Within `budget`, else 25 seconds on the commands'
 * clock. A person's, never an agent's (the key is the owner's, Ruling 3); refused before the stages are matched, while
 * the key is refused, and without the Deals file the match made. Answers whether it read the CRM.
 */
export const crmTotals = ownCompanyOnly(async function crmTotals(
  deps: Deps, actor: Actor, input: unknown, budget?: CrmDeadline,
): Promise<CommandResult<{ read: boolean }>> {
  const parsed = totalsInput.safeParse(input);
  if (!parsed.success) return invalid();
  const { companyId: company, force = false } = parsed.data;
  const target = await dealsEntry(deps, actor, company, 'crm.totals');
  if (!target.ok) return target;
  const connected = await connectedOf(deps, actor, company);
  if (!connected.ok) return connected;
  if (connected.connection.matchedAt === null) return { ok: false, error: 'invalid', message: COPY.CRM_STAGES_MISSING };
  if (target.entry === null) return NOT_FOUND_FILE;
  return readTotals(deps, actor, company, target.entry, connected, { force, deadline: budget ?? deadlineIn(deps, CRM_READ_BUDGET_MS) });
});

/**
 * Disconnect's part (crm.ts): every totals row dropped from the Deals file, in the same lock as a read, so a read under
 * way finishes first and one waiting finds the connection off. Best effort: the CRM is disconnected already, and a file
 * that can't be written keeps them, logged by ids and the store's code. They show nowhere while it is off.
 */
export async function forgetTotals(deps: Deps, actor: Actor, company: string, entry: { fileId: string } | null, connectionId: string): Promise<void> {
  if (entry === null) return;
  const out = await oneAtATime(deps, entry.fileId, async (): Promise<CommandResult<null>> => {
    const written = await writePlan(deps, actor, company, entry, dropTotals, stampOf(deps, actor));
    return written.ok ? ok(null) : written;
  });
  if (out === 'waited' || !out.ok) logQuietly(deps, 'crm_totals_drop_failed', { connectionId, error: out === 'waited' ? 'unavailable' : out.error });
}
