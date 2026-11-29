// Signing in by personal link, the browser session of a person at the partner, and asking for a new link.
import { describe, expect, it, vi } from 'vitest';
import { COPY } from '@partner-desk/copy';
import type { PartnerLink } from './directory';
import { emailHash } from './map-links';
import {
  endPartnerSession, openPartnerLink, PARTNER_RELINK_LIMITS, requestNewPartnerLink, resolvePartnerSession,
  type PartnerLinkMail, type PartnerRelinkDeps,
} from './partner-links';
import { hashToken, isToken, newToken } from './share-tokens';
import { makeTestDeps } from './testing';

const NOW = '2026-11-27T09:30:00.000Z';
const COMPANY = 'co_test000001';
const MINUTE = 60_000;
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();
const days = (n: number) => at(n * 86_400_000);

/** Anna's company with Lena's live link (Register deals), made now. The clock is the test's to move. */
async function setup() {
  const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
  let now = NOW;
  deps.clock = () => now;
  deps.directory.books.set(COMPANY, { fileId: 'f_partners', ownerUserId: 'u_anna' });
  const link = async (over: Partial<PartnerLink> = {}): Promise<{ id: string; token: string }> => {
    const token = newToken();
    const id = over.id ?? 'pl_lena000000000001';
    await deps.partnerLinks.create({
      id, ownerUserId: 'u_anna', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01',
      emailHash: emailHash('lena.ortiz@example.com'), access: ['registerDeals'], createdAt: now, issuedAt: now, tokenHash: hashToken(token), ...over,
    });
    return { id, token };
  };
  return { deps, link, setNow: (iso: string) => { now = iso; } };
}

async function signedIn(w: Awaited<ReturnType<typeof setup>>) {
  const { id, token } = await w.link();
  const opened = await openPartnerLink(w.deps, token);
  if (opened.kind !== 'session') throw new Error('session');
  return { linkId: id, token, sessionToken: opened.sessionToken };
}

describe('openPartnerLink', () => {
  it('makes a session of a live link, records its use and writes nothing else', async () => {
    const w = await setup();
    const { id, token } = await w.link();
    const before = w.deps.partnerLinks.rows;
    const opened = await openPartnerLink(w.deps, token);
    expect(opened).toEqual({ kind: 'session', sessionToken: expect.any(String), expiresAt: '2026-12-27T09:30:00.000Z' });
    if (opened.kind !== 'session') throw new Error('session');
    expect(isToken(opened.sessionToken)).toBe(true);
    expect(w.deps.partnerLinks.rows).toEqual([{ ...before[0], lastUsedAt: NOW }]);
    expect(w.deps.partnerSessions.rows).toEqual([{
      id: expect.stringMatching(/^ps_[0-9a-z]{16}$/), linkId: id, tokenHash: hashToken(opened.sessionToken), expiresAt: '2026-12-27T09:30:00.000Z',
    }]);
    expect(JSON.stringify(w.deps.partnerSessions.rows)).not.toContain(opened.sessionToken);
    expect(w.deps.events.events).toEqual([]);
  });

  it('opens nothing for a malformed token, never looking it up, or a token nobody has', async () => {
    const w = await setup();
    await w.link();
    const find = vi.spyOn(w.deps.partnerLinks, 'findByTokenHash');
    expect(await openPartnerLink(w.deps, 'abc')).toEqual({ kind: 'invalid' });
    expect(find).not.toHaveBeenCalled();
    for (const bad of [42, null, undefined]) expect(await openPartnerLink(w.deps, bad)).toEqual({ kind: 'invalid' });
    expect(find).not.toHaveBeenCalled();
    expect(await openPartnerLink(w.deps, newToken())).toEqual({ kind: 'invalid' });
    expect(w.deps.partnerSessions.rows).toEqual([]);
  });

  it('opens nothing for a link turned off, and never writes to it', async () => {
    const w = await setup();
    const { id, token } = await w.link();
    await w.deps.partnerLinks.turnOffLink(id, NOW);
    const touch = vi.spyOn(w.deps.partnerLinks, 'touch');
    expect(await openPartnerLink(w.deps, token)).toEqual({ kind: 'invalid' });
    expect(touch).not.toHaveBeenCalled();
    expect(w.deps.partnerSessions.rows).toEqual([]);
  });

  it('says a link unused for more than 90 days expired, and opens one used 89 days ago', async () => {
    const w = await setup();
    const idle = await w.link({ id: 'pl_idle00000000001', personId: 'e_benk01', issuedAt: days(-91) });
    await w.deps.partnerLinks.touch(idle.id, days(-91));
    expect(await openPartnerLink(w.deps, idle.token)).toEqual({ kind: 'expired' });
    const used = await w.link({ issuedAt: days(-89) });
    await w.deps.partnerLinks.touch(used.id, days(-89));
    expect((await openPartnerLink(w.deps, used.token)).kind).toBe('session');
    expect(w.deps.partnerSessions.rows.map((s) => s.linkId)).toEqual([used.id]);
  });

  it('opens nothing when the company’s Partners entry is gone or another owner’s', async () => {
    const w = await setup();
    const { token } = await w.link();
    w.deps.directory.books.delete(COMPANY);
    expect(await openPartnerLink(w.deps, token)).toEqual({ kind: 'invalid' });
    w.deps.directory.books.set(COMPANY, { fileId: 'f_partners', ownerUserId: 'u_bob' });
    expect(await openPartnerLink(w.deps, token)).toEqual({ kind: 'invalid' });
    expect(w.deps.partnerSessions.rows).toEqual([]);
  });
});

describe('resolvePartnerSession', () => {
  it('answers the person at the partner as an actor', async () => {
    const w = await setup();
    const { linkId, sessionToken } = await signedIn(w);
    expect(await resolvePartnerSession(w.deps, sessionToken)).toEqual({
      kind: 'active',
      actor: {
        kind: 'partnerPerson', userId: 'u_anna', linkId, companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01',
        access: ['registerDeals'], name: '',
      },
    });
    expect(w.deps.events.events).toEqual([]);
  });

  it('is off once the link is turned off, and the session row goes', async () => {
    const w = await setup();
    const { linkId, sessionToken } = await signedIn(w);
    await w.deps.partnerLinks.turnOffLink(linkId, NOW);
    expect(await resolvePartnerSession(w.deps, sessionToken)).toEqual({ kind: 'off' });
    expect(w.deps.partnerSessions.rows).toEqual([]);
    expect(await resolvePartnerSession(w.deps, sessionToken)).toEqual({ kind: 'none' });
  });

  it('is expired past the session’s end, and when the link was idle for 91 days', async () => {
    const w = await setup();
    const { sessionToken } = await signedIn(w);
    w.setNow(days(30));
    expect(await resolvePartnerSession(w.deps, sessionToken)).toEqual({ kind: 'expired' });
    expect(w.deps.partnerSessions.rows).toEqual([]);

    const idle = await setup();
    const first = await signedIn(idle);
    // A session renewed by hand past the link's idle days, so only the link's idleness ends it.
    const session = idle.deps.partnerSessions.rows[0]!;
    await idle.deps.partnerSessions.extend(session.id, days(200));
    idle.setNow(days(91));
    expect(await resolvePartnerSession(idle.deps, first.sessionToken)).toEqual({ kind: 'expired' });
    expect(idle.deps.partnerSessions.rows).toEqual([]);
  });

  it('is none for a session token nobody has, or one that is not a token', async () => {
    const w = await setup();
    await signedIn(w);
    const find = vi.spyOn(w.deps.partnerSessions, 'findByTokenHash');
    expect(await resolvePartnerSession(w.deps, 'abc')).toEqual({ kind: 'none' });
    expect(find).not.toHaveBeenCalled();
    expect(await resolvePartnerSession(w.deps, newToken())).toEqual({ kind: 'none' });
    expect(w.deps.partnerSessions.rows).toHaveLength(1);
  });

  it('is none, ending the session, when the company’s Partners entry is gone', async () => {
    const w = await setup();
    const { sessionToken } = await signedIn(w);
    w.deps.directory.books.delete(COMPANY);
    expect(await resolvePartnerSession(w.deps, sessionToken)).toEqual({ kind: 'none' });
    expect(w.deps.partnerSessions.rows).toEqual([]);
  });

  it('renews the session and records the link’s use at most hourly', async () => {
    const w = await setup();
    const { linkId, sessionToken } = await signedIn(w);
    const lastUsed = async () => (await w.deps.partnerLinks.get(linkId))!.lastUsedAt;
    const expiry = () => w.deps.partnerSessions.rows[0]!.expiresAt;
    w.setNow(at(59 * MINUTE));
    expect((await resolvePartnerSession(w.deps, sessionToken)).kind).toBe('active');
    expect(expiry()).toBe('2026-12-27T09:30:00.000Z');
    expect(await lastUsed()).toBe(NOW);
    w.setNow(at(61 * MINUTE));
    expect((await resolvePartnerSession(w.deps, sessionToken)).kind).toBe('active');
    expect(expiry()).toBe(new Date(Date.parse(at(61 * MINUTE)) + 30 * 86_400_000).toISOString());
    expect(await lastUsed()).toBe(at(61 * MINUTE));
    w.setNow(at(100 * MINUTE));
    expect((await resolvePartnerSession(w.deps, sessionToken)).kind).toBe('active');
    expect(expiry()).toBe(new Date(Date.parse(at(61 * MINUTE)) + 30 * 86_400_000).toISOString());
    expect(await lastUsed()).toBe(at(61 * MINUTE));
  });
});

describe('endPartnerSession', () => {
  it('removes only the session of that token', async () => {
    const w = await setup();
    const one = await signedIn(w);
    const two = await openPartnerLink(w.deps, one.token);
    if (two.kind !== 'session') throw new Error('session');
    await endPartnerSession(w.deps, one.sessionToken);
    expect(w.deps.partnerSessions.rows.map((s) => s.tokenHash)).toEqual([hashToken(two.sessionToken)]);
    for (const bad of ['abc', newToken(), 42]) await endPartnerSession(w.deps, bad);
    expect(w.deps.partnerSessions.rows).toHaveLength(1);
    expect((await resolvePartnerSession(w.deps, two.sessionToken)).kind).toBe('active');
  });
});

describe('requestNewPartnerLink', () => {
  async function relink(mail: PartnerLinkMail | null = { sendLink: vi.fn(async () => {}) }) {
    const w = await setup();
    const queue: Array<() => Promise<void>> = [];
    // The People rows each owner's Partners file reads now: every person of the links these tests make, at the address
    // their link was made for. A test changes a row to play a hand edit of the sheet.
    const people = new Map<string, Array<{ id: string; accountId: string; email: string | null }>>([
      ['u_anna', [
        { id: 'e_lena01', accountId: 'a_lit001', email: 'Lena.Ortiz@example.com' },
        { id: 'e_benk01', accountId: 'a_lit001', email: 'ben.kim@example.com' },
      ]],
      ['u_bob', [{ id: 'e_lena09', accountId: 'a_lit009', email: 'lena.ortiz@example.com' }]],
    ]);
    const partnerBooksOf = vi.fn<PartnerRelinkDeps['partnerBooksOf']>(async (ownerUserId) => ({
      read: async () => ({ ok: true as const, snapshot: { value: { people: people.get(ownerUserId) ?? [] }, issues: [] } }),
    }) as never);
    const deps: PartnerRelinkDeps = { ...w.deps, mail, defer: (work) => { queue.push(work); }, partnerBooksOf };
    const flush = async () => { while (queue.length) await queue.shift()!(); };
    const sent = () => (mail ? vi.mocked(mail.sendLink).mock.calls : []);
    return { ...w, relinkDeps: deps, flush, sent, queue, people, partnerBooksOf };
  }

  it('gives no new token and sends nothing when the address is no longer the person’s in People (a hand edit, no sweep yet)', async () => {
    const r = await relink();
    const { token: before } = await r.link();
    const tokenHash = r.deps.partnerLinks.rows[0]!.tokenHash;
    r.people.get('u_anna')![0]!.email = 'lena@litware.example';
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent()).toEqual([]);
    expect(r.deps.partnerLinks.rows[0]!.tokenHash).toBe(tokenHash);
    expect((await openPartnerLink(r.deps, before)).kind).toBe('session');
  });

  it('gives no new token when the person is gone from People, moved, has no address, or the file can’t be read', async () => {
    for (const edit of [
      (r: Awaited<ReturnType<typeof relink>>) => { r.people.set('u_anna', []); },
      (r: Awaited<ReturnType<typeof relink>>) => { r.people.get('u_anna')![0]!.accountId = 'a_fab001'; },
      (r: Awaited<ReturnType<typeof relink>>) => { r.people.get('u_anna')![0]!.email = null; },
      (r: Awaited<ReturnType<typeof relink>>) => {
        r.partnerBooksOf.mockResolvedValue({ read: async () => ({ ok: false, error: 'unavailable', message: 'down' }) } as never);
      },
      (r: Awaited<ReturnType<typeof relink>>) => { r.partnerBooksOf.mockResolvedValue(null); },
    ]) {
      const r = await relink();
      await r.link();
      const tokenHash = r.deps.partnerLinks.rows[0]!.tokenHash;
      edit(r);
      await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null });
      await r.flush();
      expect(r.sent()).toEqual([]);
      expect(r.deps.partnerLinks.rows[0]!.tokenHash).toBe(tokenHash);
    }
  });

  it('reads People in the Partners file the directory names for the link’s company, as its owner', async () => {
    const r = await relink();
    await r.link();
    const read = vi.fn(async () => ({ ok: true as const, snapshot: { value: { people: r.people.get('u_anna')! }, issues: [] } }));
    r.partnerBooksOf.mockResolvedValue({ read } as never);
    await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null });
    await r.flush();
    expect(r.partnerBooksOf).toHaveBeenCalledWith('u_anna');
    expect(read).toHaveBeenCalledWith({ fileId: 'f_partners' });
    expect(r.sent()).toHaveLength(1);
  });

  it('keeps the plan links’ limits', () => {
    expect(PARTNER_RELINK_LIMITS).toEqual({ perEmail: 5, perIp: 20, windowMs: 3_600_000 });
  });

  it('refuses an address that is not one, counting nothing', async () => {
    const r = await relink();
    const hit = vi.spyOn(r.deps.rateLimits, 'hit');
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'not-an-email', ip: '1.2.3.4' })).toEqual({ ok: false, message: COPY.PARTNER_RELINK_BAD_EMAIL });
    expect(hit).not.toHaveBeenCalled();
    expect(r.queue).toEqual([]);
  });

  it('answers the same for an unknown address, and sends nothing', async () => {
    const r = await relink();
    await r.link();
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'nobody@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent()).toEqual([]);
  });

  it('sends a new token to a known address, which opens a session while the one before does not', async () => {
    const r = await relink();
    const { id, token: before } = await r.link();
    expect(await requestNewPartnerLink(r.relinkDeps, { email: ' Lena.Ortiz@Example.com ', ip: '1.2.3.4' })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent()).toHaveLength(1);
    const [to, token] = r.sent()[0]!;
    expect(to).toEqual({ ownerUserId: 'u_anna', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', email: 'lena.ortiz@example.com' });
    expect(isToken(token)).toBe(true);
    expect(await openPartnerLink(r.deps, before)).toEqual({ kind: 'invalid' });
    expect(await openPartnerLink(r.deps, token)).toMatchObject({ kind: 'session' });
    expect(r.deps.partnerSessions.rows.map((s) => s.linkId)).toEqual([id]);
    expect(r.deps.events.events).toEqual([]);
  });

  it('sends one email per owner for the same address, each with its own token', async () => {
    const r = await relink();
    await r.link();
    r.deps.directory.books.set('co_test000002', { fileId: 'f_bob', ownerUserId: 'u_bob' });
    await r.link({ id: 'pl_bob0000000000001', ownerUserId: 'u_bob', companyId: 'co_test000002', accountId: 'a_lit009', personId: 'e_lena09' });
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent().map(([to]) => to.ownerUserId).sort()).toEqual(['u_anna', 'u_bob']);
    const [first, second] = r.sent().map(([, token]) => token);
    expect(first).not.toBe(second);
    const opened = await Promise.all([openPartnerLink(r.deps, first!), openPartnerLink(r.deps, second!)]);
    expect(opened.map((o) => o.kind)).toEqual(['session', 'session']);
  });

  it('never revives a turned-off link, and gives an idle one a new token', async () => {
    const r = await relink();
    const off = await r.link();
    await r.deps.partnerLinks.turnOffLink(off.id, NOW);
    const offRow = r.deps.partnerLinks.rows[0]!;
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent()).toEqual([]);
    expect(r.deps.partnerLinks.rows).toEqual([offRow]);

    const idle = await r.link({ id: 'pl_ben00000000000001', personId: 'e_benk01', emailHash: emailHash('ben.kim@example.com'), issuedAt: days(-120) });
    expect(await openPartnerLink(r.deps, idle.token)).toEqual({ kind: 'expired' });
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'ben.kim@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent()).toHaveLength(1);
    expect((await r.deps.partnerLinks.get(idle.id))!.issuedAt).toBe(NOW);
    expect((await openPartnerLink(r.deps, r.sent()[0]![1])).kind).toBe('session');
  });

  it('never writes to a turned-off link, even when the store lists it as live', async () => {
    const r = await relink();
    const { id } = await r.link();
    await r.deps.partnerLinks.turnOffLink(id, NOW);
    vi.spyOn(r.deps.partnerLinks, 'liveByEmailHash').mockResolvedValue([(await r.deps.partnerLinks.get(id))!]);
    const reissue = vi.spyOn(r.deps.partnerLinks, 'reissue');
    await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null });
    await r.flush();
    expect(reissue).not.toHaveBeenCalled();
    expect(r.sent()).toEqual([]);
  });

  it('sends nothing, and answers the same, when the link is turned off between the lookup and the new token', async () => {
    const r = await relink();
    const { id } = await r.link();
    const reissue = r.deps.partnerLinks.reissue.bind(r.deps.partnerLinks);
    vi.spyOn(r.deps.partnerLinks, 'reissue').mockImplementation(async (linkId, tokenHash, when) => {
      await r.deps.partnerLinks.turnOffLink(id, NOW);
      return reissue(linkId, tokenHash, when);
    });
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent()).toEqual([]);
  });

  it('sends nothing for a link whose company’s Partners entry is gone or another owner’s', async () => {
    const r = await relink();
    await r.link();
    r.deps.directory.books.set(COMPANY, { fileId: 'f_partners', ownerUserId: 'u_bob' });
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await r.flush();
    expect(r.sent()).toEqual([]);
  });

  it('answers before any lookup', async () => {
    const r = await relink();
    await r.link();
    const lookup = vi.spyOn(r.deps.partnerLinks, 'liveByEmailHash');
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    expect(lookup).not.toHaveBeenCalled();
    expect(r.sent()).toEqual([]);
    await r.flush();
    expect(lookup).toHaveBeenCalledWith(emailHash('lena.ortiz@example.com'));
    expect(r.sent()).toHaveLength(1);
  });

  it('limits requests to 5 an hour per address and 20 an hour per IP, with keys that hold hashes only', async () => {
    const r = await relink();
    const hit = vi.spyOn(r.deps.rateLimits, 'hit');
    const answers: string[] = [];
    for (let i = 0; i < 6; i++) answers.push((await requestNewPartnerLink(r.relinkDeps, { email: 'a@example.com', ip: `10.0.0.${i}` })).message);
    expect(answers.slice(0, 5)).toEqual(Array(5).fill(COPY.PARTNER_RELINK_SENT));
    expect(answers[5]).toBe(COPY.MAP_RELINK_LIMITED);
    const byIp: Array<{ ok: boolean; message: string }> = [];
    for (let i = 0; i < 21; i++) byIp.push(await requestNewPartnerLink(r.relinkDeps, { email: `p${i}@example.com`, ip: '9.9.9.9' }));
    expect(byIp.slice(0, 20).every((a) => a.ok)).toBe(true);
    expect(byIp[20]).toEqual({ ok: false, message: COPY.MAP_RELINK_LIMITED });
    const keys = hit.mock.calls.map(([key]) => key);
    expect(keys).toContain(`partner_relink:email:${emailHash('a@example.com')}`);
    expect(keys).toContain(`partner_relink:ip:${hashToken('9.9.9.9')}`);
    expect(keys.every((key) => /^partner_relink:(email|ip):[0-9a-f]{64}$/.test(key))).toBe(true);
  });

  it('says when email is not set up, and sends nothing', async () => {
    const r = await relink(null);
    await r.link();
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: false, message: COPY.PARTNER_RELINK_NO_MAIL });
    expect(r.queue).toEqual([]);
  });

  it('logs a failure of the deferred work with no ids, and the caller never sees it', async () => {
    const send = vi.fn(async () => { throw new Error('lena.ortiz@example.com Litware'); });
    const r = await relink({ sendLink: send });
    await r.link();
    const lines: unknown[] = [];
    r.relinkDeps.log = (event, ids) => { lines.push([event, ids]); };
    expect(await requestNewPartnerLink(r.relinkDeps, { email: 'lena.ortiz@example.com', ip: null })).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    await expect(r.flush()).resolves.toBeUndefined();
    expect(send).toHaveBeenCalled();
    expect(lines).toEqual([['partner_relink_failed', {}]]);
  });
});
