import { COPY } from '@partner-desk/copy';
import { describe, expect, it } from 'vitest';
import { partnerLinkEmail } from './partner-link';

const input = {
  senderName: 'Ruth', ourName: 'Contoso', personName: 'Lena Ortiz', url: 'https://desk.example/p/tok', address: 'desk.example/p', replyTo: true,
};

describe('partnerLinkEmail', () => {
  it('names who shared the page, says what it is for, and carries the button', async () => {
    const email = await partnerLinkEmail(input);
    expect(email.subject).toBe(COPY.PARTNER_LINK_MAIL_SUBJECT('Contoso'));
    expect(email.html).toMatch(/^<!DOCTYPE html/);
    expect(email.html).toContain('href="https://desk.example/p/tok"');
    expect(email.text).toContain('https://desk.example/p/tok');
    expect(email.text).toContain('Hi Lena Ortiz,');
    expect(email.text).toContain(COPY.PARTNER_LINK_MAIL_BODY('Ruth', 'Contoso'));
    expect(email.text).toContain('Ruth at Contoso gave you your own page in PartnerStandard Desk. It shows what they share with you. No account needed.');
    expect(email.text).toContain(COPY.PARTNER_LINK_MAIL_PRIVATE('desk.example/p'));
  });

  it('has the sentence about replying only with a reply-to', async () => {
    expect((await partnerLinkEmail(input)).text).toContain('Reply to this email to reach them.');
    const plain = await partnerLinkEmail({ ...input, replyTo: false });
    expect(plain.text).toContain(COPY.PARTNER_LINK_MAIL_NOTE('Contoso'));
    expect(plain.text).not.toContain('Reply to this email');
    expect(plain.html).not.toContain('Reply to this email');
  });

  it('uses the sender’s name without a company, escapes names, has no em dash and no unsubscribe', async () => {
    const email = await partnerLinkEmail({ ...input, ourName: null, personName: '<script>x</script> & Co' });
    expect(email.subject).toBe('Ruth shared a page with you');
    expect(email.text).toContain('Ruth gave you your own page in PartnerStandard Desk. It shows what they share with you. No account needed.');
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;x&lt;/script&gt; &amp; Co');
    expect(`${email.subject}${email.text}`).not.toContain('—');
    expect(email.text).not.toMatch(/unsubscribe/i);
  });

  it('renders the same text and HTML as last time', async () => {
    const email = await partnerLinkEmail(input);
    expect(email.text).toMatchSnapshot();
    expect(email.html).toMatchSnapshot();
    expect((await partnerLinkEmail({ ...input, replyTo: false, ourName: null })).text).toMatchSnapshot();
  });
});
