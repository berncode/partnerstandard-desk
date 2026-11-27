// The answer to a registration, to the person who registered. Its one button only opens their page. Says "Reply to this
// email" only when it has a reply-to. Transactional: no unsubscribe.
import { COPY } from '@partner-desk/copy';
import { Button, Text } from 'react-email';
import { EmailLayout, buttonStyle, textStyle } from './layout';
import { renderEmail, type RenderedEmail } from './render';

interface Common {
  /** Who answered. */
  by: string;
  personName: string;
  customer: string;
  url: string;
  /** Whether the email has a reply-to. */
  replyTo: boolean;
  /** The owner's company: the note names it when there is no reply-to, else who answered. */
  ourName?: string | null;
}
export type RegistrationAnswerInput =
  | (Common & { kind: 'accepted'; /** "25 Feb 2027" */ until: string })
  | (Common & { kind: 'declined'; /** The published reason's label. */ reason: string; /** What the owner added, or ''. */ note: string });

const subjectOf = (input: RegistrationAnswerInput) =>
  input.kind === 'accepted' ? COPY.REGISTRATION_ACCEPTED_MAIL_SUBJECT(input.customer) : COPY.REGISTRATION_DECLINED_MAIL_SUBJECT(input.customer);

export function RegistrationAnswerEmail(input: RegistrationAnswerInput) {
  const { by, personName, customer, url, replyTo, ourName } = input;
  return (
    <EmailLayout preview={subjectOf(input)} note={replyTo ? COPY.REGISTRATION_ANSWER_MAIL_NOTE_REPLY(by) : COPY.REGISTRATION_ANSWER_MAIL_NOTE(ourName?.trim() || by)}>
      <Text style={textStyle}>{COPY.PARTNER_LINK_MAIL_HI(personName)}</Text>
      <Text style={textStyle}>
        {input.kind === 'accepted' ? COPY.REGISTRATION_ACCEPTED_MAIL_BODY(by, customer, input.until) : COPY.REGISTRATION_DECLINED_MAIL_BODY(by, customer, input.reason)}
      </Text>
      {input.kind === 'declined' && input.note.trim() && <Text style={textStyle}>{COPY.REGISTRATION_DECLINED_MAIL_NOTE(input.note.trim())}</Text>}
      <Button href={url} style={buttonStyle}>{COPY.REGISTRATION_ANSWER_MAIL_BUTTON}</Button>
    </EmailLayout>
  );
}

export function registrationAnswerEmail(input: RegistrationAnswerInput): Promise<RenderedEmail> {
  return renderEmail(<RegistrationAnswerEmail {...input} />, subjectOf(input));
}
