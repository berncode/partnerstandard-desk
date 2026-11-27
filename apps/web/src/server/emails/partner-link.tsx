// The personal link's email: sent to a person at a partner on behalf of who gave them their page. It names who sent it and
// carries the button; never a customer, a deal or a figure. Transactional: no unsubscribe.
import { COPY } from '@partner-desk/copy';
import { Button, Text } from 'react-email';
import { EmailLayout, buttonStyle, mutedStyle, textStyle } from './layout';
import { renderEmail, type RenderedEmail } from './render';

export interface PartnerLinkInput {
  /** Who gave them the page: the person who pressed Send link, else the owner. */
  senderName: string;
  /** The owner's company (Settings), or null until it has a name. */
  ourName: string | null;
  personName: string;
  url: string;
  /** Where to ask for a new link, as people read it: "desk.example/p". */
  address: string;
  /** Whether the email has a reply-to: only then does it say "Reply to this email". */
  replyTo: boolean;
}

export function PartnerLinkEmail({ senderName, ourName, personName, url, address, replyTo }: PartnerLinkInput) {
  const from = ourName?.trim() || senderName;
  return (
    <EmailLayout
      preview={COPY.PARTNER_LINK_MAIL_SUBJECT(from)}
      note={replyTo ? COPY.PARTNER_LINK_MAIL_NOTE_REPLY(senderName) : COPY.PARTNER_LINK_MAIL_NOTE(from)}
    >
      <Text style={textStyle}>{COPY.PARTNER_LINK_MAIL_HI(personName)}</Text>
      <Text style={textStyle}>{COPY.PARTNER_LINK_MAIL_BODY(senderName, ourName?.trim() || null)}</Text>
      <Button href={url} style={buttonStyle}>{COPY.PARTNER_LINK_MAIL_BUTTON}</Button>
      <Text style={{ ...mutedStyle, marginTop: '16px' }}>{COPY.PARTNER_LINK_MAIL_PRIVATE(address)}</Text>
    </EmailLayout>
  );
}

export function partnerLinkEmail(input: PartnerLinkInput): Promise<RenderedEmail> {
  return renderEmail(<PartnerLinkEmail {...input} />, COPY.PARTNER_LINK_MAIL_SUBJECT(input.ourName?.trim() || input.senderName));
}
