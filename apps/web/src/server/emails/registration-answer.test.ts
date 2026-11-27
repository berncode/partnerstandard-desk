import { COPY, DECLINE_REASON_LABELS } from '@partner-desk/copy';
import { describe, expect, it } from 'vitest';
import { registrationAnswerEmail } from './registration-answer';

const accepted = { kind: 'accepted' as const, by: 'Ruth', personName: 'Lena Ortiz', customer: 'Northwind', until: '25 Feb 2027', url: 'https://desk.example/p', replyTo: true };
const declined = { kind: 'declined' as const, by: 'Ruth', personName: 'Lena Ortiz', customer: 'Northwind', reason: DECLINE_REASON_LABELS.details, note: 'Add the customer’s website.', url: 'https://desk.example/p', replyTo: true };

describe('registrationAnswerEmail', () => {
  it('an accept says until when the deal is protected, and has the reply note only with a reply-to', async () => {
    const email = await registrationAnswerEmail(accepted);
    expect(email.subject).toBe('Your registration of Northwind was accepted');
    expect(email.text).toContain('Hi Lena Ortiz,');
    expect(email.text).toContain('Ruth accepted your registration of Northwind. It is protected until 25 Feb 2027.');
    expect(email.text).toContain(COPY.REGISTRATION_ANSWER_MAIL_NOTE_REPLY('Ruth'));
    expect(email.html).toContain('href="https://desk.example/p"');
    const plain = await registrationAnswerEmail({ ...accepted, replyTo: false });
    expect(plain.text).toContain(COPY.REGISTRATION_ANSWER_MAIL_NOTE('Ruth'));
    expect(plain.text).not.toContain('Reply to this email');
    expect(plain.html).not.toContain('Reply to this email');
  });

  it('a decline gives the reason, and the note only when there is one', async () => {
    const email = await registrationAnswerEmail(declined);
    expect(email.subject).toBe('Your registration of Northwind was declined');
    expect(email.text).toContain('Ruth declined your registration of Northwind. The reason: Required details are missing.');
    expect(email.text).toContain('They added: Add the customer’s website.');
    expect((await registrationAnswerEmail({ ...declined, note: '' })).text).not.toContain('They added');
  });

  it('escapes names, has no em dash and no unsubscribe', async () => {
    const email = await registrationAnswerEmail({ ...declined, customer: '<i>x</i> & Co', note: '<script>' });
    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<i>x</i>');
    expect(`${email.subject}${email.text}`).not.toContain('—');
    expect(email.text).not.toMatch(/unsubscribe/i);
  });

  it('renders the same text and HTML as last time', async () => {
    for (const input of [accepted, declined, { ...accepted, replyTo: false }]) {
      const email = await registrationAnswerEmail(input);
      expect(email.text).toMatchSnapshot();
      expect(email.html).toMatchSnapshot();
    }
  });
});
