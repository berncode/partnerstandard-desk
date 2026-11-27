'use server';

import {
  invalid, issuePartnerLink, readPartnerAccess, setPartnerAccess, turnOffPartnerAccess, type PersonLinkView,
} from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { z } from 'zod';
import type { RemoteFailure, RemoteOutcome } from '@/editor/remote';
import { mailConfigured, partnerLinkFor, sendPartnerLink } from '@/server/runtime';
import { asOwner, done, refused } from './context';

// Access for a person at a partner (People on the partner's page). Every action works on the signed-in person's own
// company: the company id comes from the session, never the input. Each one calls its command (one way in). A link's
// token comes back once, to the screen that asked, as an address (Copy link) or inside the email (Send link); it is
// never logged and never in the answer of an action that emails it.

const accountInput = z.object({ accountId: z.unknown() }).strict();
const ticksInput = z.object({ accountId: z.unknown(), personId: z.unknown(), access: z.unknown() }).strict();
const issueInput = z.object({ accountId: z.unknown(), personId: z.unknown(), access: z.unknown(), seenLinkId: z.unknown().optional() }).strict();
const personInput = z.object({ accountId: z.unknown(), personId: z.unknown() }).strict();

/** The first field error, else the message: the person's own words for what is missing (no tick, no email). */
const why = (out: { message: string; fieldErrors?: Record<string, string> }): string => Object.values(out.fieldErrors ?? {})[0] ?? out.message;

/** The company's links of one account's people, and whether email is set up (Send link). */
export async function partnerAccessRead(input: unknown): Promise<RemoteOutcome<{ links: PersonLinkView[]; mailConfigured: boolean }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = accountInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const out = await readPartnerAccess(deps, actor, { companyId: await companyId(), accountId: parsed.data.accountId });
    return out.ok ? { ok: true as const, links: out.value.links, mailConfigured: mailConfigured() } : refused(out);
  });
}

/** Unticks or ticks for a person who has a link already: each tick saves at once. */
export async function partnerAccessSet(input: unknown): Promise<RemoteOutcome<{ link: PersonLinkView }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = ticksInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    return done(await setPartnerAccess(deps, actor, { companyId: await companyId(), ...parsed.data }));
  });
}

/**
 * A new link for one person, emailed to the address in People on the owner's behalf. Only once email is set up. The
 * email is sent in this request, so the answer says truthfully whether it went: a link that couldn't be emailed still
 * exists, and can be copied. [builder's call] Awaited here, not in `after(...)`, as the plan link's Send link is: the
 * brief's test needs the outcome. Costs if wrong: the answer is "sent" before it is known, and a failure shows in logs only.
 */
export async function partnerAccessSend(input: unknown): Promise<RemoteOutcome<{ link: PersonLinkView; message: string }>> {
  return asOwner(async ({ deps, actor, companyId, sender }) => {
    const parsed = issueInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    if (!mailConfigured()) return { ok: false, error: 'invalid', message: COPY.ACCESS_NO_MAIL } satisfies RemoteFailure;
    const company = await companyId();
    const out = await issuePartnerLink(deps, actor, { companyId: company, ...parsed.data });
    if (!out.ok) return { ...refused(out), message: why(out) };
    const { token, email, link } = out.value;
    let sent = false;
    try {
      sent = await sendPartnerLink(
        { ownerUserId: actor.userId, companyId: company, accountId: String(parsed.data.accountId), personId: link.personId, email }, token, sender,
      );
    } catch {
      // One fixed line, ids only: never the token, never the address.
      deps.log('partner_link_send_failed', { companyId: company, personId: link.personId });
      sent = false;
    }
    if (!sent) return { ok: false, error: 'unavailable', message: COPY.MAP_LINK_NOT_SENT } satisfies RemoteFailure;
    return { ok: true, link, message: COPY.MAP_LINK_SENT_TO(email) };
  });
}

/** A new link for one person, to copy: its address, once. Sends nothing. */
export async function partnerAccessCopy(input: unknown): Promise<RemoteOutcome<{ link: PersonLinkView; url: string }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = issueInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const out = await issuePartnerLink(deps, actor, { companyId: await companyId(), ...parsed.data });
    if (!out.ok) return { ...refused(out), message: why(out) };
    return { ok: true, link: out.value.link, url: partnerLinkFor(out.value.token) };
  });
}

/** Turns off the person's link, and their links to plans: their sessions end on their next request. */
export async function partnerAccessTurnOff(input: unknown): Promise<RemoteOutcome<{ message: string }>> {
  return asOwner(async ({ deps, actor, companyId }) => {
    const parsed = personInput.safeParse(input);
    if (!parsed.success) return refused(invalid());
    const out = await turnOffPartnerAccess(deps, actor, { companyId: await companyId(), ...parsed.data });
    return out.ok ? { ok: true as const, message: COPY.ACCESS_TURNED_OFF(out.value.planLinks) } : refused(out);
  });
}
