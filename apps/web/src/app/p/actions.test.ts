import { emailHash, hashToken, newToken, openPartnerLink } from '@partner-desk/commands';
import { makeTestDeps, TEST_NOW } from '@partner-desk/commands/testing';
import { COPY } from '@partner-desk/copy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  deps: null as unknown as ReturnType<typeof import('@partner-desk/commands/testing').makeTestDeps>,
  forwarded: null as string | null,
  cookie: undefined as string | undefined,
  deleted: [] as unknown[],
  redirected: null as string | null,
  mail: [] as Array<{ email: string; token: string }>,
  pending: [] as Array<() => Promise<void>>,
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(state.forwarded ? { 'x-forwarded-for': state.forwarded } : {}),
  cookies: async () => ({ get: (name: string) => (name === 'pd_p' && state.cookie ? { name, value: state.cookie } : undefined), delete: (arg: unknown) => { state.deleted.push(arg); } }),
}));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { state.redirected = to; throw new Error('NEXT_REDIRECT'); } }));
vi.mock('@/server/runtime', () => ({
  partnerAccessDeps: () => state.deps,
  partnerRelinkDeps: () => ({
    ...state.deps, mail: { sendLink: async (to: { email: string }, token: string) => { state.mail.push({ email: to.email, token }); } },
    defer: (work: () => Promise<void>) => { state.pending.push(work); },
  }),
}));

const { leavePartnerPage, requestPartnerLink } = await import('./actions');
const COMPANY = 'co_aaaaaaaaaa';
const link = async (over: { id: string; email: string; person: string }) => {
  const token = newToken();
  await state.deps.partnerLinks.create({
    id: over.id, ownerUserId: 'u1', companyId: COMPANY, accountId: 'a_lit001', personId: over.person, emailHash: emailHash(over.email),
    access: ['registerDeals'], createdAt: TEST_NOW, issuedAt: TEST_NOW, tokenHash: hashToken(token),
  });
  return token;
};

beforeEach(() => {
  state.deps = makeTestDeps({ companies: { u1: COMPANY } });
  state.deps.directory.books.set(COMPANY, { fileId: 'f_partners', ownerUserId: 'u1' });
  state.forwarded = null;
  state.cookie = undefined;
  state.deleted = [];
  state.redirected = null;
  state.mail = [];
  state.pending = [];
});

describe('requestPartnerLink', () => {
  it('counts the first x-forwarded-for address against the IP limit, and answers what the command answers', async () => {
    state.forwarded = '203.0.113.7, 10.0.0.1';
    const keys: string[] = [];
    const hit = vi.spyOn(state.deps.rateLimits, 'hit');
    expect(await requestPartnerLink('lena@example.com')).toEqual({ ok: true, message: COPY.PARTNER_RELINK_SENT });
    for (const call of hit.mock.calls) keys.push(String(call[0]));
    expect(keys).toContain(`partner_relink:ip:${hashToken('203.0.113.7')}`);
    expect(keys.join()).not.toContain('10.0.0.1');
  });

  it('answers the same words for a known and an unknown address, and sends mail only for the known one', async () => {
    await link({ id: 'pl_lena000000000001', email: 'lena@example.com', person: 'e_lena01' });
    const known = await requestPartnerLink('lena@example.com');
    const unknown = await requestPartnerLink('nobody@example.com');
    expect(known).toEqual(unknown);
    for (const work of state.pending) await work();
    expect(state.mail.map((m) => m.email)).toEqual(['lena@example.com']);
  });

  it('refuses what is not an email address in the command’s words', async () => {
    expect(await requestPartnerLink(42)).toEqual({ ok: false, message: COPY.PARTNER_RELINK_BAD_EMAIL });
  });
});

describe('leavePartnerPage', () => {
  it('ends only this browser’s session, deletes the cookie on its path and goes to /p?signed=out', async () => {
    const token = await link({ id: 'pl_lena000000000001', email: 'lena@example.com', person: 'e_lena01' });
    const mine = await openPartnerLink(state.deps, token);
    const other = await openPartnerLink(state.deps, token);
    if (mine.kind !== 'session' || other.kind !== 'session') throw new Error('setup');
    state.cookie = mine.sessionToken;
    await expect(leavePartnerPage()).rejects.toThrow('NEXT_REDIRECT');
    expect(state.deps.partnerSessions.rows.map((row) => row.tokenHash)).toEqual([hashToken(other.sessionToken)]);
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
    expect(state.redirected).toBe('/p?signed=out');
    // The link itself still works.
    expect(state.deps.partnerLinks.rows[0]!.turnedOffAt).toBeNull();
  });

  it('with no cookie still clears it and goes on', async () => {
    await expect(leavePartnerPage()).rejects.toThrow('NEXT_REDIRECT');
    expect(state.redirected).toBe('/p?signed=out');
  });
});
