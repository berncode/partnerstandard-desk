'use server';

import {
  addDeal, changeDeal, crmCreateDeal, crmCustomerMatches, crmEarlierDeals, crmLinkDeal, crmPickType, crmSync, crmTotals, importDeals, invalid,
  readDeals, recreateDealBook, removeDeal, setDealFlow, type CustomerMatches,
} from '@partner-desk/commands';
import type { Currency, Deal, DealBook, DealFlow, Registration, RegistrationRules } from '@partner-desk/core';
import type { RowIssue, Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import type { RemoteOutcome } from '@/editor/remote';
import type { DealsCrm } from '@/deals/crm-info';
import { dealsCrm } from '@/server/deals-crm';
import { asOwner, done, refused } from './context';

// Every action works on the signed-in person's own company: the company id comes from the session, never the input.
// Each one calls its command (spec 8, one way in). The command checks each field; an action only knows its keys.

const readInput = z.object({ partnerId: z.unknown().optional(), withCurrency: z.literal(true).optional(), withRules: z.literal(true).optional(), withCrm: z.literal(true).optional() }).strict();
const addInput = z.object({ values: z.unknown() }).strict();
const changeInput = z.object({ id: z.unknown(), patch: z.unknown(), expectedUpdatedAt: z.unknown().optional() }).strict();
const removeInput = z.object({ id: z.unknown(), inCrm: z.unknown().optional() }).strict();
const recreateInput = z.object({}).strict();
const pickTypeInput = z.object({ crmDealId: z.unknown(), partnerId: z.unknown() }).strict();
const readNowInput = z.object({ totals: z.literal(true).optional() }).strict();
const matchesInput = z.object({ website: z.unknown(), partnerId: z.unknown() }).strict();
const earlierInput = z.object({ after: z.unknown().optional() }).strict();
const linkInput = z.object({ dealId: z.unknown(), crmDealId: z.unknown() }).strict();
const createInput = z.object({ dealId: z.unknown() }).strict();
const importInput = z.object({ partnerId: z.unknown(), changes: z.unknown() }).strict();
const setFlowInput = z.object({ partnerId: z.unknown(), leads: z.unknown(), expectedUpdatedAt: z.unknown() }).strict();

/**
 * The company's deals (of one partner type with `partnerId`), and the rows of the file the store couldn't read (all of
 * them: an issue names a row, not a partner). Before the first deal there is no file: an empty list.
 * With `withCurrency`, also the Company facts currency the deals' values are in, as the command reads it: null when it
 * isn't known, and no Company facts file is ever made for it [builder's call: only the screens that show a value ask
 * for it, so removing a partner type, which only counts the deals, costs no second read].
 * With `withRules`, also the registrations (of the same partner type when `partnerId` is given) and the rules of
 * Company facts they are answered by: the Deals page reads again with it after an answer that came too late.
 * Always the deal-flow agreements too (of the same partner type when `partnerId` is given): each open deal shows its
 * stage's lead from them.
 * With `withCrm`, also the connected CRM as the page shows it (null without one): the screens that draw the freshness line
 * and the problems ask for it; it makes no call to the CRM.
 */
export async function dealsRead(input: unknown): Promise<RemoteOutcome<{
  deals: Deal[]; issues: RowIssue[]; flows: DealFlow[]; currency?: Currency | null; registrations?: Registration[]; rules?: RegistrationRules;
  crm?: DealsCrm | null;
}>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = readInput.safeParse(input ?? {});
    if (!parsed.success) return refused(invalid());
    const { partnerId, withCurrency, withRules, withCrm } = parsed.data;
    const read = await readDeals(deps, actor, { companyId: await companyId(), ...(withCurrency ? { withCurrency } : {}), ...(withRules ? { withRules } : {}) });
    if (!read.ok) return refused(read);
    const { value, issues, currency, rules } = read.value;
    const deals = partnerId === undefined ? value.deals : value.deals.filter((d) => d.partnerId === partnerId);
    const registrations = withRules ? value.registrations.filter((r) => partnerId === undefined || r.partnerId === partnerId) : undefined;
    const flows = value.dealFlows.filter((f) => partnerId === undefined || f.partnerId === partnerId);
    const crm = withCrm ? await dealsCrm(deps, actor, await companyId(), value) : undefined;
    return {
      ok: true, deals, issues, flows, ...(currency !== undefined ? { currency } : {}),
      ...(registrations ? { registrations } : {}), ...(rules ? { rules } : {}), ...(crm !== undefined ? { crm } : {}),
    };
  });
}

/** Adds one deal (`{ values }`, with its `partnerId`). The first deal makes the company's Deals file. */
export async function dealAdd(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook>; entityId: string }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = addInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    return done(await addDeal(deps, actor, { companyId: await companyId(), values: parsed.data.values }));
  });
}

/** Changes one deal (`{ id, patch, expectedUpdatedAt? }`): a conflict when it changed since `expectedUpdatedAt`. */
export async function dealChange(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = changeInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const { id, patch, expectedUpdatedAt } = parsed.data;
    return done(await changeDeal(deps, actor, {
      companyId: await companyId(), id, patch, ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}),
    }));
  });
}

/**
 * Sets a partner type's deal-flow agreement (`{ partnerId, leads, expectedUpdatedAt }`): all four stages, from a read at
 * `expectedUpdatedAt` (null: it had none); a conflict when it changed since. Before the first deal it makes the Deals file.
 */
export async function dealFlowSet(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = setFlowInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const { partnerId, leads, expectedUpdatedAt } = parsed.data;
    return done(await setDealFlow(deps, actor, { companyId: await companyId(), partnerId, leads, expectedUpdatedAt }));
  });
}

/**
 * Removes one deal (`{ id, inCrm? }`). `inCrm`, the answer to Remove's question for a deal from the connected CRM:
 * `delete` (to its trash there) or `keep` (there, without a partner); the command needs it then, and refuses it otherwise.
 */
export async function dealRemove(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = removeInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const { id, inCrm } = parsed.data;
    return done(await removeDeal(deps, actor, { companyId: await companyId(), id, ...(inCrm !== undefined ? { inCrm } : {}) }));
  });
}

/** A pasted table's deals for one partner (`{ partnerId, changes }`), in one write or none. */
export async function dealsImport(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook>; added: number }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = importInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const { partnerId, changes } = parsed.data;
    return done(await importDeals(deps, actor, { companyId: await companyId(), partnerId, changes }));
  });
}

/**
 * Starts the company's Deals list again, for a Deals file that is gone (no input): the list is empty and the next deal
 * makes a new file. Nothing happens while the file still reads.
 */
export async function dealsRecreate(input?: unknown): Promise<RemoteOutcome<Snapshot<DealBook>>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = recreateInput.safeParse(input ?? {});
    if (!parsed.success) return refused(invalid());
    return done(await recreateDealBook(deps, actor, { companyId: await companyId() }));
  });
}

/**
 * Reads the connected CRM once, now: the Deals page's and the partner Deals tab's Read now (`{ totals: true }`), and
 * their read when the page opens (no input). A choice CRM's choices are updated with it (Ruling 4). Only the button reads
 * the CRM's totals for the Overview too (Rulings E and Q): a person pressed it; the read on opening does only when it runs
 * the day's full pass (Ruling U), at most once a day.
 */
export async function crmReadNow(input?: unknown): Promise<RemoteOutcome<{ changed: number; more: boolean }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = readNowInput.safeParse(input ?? {});
    if (!parsed.success) return refused(invalid());
    const totals = parsed.data.totals === true ? { totals: true } : {};
    return done(await crmSync(deps, actor, { companyId: await companyId(), choices: true, ...totals }));
  });
}

/**
 * Reads the connected CRM's totals into the Deals file for the Overview's block (no input): its read when the Overview
 * opens and finds them stale. Never forced: the command reads nothing (`read: false`) when they are fresh, or when another
 * read wrote them while this one waited (Ruling S). Only the totals: the deals are read by Deals and the job.
 */
export async function overviewTotalsNow(): Promise<RemoteOutcome<{ read: boolean }>> {
  return asOwner(async ({ deps, actor, companyId }) => done(await crmTotals(deps, actor, { companyId: await companyId() })));
}

/**
 * Picks the partner type of a CRM deal whose company is several here (`{ crmDealId, partnerId }`). The pick is saved, then
 * that deal is read again: a failure of that read answers a failure although the pick stands, and a second try works.
 * The file it made is not sent to the browser.
 */
export async function crmPickTypeAction(input: unknown): Promise<RemoteOutcome> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = pickTypeInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const out = await crmPickType(deps, actor, { companyId: await companyId(), ...parsed.data });
    return done(out.ok ? { ok: true as const, value: {} } : out);
  });
}

/** What the connected CRM has at a registration's customer (`{ website, partnerId }`), for its answer. Writes nothing. */
export async function crmCustomerMatchesAction(input: unknown): Promise<RemoteOutcome<CustomerMatches>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = matchesInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    return done(await crmCustomerMatches(deps, actor, { companyId: await companyId(), ...parsed.data }));
  });
}

/**
 * The open deals Desk had before the CRM was connected, 10 at a time (`{ after? }`: a deal's id, for those after it),
 * each with what the CRM has at its customer. Writes nothing.
 */
export async function crmEarlierDealsAction(input?: unknown): Promise<RemoteOutcome<{ deals: { dealId: string; matches: CustomerMatches }[]; more: boolean }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = earlierInput.safeParse(input ?? {});
    if (!parsed.success) return refused(invalid());
    const { after } = parsed.data;
    return done(await crmEarlierDeals(deps, actor, { companyId: await companyId(), ...(after !== undefined ? { after } : {}) }));
  });
}

/** Links an open deal Desk had before the connection to its deal in the CRM (`{ dealId, crmDealId }`). */
export async function crmLinkDealAction(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = linkInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    return done(await crmLinkDeal(deps, actor, { companyId: await companyId(), ...parsed.data }));
  });
}

/** Creates an open deal Desk had before the connection in the CRM (`{ dealId }`). */
export async function crmCreateDealAction(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = createInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    return done(await crmCreateDeal(deps, actor, { companyId: await companyId(), ...parsed.data }));
  });
}
