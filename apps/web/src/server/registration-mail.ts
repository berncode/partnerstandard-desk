// The two emails of a registration: "one came in" to the company's people, and the answer to the person who registered.
// Each only opens a page (the Deals page, the person's page): nothing is accepted, declined or registered from an email.
// The deal file is read as its owner through `readRegistrations`, the Partners file through `readPartners`. Dedupe keys
// and log rows hold ids and hashes only, never a customer, a deal, a name or a note; the recipient's address is stored as
// `notification_log` stores it for every email. Ids only in logs.
import {
  addressHash, emailHash, partnerLinkState, readPartners, readRegistrations, type Actor, type Deps, type NotificationLog, type PartnerLinks,
} from '@partner-desk/commands';
import { notifyKeys, type IsoDateTime, type Registration } from '@partner-desk/core';
import { SHEET_COPY } from '@partner-desk/copy';
import { formatMapDate } from '@/maps/format';
import { timeIn } from '@/ui/dates';
import { registrationAnswerEmail } from './emails/registration-answer';
import { registrationInEmail } from './emails/registration-in';
import { PARTNER_PATH } from './partner-session';
import { speaker, type MailSender, type PartnerLinkMailDeps } from './partner-link-mail';

export interface RegistrationMailDeps extends PartnerLinkMailDeps {
  dedupe: NotificationLog;
  links: Pick<PartnerLinks, 'liveFor'>;
  timeZoneOf(ownerUserId: string): Promise<string>;
  clock: () => IsoDateTime;
}

interface Found { registration: Registration; personName: string; personEmail: string | null; partnerName: string }

/** The registration, the person who registered and their partner's company name, as the company's files have them now. */
async function find(
  deps: RegistrationMailDeps, actor: Actor, owner: { deps: Deps }, input: { companyId: string; registrationId: string },
): Promise<Found | null> {
  const [regs, partners] = await Promise.all([
    readRegistrations(owner.deps, actor, { companyId: input.companyId }),
    readPartners(owner.deps, actor, { companyId: input.companyId }),
  ]);
  const ids = { registrationId: input.registrationId };
  if (!regs.ok || !partners.ok) {
    deps.log('registration_mail_failed', { ...ids, error: !regs.ok ? regs.error : (partners.ok ? 'read' : partners.error) });
    return null;
  }
  const registration = regs.value.registrations.find((r) => r.id === input.registrationId);
  if (!registration) return null;
  const book = partners.value.value;
  const person = book.people.find((p) => p.id === registration.registeredById);
  const account = book.accounts.find((a) => a.id === book.partners.find((p) => p.id === registration.partnerId)?.accountId);
  if (!person || !account) return null;
  return { registration, personName: person.name, personEmail: person.email?.trim() || null, partnerName: account.company };
}

/**
 * Sends one email under its dedupe key: claims the key, sends, marks it sent; a failed send (or a throw) gives the key back
 * so a later call tries again. True once sent.
 */
async function sendOnce(
  deps: RegistrationMailDeps, key: string, type: 'registration_in' | 'registration_answer', message: Parameters<NonNullable<RegistrationMailDeps['mailer']>['send']>[0],
  ids: Record<string, string>,
): Promise<boolean> {
  const mailer = deps.mailer;
  if (!mailer) return false;
  if (!(await deps.dedupe.claim(key, { type, mapId: null, recipientEmail: message.to }, deps.clock()))) return false;
  try {
    const sent = await mailer.send(message, ids);
    if (!sent.ok) {
      await deps.dedupe.release(key);
      deps.log('registration_mail_failed', { ...ids, error: 'send' });
      return false;
    }
    await deps.dedupe.markSent(key, sent.id, deps.clock());
    return true;
  } catch (error) {
    await deps.dedupe.release(key);
    throw error;
  }
}

/**
 * "A registration came in": to the owner (hosted) or to every admin and partner manager (a company server), each with
 * their own key, so a second call sends to no one twice. Only a registration still waiting is told about. Answers how
 * many went out.
 */
export async function mailRegistrationIn(deps: RegistrationMailDeps, input: { ownerUserId: string; companyId: string; registrationId: string }): Promise<number> {
  if (!deps.mailer) return 0;
  const owner = await deps.owner(input.ownerUserId);
  if (!owner) return 0;
  const actor: Actor = { kind: 'owner', userId: owner.contact.userId, displayName: owner.contact.name };
  const found = await find(deps, actor, owner, input);
  if (!found || found.registration.state !== 'waiting') return 0;
  const { registration } = found;
  const email = await registrationInEmail({
    personName: found.personName, partnerName: found.partnerName, customer: registration.customer,
    answerBy: timeIn(registration.answerBy, await deps.timeZoneOf(input.ownerUserId)),
    url: `${deps.appUrl.replace(/\/+$/, '')}/deals?registration=${registration.id}`,
  });
  const ids = { registrationId: registration.id };
  let sent = 0;
  for (const to of owner.contact.recipients) {
    if (!to.email) continue;
    const key = notifyKeys.registrationIn(input.ownerUserId, registration.id, addressHash(to.email));
    if (await sendOnce(deps, key, 'registration_in', { to: to.email, ...email }, ids)) sent += 1;
  }
  return sent;
}

/**
 * The answer to the person who registered, at their address in People, only while their link is on (and still theirs: its
 * address is the one in People) and once per answer. It names `sender`, who answered, and replies go to them; without a
 * sender, the owner's name and address (no reply-to on a company server). True once sent.
 * [builder's call] The reason is named by the Deals tab's own label (SHEET_COPY), until the Deals page has its own words.
 * [builder's call] "Live" means not turned off: a link idle for 90 days still hears the answer, and its person asks for
 * a new link at /p. Costs if wrong: one condition on `partnerLinkState`.
 */
export async function mailRegistrationAnswer(
  deps: RegistrationMailDeps, input: { ownerUserId: string; companyId: string; registrationId: string }, sender?: MailSender,
): Promise<boolean> {
  if (!deps.mailer) return false;
  const owner = await deps.owner(input.ownerUserId);
  if (!owner) return false;
  const actor: Actor = sender?.actor ?? { kind: 'owner', userId: owner.contact.userId, displayName: owner.contact.name };
  const found = await find(deps, actor, owner, input);
  if (!found || found.registration.state === 'waiting' || !found.personEmail) return false;
  const { registration } = found;
  const link = await deps.links.liveFor(input.ownerUserId, registration.registeredById);
  if (!link || partnerLinkState(link, deps.clock()) === 'off' || link.emailHash !== emailHash(found.personEmail)) return false;
  const { name, replyTo } = speaker(sender, owner.contact);
  const ourName = (await deps.ourName(input.ownerUserId))?.trim() || null;
  const common = {
    by: name, personName: found.personName, customer: registration.customer, url: `${deps.appUrl.replace(/\/+$/, '')}${PARTNER_PATH}`,
    replyTo: replyTo !== null, ourName: ourName === name ? null : ourName,
  };
  const email = registration.state === 'accepted'
    ? await registrationAnswerEmail({ ...common, kind: 'accepted', until: registration.protectedUntil ? formatMapDate(registration.protectedUntil, '') : '' })
    : await registrationAnswerEmail({
      ...common, kind: 'declined', reason: registration.reason ? SHEET_COPY.REGISTRATIONS.LABELS.reason[registration.reason] : '', note: registration.note,
    });
  const key = notifyKeys.registrationAnswer(input.ownerUserId, registration.id, registration.state);
  return sendOnce(deps, key, 'registration_answer', { to: found.personEmail, ...email, ...(replyTo ? { replyTo } : {}) }, { registrationId: registration.id });
}
