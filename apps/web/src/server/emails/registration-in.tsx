// "A registration came in", to the company's people. It names who registered what and when an answer was promised, and
// its one button only opens the Deals page: nothing is accepted or declined from an email. Transactional: no unsubscribe.
import { COPY } from '@partner-desk/copy';
import { Button, Text } from 'react-email';
import { EmailLayout, buttonStyle, textStyle } from './layout';
import { renderEmail, type RenderedEmail } from './render';

export interface RegistrationInInput {
  personName: string;
  partnerName: string;
  customer: string;
  /** "29 Nov, 10:30" in the owner's time zone. */
  answerBy: string;
  url: string;
}

export function RegistrationInEmail({ personName, partnerName, customer, answerBy, url }: RegistrationInInput) {
  return (
    <EmailLayout preview={COPY.REGISTRATION_IN_MAIL_SUBJECT(personName, partnerName, customer)} note={COPY.REGISTRATION_IN_MAIL_NOTE}>
      <Text style={textStyle}>{COPY.REGISTRATION_IN_MAIL_BODY(personName, partnerName, customer, answerBy)}</Text>
      <Button href={url} style={buttonStyle}>{COPY.REGISTRATION_IN_MAIL_BUTTON}</Button>
    </EmailLayout>
  );
}

export function registrationInEmail(input: RegistrationInInput): Promise<RenderedEmail> {
  return renderEmail(<RegistrationInEmail {...input} />, COPY.REGISTRATION_IN_MAIL_SUBJECT(input.personName, input.partnerName, input.customer));
}
