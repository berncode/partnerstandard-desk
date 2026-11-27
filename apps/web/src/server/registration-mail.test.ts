import { DECLINE_REASONS } from '@partner-desk/core';
import { COPY, DECLINE_REASON_LABELS } from '@partner-desk/copy';
import { addressHash } from '@partner-desk/commands';
import { describe, expect, it } from 'vitest';
import { mailRegistrationAnswer, mailRegistrationIn } from './registration-mail';
import { mailWorld, ruthSender } from './partner-mail-test-helpers';

const keyOf = (w: Awaited<ReturnType<typeof mailWorld>>, address: string) => `registration_in:u1:${w.registrationId}:${addressHash(address)}`;

describe('mailRegistrationIn', () => {
  it('hosted: one email to the owner, naming the person, partner and customer, with when they were promised an answer', async () => {
    const w = await mailWorld();
    expect(await mailRegistrationIn(w.mail, w.input)).toBe(1);
    const sent = w.mailer!.outbox;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'ruth@example.com', subject: 'Lena Ortiz at Litware Group registered a deal: Northwind' });
    expect(sent[0]!.text).toContain('Lena Ortiz at Litware Group registered a deal with Northwind. You promised to answer by 29 Nov, 10:30.');
    expect(sent[0]!.text).toContain(`https://desk.example/deals?registration=${w.registrationId}`);
    expect(sent[0]!.html).toContain(`href="https://desk.example/deals?registration=${w.registrationId}"`);
    expect(sent[0]!.text).toContain(COPY.REGISTRATION_IN_MAIL_NOTE);
    expect(sent[0]!.replyTo).toBeUndefined();
  });

  it('on a company server: one email to each admin and partner manager, one key each', async () => {
    const w = await mailWorld({ server: 'company' });
    expect(await mailRegistrationIn(w.mail, w.input)).toBe(3);
    expect(w.mailer!.outbox.map((m) => m.to)).toEqual(['ada@halden.example', 'bo@halden.example', 'pia@halden.example']);
    expect([...w.dedupe.rows.keys()].sort()).toEqual(
      ['ada@halden.example', 'bo@halden.example', 'pia@halden.example'].map((a) => keyOf(w, a)).sort(),
    );
  });

  it('called twice, sends once: the keys are claimed and sent', async () => {
    const w = await mailWorld({ server: 'company' });
    await mailRegistrationIn(w.mail, w.input);
    expect(await mailRegistrationIn(w.mail, w.input)).toBe(0);
    expect(w.mailer!.outbox).toHaveLength(3);
    for (const row of w.dedupe.rows.values()) expect(row.sentAt).not.toBeNull();
  });

  it('gives a failed send’s key back, so the next call tries again', async () => {
    const w = await mailWorld();
    let fail = true;
    const flaky = { send: async (m: Parameters<NonNullable<typeof w.mailer>['send']>[0]) => (fail ? { ok: false as const } : w.mailer!.send(m)) };
    expect(await mailRegistrationIn({ ...w.mail, mailer: flaky }, w.input)).toBe(0);
    expect(w.dedupe.rows.size).toBe(0);
    fail = false;
    expect(await mailRegistrationIn({ ...w.mail, mailer: flaky }, w.input)).toBe(1);
  });

  it('keeps nothing of the registration in a key, a log row or a log line', async () => {
    const w = await mailWorld();
    await mailRegistrationIn(w.mail, w.input);
    const rows = [...w.dedupe.rows.entries()];
    expect(rows).toHaveLength(1);
    const [key, row] = rows[0]!;
    expect(key).toBe(keyOf(w, 'ruth@example.com'));
    expect(row).toMatchObject({ type: 'registration_in', mapId: null, recipientEmail: 'ruth@example.com' });
    expect(JSON.stringify(rows)).not.toMatch(/Northwind|Litware|Lena|Calls/);
    const failing = await mailWorld();
    await mailRegistrationIn({ ...failing.mail, mailer: { send: async () => ({ ok: false as const }) } }, failing.input);
    const logged = JSON.stringify(failing.logged);
    expect(logged).not.toMatch(/Northwind|Litware|Lena|example\.com|https:/);
  });

  it('sends nothing when it cannot, or when there is nothing waiting to tell about', async () => {
    const none = await mailWorld({ mailer: null });
    expect(await mailRegistrationIn(none.mail, none.input)).toBe(0);
    const w = await mailWorld();
    expect(await mailRegistrationIn(w.mail, { ...w.input, registrationId: 'dr_nope01' })).toBe(0);
    expect(await mailRegistrationIn(w.mail, { ...w.input, ownerUserId: 'u2' })).toBe(0);
    await w.accept();
    expect(await mailRegistrationIn(w.mail, w.input)).toBe(0);
    expect(w.mailer!.outbox).toEqual([]);
  });
});

describe('mailRegistrationAnswer', () => {
  it('after an accept, tells the person who registered, in the name of who answered', async () => {
    const w = await mailWorld();
    await w.accept();
    expect(await mailRegistrationAnswer(w.mail, w.input, ruthSender)).toBe(true);
    const message = w.mailer!.outbox[0]!;
    expect(message).toMatchObject({ to: 'lena.ortiz@example.com', replyTo: 'ruth@example.com', subject: 'Your registration of Northwind was accepted' });
    expect(message.text).toContain('Ruth accepted your registration of Northwind. It is protected until 25 Feb 2027.');
    expect(message.text).toContain(COPY.REGISTRATION_ANSWER_MAIL_NOTE_REPLY('Ruth'));
    expect(message.text).toContain('https://desk.example/p');
    expect(message.html).toContain('href="https://desk.example/p"');
    expect(message.text).not.toContain('/deals');
    expect([...w.dedupe.rows.keys()]).toEqual([`registration_answer:u1:${w.registrationId}:accepted`]);
    expect([...w.dedupe.rows.values()][0]).toMatchObject({ type: 'registration_answer', mapId: null, recipientEmail: 'lena.ortiz@example.com' });
  });

  it('on a company server without a sender, has no reply-to and the plain note with the company’s name', async () => {
    const w = await mailWorld({ server: 'company' });
    await w.accept();
    expect(await mailRegistrationAnswer(w.mail, w.input)).toBe(true);
    const message = w.mailer!.outbox[0]!;
    expect(message.replyTo).toBeUndefined();
    expect(message.text).toContain(COPY.REGISTRATION_ANSWER_MAIL_NOTE('Contoso'));
    expect(message.text).not.toContain('Reply to this email');
    expect(message.text).toContain('Halden accepted your registration of Northwind.');
  });

  it('after a decline, gives the reason and the line the owner added', async () => {
    const w = await mailWorld();
    await w.decline('details', 'Add the customer’s website.');
    expect(await mailRegistrationAnswer(w.mail, w.input, ruthSender)).toBe(true);
    const message = w.mailer!.outbox[0]!;
    expect(message.subject).toBe('Your registration of Northwind was declined');
    expect(message.text).toContain('Ruth declined your registration of Northwind. The reason: Required details are missing.');
    expect(message.text).toContain('They added: Add the customer’s website.');
    expect([...w.dedupe.rows.keys()]).toEqual([`registration_answer:u1:${w.registrationId}:declined`]);
  });

  it.each(DECLINE_REASONS)('names the reason %s in the same words as the person’s page (DECLINE_REASON_LABELS)', async (reason) => {
    const w = await mailWorld();
    await w.decline(reason, '');
    await mailRegistrationAnswer(w.mail, w.input, ruthSender);
    expect(w.mailer!.outbox[0]!.text).toContain(`The reason: ${DECLINE_REASON_LABELS[reason]}.`);
  });

  it('leaves out the added line when the decline has no note', async () => {
    const w = await mailWorld();
    await w.decline('known', '');
    await mailRegistrationAnswer(w.mail, w.input, ruthSender);
    expect(w.mailer!.outbox[0]!.text).not.toContain('They added');
  });

  it('sends nothing for a waiting registration, a turned-off link or an address that is no longer theirs', async () => {
    const w = await mailWorld();
    expect(await mailRegistrationAnswer(w.mail, w.input, ruthSender)).toBe(false);
    await w.accept();
    expect(await mailRegistrationAnswer({ ...w.mail, mailer: null }, w.input, ruthSender)).toBe(false);
    const link = (await w.deps.partnerLinks.liveFor('u1', 'e_lena01'))!;
    await w.deps.partnerLinks.turnOffLink(link.id, '2026-11-27T10:00:00.000Z');
    expect(await mailRegistrationAnswer(w.mail, w.input, ruthSender)).toBe(false);
    expect(w.mailer!.outbox).toEqual([]);
    expect(w.dedupe.rows.size).toBe(0);
  });

  it('sends nothing when the person’s address changed by hand since their link was made', async () => {
    const w = await mailWorld();
    await w.accept();
    const entry = (await w.deps.directory.partnerBook('co_test000001'))!;
    await w.deps.partnerBooks.apply({ fileId: entry.fileId }, { kind: 'update', entity: 'person', id: 'e_lena01', patch: { email: 'lena@litware.example' } } as never, { now: '2026-11-27T09:31:00.000Z', actor: 'Hand' });
    expect(await mailRegistrationAnswer(w.mail, w.input, ruthSender)).toBe(false);
    expect(w.mailer!.outbox).toEqual([]);
  });

  it('sends the same answer once', async () => {
    const w = await mailWorld();
    await w.accept();
    expect(await mailRegistrationAnswer(w.mail, w.input, ruthSender)).toBe(true);
    expect(await mailRegistrationAnswer(w.mail, w.input, ruthSender)).toBe(false);
    expect(w.mailer!.outbox).toHaveLength(1);
  });

  it('gives the key back when the send fails', async () => {
    const w = await mailWorld();
    await w.accept();
    expect(await mailRegistrationAnswer({ ...w.mail, mailer: { send: async () => ({ ok: false as const }) } }, w.input, ruthSender)).toBe(false);
    expect(w.dedupe.rows.size).toBe(0);
    expect(w.logged.length).toBeGreaterThan(0);
  });
});
