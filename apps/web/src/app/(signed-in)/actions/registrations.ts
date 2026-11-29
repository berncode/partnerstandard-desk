'use server';

import { acceptRegistration, declineRegistration, extendRegistration, invalid } from '@partner-desk/commands';
import type { DealBook } from '@partner-desk/core';
import type { Snapshot } from '@partner-desk/storage';
import { after } from 'next/server';
import { z } from 'zod';
import type { RemoteOutcome } from '@/editor/remote';
import { sendRegistrationAnswer } from '@/server/runtime';
import { asOwner, done, refused, type OwnerContext } from './context';

// Answering a registration, on the Deals page. A person's work, never an agent's: the commands refuse an agent and a
// viewer. Every action works on the signed-in person's own company: the company id comes from the session, never the
// input. Each one calls only its command; the email to the person who registered is sent after the answer, in `after`.

const answerInput = z.object({ id: z.unknown(), expectedUpdatedAt: z.unknown() }).strict();
/** `crm`: how the deal gets to the connected CRM (a new deal there, or a link to one): needed while connected, refused while not. */
const acceptInput = z.object({ id: z.unknown(), expectedUpdatedAt: z.unknown(), crm: z.unknown().optional() }).strict();
const declineInput = z.object({ id: z.unknown(), expectedUpdatedAt: z.unknown(), reason: z.unknown(), note: z.unknown().optional() }).strict();

/** The answer email, once the answer is written: a failed or throwing send never fails the answer, and only ids are logged. */
function mailAnswer({ deps, actor, sender }: OwnerContext, company: string, registrationId: string): void {
  after(async () => {
    try {
      await sendRegistrationAnswer({ ownerUserId: actor.userId, companyId: company, registrationId }, sender);
    } catch {
      deps.log('registration_answer_mail_failed', { registrationId });
    }
  });
}

/**
 * Accepts one waiting registration (`{ id, expectedUpdatedAt, crm? }`): the deal it became comes back with the file.
 * While a CRM is connected, `crm` says how it gets there, and the CRM is written first.
 */
export async function registrationAccept(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook>; dealId: string }>> {
  return asOwner(async (owner) => {
    const parsed = acceptInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const company = await owner.companyId();
    const { crm, ...answer } = parsed.data;
    const out = await acceptRegistration(owner.deps, owner.actor, { companyId: company, ...answer, ...(crm !== undefined ? { crm } : {}) });
    if (out.ok && typeof parsed.data.id === 'string') mailAnswer(owner, company, parsed.data.id);
    return done(out);
  });
}

/** Declines one waiting registration (`{ id, expectedUpdatedAt, reason, note? }`) with one of the three reasons. */
export async function registrationDecline(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async (owner) => {
    const parsed = declineInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const company = await owner.companyId();
    const out = await declineRegistration(owner.deps, owner.actor, { companyId: company, ...parsed.data });
    if (out.ok && typeof parsed.data.id === 'string') mailAnswer(owner, company, parsed.data.id);
    return done(out);
  });
}

/** Extends one accepted registration's protection once (`{ id, expectedUpdatedAt }`). Sends no email. */
export async function registrationExtend(input: unknown): Promise<RemoteOutcome<{ snapshot: Snapshot<DealBook> }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = answerInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    return done(await extendRegistration(deps, actor, { companyId: await companyId(), ...parsed.data }));
  });
}
