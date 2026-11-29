import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { emailHash, hashToken, newToken } from '@partner-desk/commands';
import { makeTestDeps, TEST_NOW } from '@partner-desk/commands/testing';
import { VIEW_KINDS } from '@partner-desk/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VIEW_PATHS } from '@/server/partner-session';

const state = vi.hoisted(() => ({ deps: null as unknown as ReturnType<typeof import('@partner-desk/commands/testing').makeTestDeps> }));
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), connection: async () => {} }));
vi.mock('@/server/runtime', () => ({ appUrl: () => 'https://desk.test', partnerAccessDeps: () => state.deps }));

const { GET } = await import('./route');
const call = (token: string) => GET(new Request(`https://desk.test/p/${token}`), { params: Promise.resolve({ token }) });
const COMPANY = 'co_aaaaaaaaaa';

let token: string;
let linkId: string;

beforeEach(async () => {
  state.deps = makeTestDeps({ companies: { u1: COMPANY } });
  state.deps.directory.books.set(COMPANY, { fileId: 'f_partners', ownerUserId: 'u1' });
  token = newToken();
  linkId = 'pl_lena000000000001';
  await state.deps.partnerLinks.create({
    id: linkId, ownerUserId: 'u1', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', emailHash: emailHash('lena@example.com'),
    access: ['registerDeals'], createdAt: TEST_NOW, issuedAt: TEST_NOW, tokenHash: hashToken(token),
  });
});

describe('GET /p/[token]', () => {
  it('swaps a live link for a session cookie, drops the token from the address and holds the session’s token, not the link’s', async () => {
    const res = await call(token);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://desk.test/p');
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^pd_p=[A-Za-z0-9_-]{43};/);
    expect(cookie).not.toContain(token);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/Path=\/p(;|$)/);
    const sessionToken = /^pd_p=([^;]+)/.exec(cookie)![1]!;
    expect(state.deps.partnerSessions.rows.map((row) => row.tokenHash)).toEqual([hashToken(sessionToken)]);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('is not Secure on a plain http address', async () => {
    vi.resetModules();
    vi.doMock('@/server/runtime', () => ({ appUrl: () => 'http://localhost:3000', partnerAccessDeps: () => state.deps }));
    const { GET: plain } = await import('./route');
    const res = await plain(new Request(`http://localhost:3000/p/${token}`), { params: Promise.resolve({ token }) });
    expect(res.headers.get('set-cookie')).not.toMatch(/Secure/i);
    vi.doUnmock('@/server/runtime');
  });

  it('makes a second session for a second visit and changes nothing else: no event, no Deals read', async () => {
    const dealRead = vi.spyOn(state.deps.dealBooks, 'read');
    const dealApply = vi.spyOn(state.deps.dealBooks, 'apply');
    const partnerRead = vi.spyOn(state.deps.partnerBooks, 'read');
    state.deps.events.events.length = 0;
    const before = { ...state.deps.partnerLinks.rows[0]! };
    await call(token);
    await call(token);
    expect(state.deps.partnerSessions.rows).toHaveLength(2);
    expect(state.deps.events.events).toEqual([]);
    expect(dealRead).not.toHaveBeenCalled();
    expect(dealApply).not.toHaveBeenCalled();
    expect(partnerRead).not.toHaveBeenCalled();
    // Only the link's use is recorded.
    expect({ ...state.deps.partnerLinks.rows[0]!, lastUsedAt: null }).toEqual({ ...before, lastUsedAt: null });
  });

  it('sends an idle link to the expired note, setting no cookie', async () => {
    state.deps.clock = () => new Date(Date.parse(TEST_NOW) + 100 * 86_400_000).toISOString();
    const res = await call(token);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://desk.test/p?link=expired');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('sends an unknown, turned-off or malformed token to the invalid note, setting no cookie', async () => {
    await state.deps.partnerLinks.turnOffLink(linkId, TEST_NOW);
    for (const t of [token, newToken(), 'not-a-token', 'x'.repeat(43)]) {
      const res = await call(t);
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('https://desk.test/p?link=invalid');
      expect(res.headers.get('set-cookie')).toBeNull();
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    }
    expect(state.deps.partnerSessions.rows).toEqual([]);
  });
});

describe('the view’s own addresses', () => {
  // A word after /p with no page of its own falls into this route, which would read it as a sign-in token and send the
  // person to /p?link=invalid. Each kind's address is a static segment of its own, which Next.js matches first.
  const app = fileURLToPath(new URL('../../', import.meta.url));
  it.each(VIEW_KINDS.map((kind) => [kind, VIEW_PATHS[kind]]))('%s (%s) is a page of its own and never reaches the token route', (_kind, path) => {
    expect(existsSync(`${app}${path.slice(1)}/page.tsx`), path).toBe(true);
  });
});
