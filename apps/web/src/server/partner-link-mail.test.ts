import { COPY } from '@partner-desk/copy';
import { describe, expect, it } from 'vitest';
import { MemoryMailer } from './mailer';
import { mailPartnerLink } from './partner-link-mail';
import { changePartner } from '@partner-desk/commands';
import { COMPANY, mailWorld, ruth, ruthSender, value } from './partner-mail-test-helpers';

describe('mailPartnerLink', () => {
  it('emails the person their link on behalf of who pressed Send link, replies going to them', async () => {
    const w = await mailWorld();
    expect(await mailPartnerLink(w.base, w.to, w.token, ruthSender)).toBe(true);
    const sent = w.mailer!.outbox;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'lena.ortiz@example.com', replyTo: 'ruth@example.com', subject: 'Contoso shared a page with you' });
    expect(sent[0]!.text).toContain(`https://desk.example/p/${w.token}`);
    expect(sent[0]!.html).toContain(`href="https://desk.example/p/${w.token}"`);
    expect(sent[0]!.text).toContain('Hi Lena Ortiz,');
    expect(sent[0]!.text).toContain('Ruth at Contoso gave you your own page');
    expect(sent[0]!.text).toContain(COPY.PARTNER_LINK_MAIL_NOTE_REPLY('Ruth'));
    // No customer, no deal, no figures: only the person and who sent it.
    expect(sent[0]!.text).not.toContain('Northwind');
  });

  it('names the sender in the subject when the company has no name', async () => {
    const w = await mailWorld({ ourName: null });
    expect(await mailPartnerLink(w.base, w.to, w.token, ruthSender)).toBe(true);
    expect(w.mailer!.outbox[0]!.subject).toBe('Ruth shared a page with you');
    expect(w.mailer!.outbox[0]!.text).toContain('Ruth gave you your own page');
  });

  it('for a link asked for at /p, hosted, replies to the owner and says so', async () => {
    const w = await mailWorld();
    expect(await mailPartnerLink(w.base, w.to, w.token)).toBe(true);
    expect(w.mailer!.outbox[0]).toMatchObject({ replyTo: 'ruth@example.com', subject: 'Contoso shared a page with you' });
    expect(w.mailer!.outbox[0]!.text).toContain(COPY.PARTNER_LINK_MAIL_NOTE_REPLY('Ruth'));
  });

  it('for a link asked for at /p on a company server, has no reply-to and no sentence about replying', async () => {
    const w = await mailWorld({ server: 'company' });
    expect(await mailPartnerLink(w.base, w.to, w.token)).toBe(true);
    const message = w.mailer!.outbox[0]!;
    expect(message.replyTo).toBeUndefined();
    expect(message.text).toContain(COPY.PARTNER_LINK_MAIL_NOTE('Contoso'));
    expect(message.text).not.toContain('Reply to this email');
    expect(message.html).not.toContain('Reply to this email');
    // The company's name is not said twice: "Halden" is the server's name and Contoso the company's.
    expect(message.text).toContain('Halden at Contoso gave you');
  });

  it('on a company server with a sender, goes out in their name with replies to them', async () => {
    const w = await mailWorld({ server: 'company' });
    const ben = { actor: ruthSender.actor, name: 'Ben', email: 'ben@halden.example' };
    expect(await mailPartnerLink(w.base, w.to, w.token, ben)).toBe(true);
    expect(w.mailer!.outbox[0]).toMatchObject({ replyTo: 'ben@halden.example' });
    expect(w.mailer!.outbox[0]!.text).toContain(COPY.PARTNER_LINK_MAIL_NOTE_REPLY('Ben'));
  });

  it('sends nothing, and says false, without a mailer, an owner, or the person on that account', async () => {
    const none = await mailWorld({ mailer: null });
    expect(await mailPartnerLink(none.base, none.to, none.token, ruthSender)).toBe(false);
    const w = await mailWorld();
    expect(await mailPartnerLink(w.base, { ...w.to, ownerUserId: 'u2' }, w.token, ruthSender)).toBe(false);
    expect(await mailPartnerLink(w.base, { ...w.to, personId: 'e_gone01' }, w.token, ruthSender)).toBe(false);
    expect(await mailPartnerLink(w.base, { ...w.to, accountId: 'a_other01' }, w.token, ruthSender)).toBe(false);
    expect(w.mailer!.outbox).toEqual([]);
  });

  it('sends nothing to an address that is no longer the person’s in People, and logs ids only', async () => {
    const w = await mailWorld();
    // The address was changed by hand in the sheet: the old one still hashes as the link's, but it isn't hers now.
    expect(await mailPartnerLink(w.base, { ...w.to, email: 'lena.old@example.com' }, w.token)).toBe(false);
    expect(w.mailer!.outbox).toEqual([]);
    expect(w.logged).toEqual([['partner_link_mail_not_theirs', { companyId: w.to.companyId, personId: w.to.personId }]]);
  });

  it('sends nothing when the person has no address in People', async () => {
    const w = await mailWorld();
    value(await changePartner(w.deps, ruth, { companyId: COMPANY, change: { kind: 'update', entity: 'person', id: 'e_lena01', patch: { email: null } } as never }));
    expect(await mailPartnerLink(w.base, w.to, w.token, ruthSender)).toBe(false);
    expect(w.mailer!.outbox).toEqual([]);
  });

  it('sends to the People address whatever its case, as Send link answers it', async () => {
    const w = await mailWorld();
    expect(await mailPartnerLink(w.base, { ...w.to, email: 'Lena.Ortiz@Example.com' }, w.token, ruthSender)).toBe(true);
    expect(w.mailer!.outbox).toHaveLength(1);
  });

  it('logs a failed send with ids only, never the token or an address', async () => {
    const w = await mailWorld();
    const failing = { send: async () => ({ ok: false as const }) };
    expect(await mailPartnerLink({ ...w.base, mailer: failing }, w.to, w.token, ruthSender)).toBe(false);
    expect(w.logged.length).toBeGreaterThan(0);
    const text = JSON.stringify(w.logged);
    expect(text).not.toContain(w.token);
    expect(text).not.toContain('example.com');
    expect(text).not.toContain('Lena');
    for (const [, ids] of w.logged) for (const v of Object.values(ids)) expect(v).toMatch(/^[a-z]+_[0-9a-z]+$|^send$|^[a-z_]+$/);
  });

  it('has no unsubscribe link and no em dash', async () => {
    const w = await mailWorld();
    await mailPartnerLink(w.base, w.to, w.token, ruthSender);
    const message = w.mailer!.outbox[0]!;
    expect(`${message.subject}${message.text}`).not.toContain('—');
    expect(message.text).not.toMatch(/unsubscribe/i);
    expect(new MemoryMailer().outbox).toEqual([]);
  });
});
