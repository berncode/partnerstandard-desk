'use server';

import {
  changeNextStepInView, endPartnerSession, meets, NEXT_STEP_NEED, requestNewPartnerLink, resolvePartnerSession, submitRegistration,
  withdrawRegistration,
  type AccessNeed, type MyRegistration,
} from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { PARTNER_COOKIE, PARTNER_PATH } from '@/server/partner-session';
import { currentPartnerPerson, partnerAccessDeps, partnerRelinkDeps, sendRegistrationIn } from '@/server/runtime';

/**
 * "Send me a link" (decision 10). Rate limited per address and per IP; the answer never says whether the address matched.
 * Without email set up it says so and sends nothing. The IP is the first x-forwarded-for address, as the plan link's
 * renew page takes it.
 */
export async function requestPartnerLink(email: unknown): Promise<{ ok: boolean; message: string }> {
  const forwarded = (await headers()).get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || null;
  return requestNewPartnerLink(partnerRelinkDeps(), { email, ip });
}

/** Sign out: ends this browser's session here and on our side, and goes back to /p. The link still works. */
export async function leavePartnerPage(): Promise<void> {
  const store = await cookies();
  const sessionToken = store.get(PARTNER_COOKIE)?.value;
  if (sessionToken) await endPartnerSession(partnerAccessDeps(), sessionToken);
  store.delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
  redirect(`${PARTNER_PATH}?signed=out`);
}

type Refused = { ok: false; error: 'nothing_shared' | 'forbidden'; message: string };

/**
 * What a command's `forbidden` means for the person, told by their link read once more (`resolvePartnerSession`, not the
 * request's cached `currentPartnerPerson`). Unticking is not Turn off (decision 5): the company may untick between this
 * action's check of the ticks and the command's own reads of the link row, and then the link is still on without the
 * tick `need` asks, so the person stays signed in and is told nothing is shared. Otherwise (the link off or idle, or
 * still ticked, so the person is gone from People or has another address) the session ends here and in the cookie.
 */
async function afterForbidden(sessionToken: string, need: AccessNeed): Promise<Refused> {
  const again = await resolvePartnerSession(partnerAccessDeps(), sessionToken);
  if (again.kind === 'active' && !meets(again.actor.access, need)) return { ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED };
  const store = await cookies();
  await endPartnerSession(partnerAccessDeps(), sessionToken);
  store.delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
  return { ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF };
}

export type RegisterDealResult =
  | { ok: true; registration: MyRegistration }
  | { ok: false; error: string; message: string; fieldErrors?: Record<string, string> };

/**
 * Registers a deal. The company, the account and the person are the session's: `input` is the form's fields and nothing
 * else (the command refuses a body with anything more). After it went through, the owner is told by email, inside `after`:
 * a failed or throwing send never fails the registration, and only ids are logged. A refusal other than invalid, forbidden
 * or conflict says registering does not work right now, never the owner's storage words. The command's `forbidden` goes
 * through `afterForbidden`: Register deals unticked meanwhile says nothing is shared and keeps the session; else the
 * person's access is gone, so the session ends here and in the cookie, and the form takes the person to /p?access=off,
 * which says so.
 */
export async function registerDeal(input: unknown): Promise<RegisterDealResult> {
  const person = await currentPartnerPerson();
  if (person.kind !== 'active') {
    // An off link goes to /p?access=off (the form does); an ended session only needs the page read again.
    if (person.kind === 'off') {
      (await cookies()).delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
      return { ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF };
    }
    return { ok: false, error: 'session_ended', message: COPY.PARTNER_SESSION_ENDED };
  }
  // Unticking Register deals is not Turn off (decision 5): the person stays signed in, and the form says why it can't go on.
  // The next read of the page shows the nothing-shared state.
  if (!person.actor.access.includes('registerDeals')) return { ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED };
  const forwarded = (await headers()).get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || null;
  const out = await submitRegistration(person.deps, person.actor, input, { ip });
  if (out.ok) {
    const { registration } = out.value;
    const mail = { ownerUserId: person.actor.userId, companyId: person.actor.companyId, registrationId: registration.id };
    after(async () => {
      try {
        await sendRegistrationIn(mail);
      } catch {
        partnerAccessDeps().log('registration_mail_failed', { registrationId: registration.id });
      }
    });
    return { ok: true, registration };
  }
  if (out.error === 'forbidden') return afterForbidden(person.sessionToken, 'registerDeals');
  if (out.error === 'invalid' || out.error === 'conflict') {
    return { ok: false, error: out.error, message: out.message, ...(out.fieldErrors ? { fieldErrors: out.fieldErrors } : {}) };
  }
  return { ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE };
}

export type ChangeNextStepResult = { ok: true; nextStep: string } | { ok: false; error: string; message: string; fieldErrors?: Record<string, string> };

/**
 * Changes a deal's next step from the person's page (joint pipeline, decision 12), through `changeNextStepInView`. The
 * company, the account and the person are the session's: `input` is the deal, the text and the text it replaces, and
 * nothing else (the command refuses a body with anything more). As registering: an off link loses its cookie, an ended
 * session only needs the page read again, and unticking both deal ticks is not Turn off, so the person stays signed in and
 * the line says nothing is shared (pre-flight 12), also when both ticks went while the command ran (`afterForbidden`).
 * Any other `forbidden` of the command means the person's access is gone: the session ends here and in the cookie, and
 * the line takes the person to /p?access=off. A refusal the person can act on
 * (invalid, conflict, not_found) is passed on with its words; anything else says saving doesn't work right now
 * (`PARTNER_NEXT_STEP_UNAVAILABLE`, as registering has its own), never the owner's storage words. The address is the
 * first x-forwarded-for one, as registering takes it.
 */
export async function changeNextStep(input: unknown): Promise<ChangeNextStepResult> {
  const person = await currentPartnerPerson();
  if (person.kind !== 'active') {
    if (person.kind === 'off') {
      (await cookies()).delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
      return { ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF };
    }
    return { ok: false, error: 'session_ended', message: COPY.PARTNER_SESSION_ENDED };
  }
  if (!meets(person.actor.access, NEXT_STEP_NEED)) return { ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED };
  const forwarded = (await headers()).get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || null;
  const out = await changeNextStepInView(person.deps, person.actor, input, { ip });
  if (out.ok) return { ok: true, nextStep: out.value.nextStep };
  if (out.error === 'forbidden') return afterForbidden(person.sessionToken, NEXT_STEP_NEED);
  if (out.error === 'invalid' || out.error === 'conflict' || out.error === 'not_found') {
    return { ok: false, error: out.error, message: out.message, ...(out.fieldErrors ? { fieldErrors: out.fieldErrors } : {}) };
  }
  return { ok: false, error: 'unavailable', message: COPY.PARTNER_NEXT_STEP_UNAVAILABLE };
}

export type WithdrawResult = { ok: true } | { ok: false; error: string; message: string };

/**
 * The person takes back their own registration while it waits, through `withdrawRegistration`. As changing a next step:
 * an off link loses its cookie, an ended session only needs the page read again, Register deals unticked meanwhile says
 * nothing is shared and keeps the session, and any other `forbidden` means the access is gone (`afterForbidden`). A refusal
 * the person can act on (invalid, conflict, not_found: answered meanwhile, changed, gone) is passed on with its words;
 * anything else says withdrawing doesn't work right now, never the owner's storage words.
 */
export async function withdrawMyRegistration(input: unknown): Promise<WithdrawResult> {
  const person = await currentPartnerPerson();
  if (person.kind !== 'active') {
    if (person.kind === 'off') {
      (await cookies()).delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
      return { ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF };
    }
    return { ok: false, error: 'session_ended', message: COPY.PARTNER_SESSION_ENDED };
  }
  if (!meets(person.actor.access, 'registerDeals')) return { ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED };
  const out = await withdrawRegistration(person.deps, person.actor, input);
  if (out.ok) return { ok: true };
  if (out.error === 'forbidden') return afterForbidden(person.sessionToken, 'registerDeals');
  if (out.error === 'invalid' || out.error === 'conflict' || out.error === 'not_found') return { ok: false, error: out.error, message: out.message };
  return { ok: false, error: 'unavailable', message: COPY.MY_REGISTRATION_WITHDRAW_UNAVAILABLE };
}
