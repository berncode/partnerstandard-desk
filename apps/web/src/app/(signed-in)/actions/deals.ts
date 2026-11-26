'use server';

import { addDeal, changeDeal, importDeals, invalid, readCompanyFacts, readDeals, removeDeal } from '@partner-desk/commands';
import type { Currency, Deal, DealBook } from '@partner-desk/core';
import type { Snapshot } from '@partner-desk/storage';
import { z } from 'zod';
import type { RemoteOutcome } from '@/editor/remote';
import { asOwner, done, refused } from './context';

// Every action works on the signed-in person's own company: the company id comes from the session, never the input.
// Each one calls its command (spec 8, one way in). The command checks each field; an action only knows its keys.

const readInput = z.object({ partnerId: z.unknown().optional(), withCurrency: z.literal(true).optional() }).strict();
const addInput = z.object({ values: z.unknown() }).strict();
const changeInput = z.object({ id: z.unknown(), patch: z.unknown(), expectedUpdatedAt: z.unknown().optional() }).strict();
const removeInput = z.object({ id: z.unknown() }).strict();
const importInput = z.object({ partnerId: z.unknown(), changes: z.unknown() }).strict();

/**
 * The company's deals (of one partner type with `partnerId`). Before the first deal there is no file: an empty list.
 * With `withCurrency`, also the Company facts currency the deals' values are in, read through its command: null when it
 * can't be read, and the deals still come [builder's call: only the screens that show a value ask for it, so removing a
 * partner type, which only counts the deals, costs no second read].
 */
export async function dealsRead(input: unknown): Promise<RemoteOutcome<{ deals: Deal[]; currency?: Currency | null }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = readInput.safeParse(input ?? {});
    if (!parsed.success) return refused(invalid());
    const { partnerId, withCurrency } = parsed.data;
    const company = await companyId();
    const [read, currency] = await Promise.all([
      readDeals(deps, actor, { companyId: company }),
      withCurrency ? factsCurrency(() => readCompanyFacts(deps, actor, { companyId: company })) : Promise.resolve(undefined),
    ]);
    if (!read.ok) return refused(read);
    const deals = partnerId === undefined ? read.value.value.deals : read.value.value.deals.filter((d) => d.partnerId === partnerId);
    return { ok: true, deals, ...(currency !== undefined ? { currency } : {}) };
  });
}

/** The Company facts currency, or null when the facts can't be read. */
async function factsCurrency(read: () => ReturnType<typeof readCompanyFacts>): Promise<Currency | null> {
  try {
    const facts = await read();
    return facts.ok ? facts.value.value.currency : null;
  } catch {
    return null;
  }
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

/** Removes one deal (`{ id }`). */
export async function dealRemove(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = removeInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    return done(await removeDeal(deps, actor, { companyId: await companyId(), id: parsed.data.id }));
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
