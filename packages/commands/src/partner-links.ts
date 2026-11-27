// Signing in by personal link, the browser session of a person at the partner, and asking for a new link by email. As a
// plan link's twins, these are not commands: they touch only our tables (links, sessions, rate limits), never the owner's
// files, and record no event. No token, no address and no name is logged or kept: tokens and addresses as hashes only.
import { randomSuffix, type IsoDateTime } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { PartnerPersonActor } from './actor';
import type { Deps } from './deps';
import type { PartnerLink } from './directory';
import { DAY_MS, isEmailAddress, later, renewedExpiry, sessionEnded, touchDue, withinLimits } from './link-times';
import { emailHash, normalizeEmail } from './map-links';
import { PARTNER_SESSION_DAYS, partnerLinkState } from './partner-access';
import { hashToken, isToken, newToken } from './share-tokens';
import { logQuietly } from './shared';

/** Asking for a new link: as many as a plan link takes, per address and per IP, in one window (decision 9). */
export const PARTNER_RELINK_LIMITS = { perEmail: 5, perIp: 20, windowMs: 3_600_000 } as const;

/** What opening a link, or finding a session, needs: our tables only, never the owner's files. */
export type PartnerAccessDeps = Pick<Deps, 'directory' | 'partnerLinks' | 'partnerSessions' | 'clock' | 'log'>;

/** Session ids may appear in logs, so they are ids, not secrets: the secret is the cookie's token. */
const newPartnerSessionId = (): string => `ps_${randomSuffix(16)}`;

/** The link's company is still listed, and still the link owner's: removed, or its owner gone, it isn't. */
async function linkStands(deps: Pick<PartnerAccessDeps, 'directory'>, link: PartnerLink): Promise<boolean> {
  const entry = await deps.directory.partnerBook(link.companyId);
  return entry !== null && entry.ownerUserId === link.ownerUserId;
}

// ---------------------------------------------------------------------------------------------------------------------
// The person at the partner

export type OpenedPartnerLink = { kind: 'session'; sessionToken: string; expiresAt: IsoDateTime } | { kind: 'expired' } | { kind: 'invalid' };

/**
 * Swaps a personal link's token for a new browser session, and records the link's use. Opening a link only makes a
 * session: a link scanner's visit changes nothing else. A link turned off opens nothing, before anything else is looked
 * at, and is never written to; nor does a link whose company is gone or is another owner's. Idle for more than 90 days
 * it says so, and asking for a new link brings it back.
 */
export async function openPartnerLink(deps: PartnerAccessDeps, token: unknown): Promise<OpenedPartnerLink> {
  if (!isToken(token)) return { kind: 'invalid' };
  const link = await deps.partnerLinks.findByTokenHash(hashToken(token));
  if (!link || link.turnedOffAt !== null) return { kind: 'invalid' };
  if (!(await linkStands(deps, link))) return { kind: 'invalid' };
  const now = deps.clock();
  if (partnerLinkState(link, now) !== 'active') return { kind: 'expired' };
  const sessionToken = newToken();
  const expiresAt = later(now, PARTNER_SESSION_DAYS * DAY_MS);
  await deps.partnerSessions.create({ id: newPartnerSessionId(), linkId: link.id, tokenHash: hashToken(sessionToken), expiresAt });
  await deps.partnerLinks.touch(link.id, now);
  return { kind: 'session', sessionToken, expiresAt };
}

export type ResolvedPartnerSession = { kind: 'active'; actor: PartnerPersonActor } | { kind: 'expired' } | { kind: 'off' } | { kind: 'none' };

/**
 * The person behind a session cookie, as an actor. Checked on every request against the link's row, so Turn off, the
 * sweep after a Partners write (the person gone, moved or with another address) and 90 days unused end the session at
 * once, and its row goes. Use renews the session and records the link's use, at most once an hour. The actor's `name` is
 * '' and nothing of People is read here: the partner-person commands read the person's row and check its address hash
 * themselves, so a hand edit of the sheet ends access before the sweep runs (decision 18).
 */
export async function resolvePartnerSession(deps: PartnerAccessDeps, sessionToken: unknown): Promise<ResolvedPartnerSession> {
  if (!isToken(sessionToken)) return { kind: 'none' };
  const session = await deps.partnerSessions.findByTokenHash(hashToken(sessionToken));
  if (!session) return { kind: 'none' };
  const end = () => endSession(deps, session.id, session.linkId);
  const link = await deps.partnerLinks.get(session.linkId);
  if (!link) {
    await end();
    return { kind: 'none' };
  }
  // Turned off comes before anything else, and the row is not written to.
  if (link.turnedOffAt !== null) {
    await end();
    return { kind: 'off' };
  }
  // [builder's call] A company that is gone (or another owner's) reads as no session, as a plan link's MAP that is gone
  // does: the browser sees the email form. Costs if wrong: one kind.
  if (!(await linkStands(deps, link))) {
    await end();
    return { kind: 'none' };
  }
  const now = deps.clock();
  if (partnerLinkState(link, now) !== 'active' || sessionEnded(session.expiresAt, now)) {
    await end();
    return { kind: 'expired' };
  }
  // Each session renews on its own clock, and the link's use is recorded on its own; both at most hourly.
  const renewed = renewedExpiry(session.expiresAt, now, PARTNER_SESSION_DAYS);
  if (renewed) await deps.partnerSessions.extend(session.id, renewed);
  if (touchDue(link.lastUsedAt, now)) await deps.partnerLinks.touch(link.id, now);
  return {
    kind: 'active',
    actor: {
      kind: 'partnerPerson', userId: link.ownerUserId, linkId: link.id, companyId: link.companyId, accountId: link.accountId,
      personId: link.personId, access: [...link.access], name: '',
    },
  };
}

/** Ends one session. Best effort: logged with the link's id only. */
async function endSession(deps: PartnerAccessDeps, sessionId: string, linkId: string): Promise<void> {
  try {
    await deps.partnerSessions.delete(sessionId);
  } catch {
    logQuietly(deps, 'partner_session_end_failed', { linkId });
  }
}

/** Sign out: ends the session of this token only; anything else changes nothing. */
export async function endPartnerSession(deps: PartnerAccessDeps, sessionToken: unknown): Promise<void> {
  if (!isToken(sessionToken)) return;
  const session = await deps.partnerSessions.findByTokenHash(hashToken(sessionToken));
  if (session) await endSession(deps, session.id, session.linkId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Asking for a new link

/** Sends a personal link by email. `email` is the address the person typed, which hashes as their link's address. */
export interface PartnerLinkMail {
  sendLink(to: { ownerUserId: string; companyId: string; accountId: string; personId: string; email: string }, token: string): Promise<void>;
}

export type PartnerRelinkDeps = PartnerAccessDeps & Pick<Deps, 'rateLimits'> & {
  /** Null while email isn't set up. */
  mail: PartnerLinkMail | null;
  /** Runs `work` after the answer was sent, so how long the answer takes can't tell whether the address matched. */
  defer: (work: () => Promise<void>) => void;
  /** The Partners store a link's owner reads with (hosted, their Google access); null when that owner can't be reached. */
  partnerBooksOf: (ownerUserId: string) => Promise<Deps['partnerBooks'] | null>;
};

/**
 * The link's person is still in People as the owner's Partners file reads now: in the link's account, with an address
 * that hashes as the link's. A hand edit of the address in the sheet makes no app write, so no sweep has turned the link
 * off yet: the old address then gets no new token and no email. A file that can't be read counts as no.
 */
async function stillTheirAddress(deps: PartnerRelinkDeps, link: PartnerLink): Promise<boolean> {
  const entry = await deps.directory.partnerBook(link.companyId);
  if (!entry || entry.ownerUserId !== link.ownerUserId) return false;
  const books = await deps.partnerBooksOf(link.ownerUserId);
  if (!books) return false;
  const read = await books.read({ fileId: entry.fileId });
  if (!read.ok) return false;
  const person = read.snapshot.value.people.find((p) => p.id === link.personId && p.accountId === link.accountId);
  return Boolean(person?.email?.trim()) && emailHash(person!.email!) === link.emailHash;
}

/**
 * "Send me a new link" at /p (decision 10): the same answer for every well-formed address, given before any lookup. Both
 * rate limits are counted first, with keys that hold hashes only. Afterwards, for each live link of that address at any
 * owner whose person still has that address in People, the link gets a new token (an idle link works again; a
 * turned-off one is never touched) and one email goes out. An unknown address, or one the person no longer has, gets
 * nothing.
 */
export async function requestNewPartnerLink(
  deps: PartnerRelinkDeps, input: { email: unknown; ip: string | null },
): Promise<{ ok: boolean; message: string }> {
  const given = input.email;
  if (!isEmailAddress(given)) return { ok: false, message: COPY.PARTNER_RELINK_BAD_EMAIL };
  const email = normalizeEmail(given);
  const hash = emailHash(email);
  const { perEmail, perIp, windowMs } = PARTNER_RELINK_LIMITS;
  const within = await withinLimits(deps.rateLimits, [
    { key: `partner_relink:email:${hash}`, limit: perEmail },
    { key: `partner_relink:ip:${hashToken(input.ip ?? 'unknown')}`, limit: perIp },
  ], windowMs, Date.parse(deps.clock()));
  if (!within) return { ok: false, message: COPY.MAP_RELINK_LIMITED };
  const mail = deps.mail;
  if (!mail) return { ok: false, message: COPY.PARTNER_RELINK_NO_MAIL };

  // Everything that depends on whether the address matched happens after the answer, so timing can't tell.
  deps.defer(async () => {
    try {
      for (const link of await deps.partnerLinks.liveByEmailHash(hash)) {
        // A turned-off link is never revived nor written to, whatever a store answers.
        if (link.turnedOffAt !== null || !(await stillTheirAddress(deps, link))) continue;
        const token = newToken();
        // False: the link was turned off since the lookup. No email, and the answer was the same anyway.
        if (!(await deps.partnerLinks.reissue(link.id, hashToken(token), deps.clock()))) continue;
        await mail.sendLink({ ownerUserId: link.ownerUserId, companyId: link.companyId, accountId: link.accountId, personId: link.personId, email }, token);
      }
    } catch {
      // Nothing here may reach the caller, and nothing that could name the person may be logged: no ids at all.
      logQuietly(deps, 'partner_relink_failed', {});
    }
  });
  return { ok: true, message: COPY.PARTNER_RELINK_SENT };
}
