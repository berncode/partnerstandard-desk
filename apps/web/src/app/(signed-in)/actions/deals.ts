'use server';

import { invalid, readDeals } from '@partner-desk/commands';
import type { Deal } from '@partner-desk/core';
import { z } from 'zod';
import type { RemoteOutcome } from '@/editor/remote';
import { asOwner, refused } from './context';

// Every action works on the signed-in person's own company: the company id comes from the session, never the input.
// Each one calls its command (spec 8, one way in).

const readInput = z.object({ partnerId: z.unknown().optional() }).strict();

/** The company's deals (of one partner type with `partnerId`). Before the first deal there is no file: an empty list. */
export async function dealsRead(input: unknown): Promise<RemoteOutcome<{ deals: Deal[] }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = readInput.safeParse(input ?? {});
    if (!parsed.success) return refused(invalid());
    const { partnerId } = parsed.data;
    const read = await readDeals(deps, actor, { companyId: await companyId() });
    if (!read.ok) return refused(read);
    const deals = partnerId === undefined ? read.value.value.deals : read.value.value.deals.filter((d) => d.partnerId === partnerId);
    return { ok: true, deals };
  });
}
