import { COPY } from '@partner-desk/copy';
import { describe, expect, it } from 'vitest';
import { registrationInEmail } from './registration-in';

const input = { personName: 'Lena Ortiz', partnerName: 'Litware Group', customer: 'Northwind', answerBy: '29 Nov, 10:30', url: 'https://desk.example/deals?registration=dr_abc123' };

describe('registrationInEmail', () => {
  it('says who registered what, when the answer was promised, and only opens the Deals page', async () => {
    const email = await registrationInEmail(input);
    expect(email.subject).toBe('Lena Ortiz at Litware Group registered a deal: Northwind');
    expect(email.text).toContain('You promised to answer by 29 Nov, 10:30.');
    expect(email.text).toContain('https://desk.example/deals?registration=dr_abc123');
    expect(email.html).toContain('href="https://desk.example/deals?registration=dr_abc123"');
    expect(email.text).toContain(COPY.REGISTRATION_IN_MAIL_BUTTON);
    expect(email.text).toContain(COPY.REGISTRATION_IN_MAIL_NOTE);
    expect(email.text).not.toContain('Reply to this email');
  });

  it('escapes the customer’s name, has no em dash and no unsubscribe', async () => {
    const email = await registrationInEmail({ ...input, customer: '<b>Northwind</b> & Co' });
    expect(email.html).not.toContain('<b>Northwind</b>');
    expect(`${email.subject}${email.text}`).not.toContain('—');
    expect(email.text).not.toMatch(/unsubscribe/i);
  });

  it('renders the same text and HTML as last time', async () => {
    const email = await registrationInEmail(input);
    expect(email.text).toMatchSnapshot();
    expect(email.html).toMatchSnapshot();
  });
});
