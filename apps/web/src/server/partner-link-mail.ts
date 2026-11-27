// The personal link's email (Send link, and a new link asked for at /p), in the shape of `mailMapLink`
// (map-link-mail.ts): the person is read from People as the owner, the email goes out on behalf of who sent it, and only
// ids are logged. It carries the link and never a customer, a deal or a figure.
import { emailHash, readPartners, type Actor } from '@partner-desk/commands';
import type { Mailer } from './mailer';
import type { MailSender } from './map-link-mail';
import type { OwnerOf } from './map-notifications';
import { partnerLinkEmail } from './emails/partner-link';
import { partnerLinkUrl } from './partner-session';

export type { MailSender };

export interface PartnerLinkMailDeps {
  mailer: Mailer | null;
  owner: OwnerOf;
  /** The owner's company name, or null until Settings names it. */
  ourName(ownerUserId: string): Promise<string | null>;
  /** APP_URL: the link, and the address where a new one is asked for, are on it. */
  appUrl: string;
  log: (event: string, ids: Record<string, string>) => void;
}

/** The address as people read it, without its scheme: "desk.example/p". */
const readable = (appUrl: string): string => `${appUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}/p`;

/**
 * The person who made the email: its name, and where replies go. `sender` (who pressed Send link, or who answered), else
 * the owner: their address hosted, none on a company server.
 */
export function speaker(sender: MailSender | undefined, contact: { name: string; email: string | null }): { name: string; replyTo: string | null } {
  return sender ? { name: sender.name, replyTo: sender.email || null } : { name: contact.name, replyTo: contact.email };
}

/**
 * Emails one person their personal link, on behalf of who sent it (`sender`), else the owner's: replies go to them, and
 * to no one on a company server without a sender. `to.email` is where it goes: the person's address in People (Send
 * link), or the address that asked for a new link and matched theirs; it goes only while it is still the person's
 * address in People (case aside). True once sent; false when it can't be. Logged
 * with ids only, never the token. No dedupe: each one is a new link.
 */
export async function mailPartnerLink(
  deps: PartnerLinkMailDeps, to: { ownerUserId: string; companyId: string; accountId: string; personId: string; email: string }, token: string, sender?: MailSender,
): Promise<boolean> {
  const ids = { companyId: to.companyId, personId: to.personId };
  if (!deps.mailer) return false;
  const owner = await deps.owner(to.ownerUserId);
  if (!owner) return false;
  const actor: Actor = sender?.actor ?? { kind: 'owner', userId: owner.contact.userId, displayName: owner.contact.name };
  const read = await readPartners(owner.deps, actor, { companyId: to.companyId });
  if (!read.ok) {
    deps.log('partner_link_mail_failed', { ...ids, error: read.error });
    return false;
  }
  const person = read.value.value.people.find((p) => p.id === to.personId && p.accountId === to.accountId);
  if (!person) return false;
  // Only to the address the person has in People now: after a hand edit of it in the sheet, the old mailbox gets nothing.
  if (!person.email?.trim() || emailHash(person.email) !== emailHash(to.email)) {
    deps.log('partner_link_mail_not_theirs', ids);
    return false;
  }
  const { name, replyTo } = speaker(sender, owner.contact);
  const ourName = (await deps.ourName(to.ownerUserId))?.trim() || null;
  const email = await partnerLinkEmail({
    senderName: name, ourName: ourName === name ? null : ourName, personName: person.name, url: partnerLinkUrl(deps.appUrl, token),
    address: readable(deps.appUrl), replyTo: replyTo !== null,
  });
  const sent = await deps.mailer.send({ to: to.email, ...email, ...(replyTo ? { replyTo } : {}) }, ids);
  if (!sent.ok) deps.log('partner_link_mail_failed', { ...ids, error: 'send' });
  return sent.ok;
}
