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
  person: { kind: 'none' } as Record<string, unknown>,
  submit: vi.fn(),
  nextStep: vi.fn(),
  withdraw: vi.fn(),
  sendIn: vi.fn(),
  after: [] as Array<() => unknown>,
  logged: [] as unknown[],
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(state.forwarded ? { 'x-forwarded-for': state.forwarded } : {}),
  cookies: async () => ({ get: (name: string) => (name === 'pd_p' && state.cookie ? { name, value: state.cookie } : undefined), delete: (arg: unknown) => { state.deleted.push(arg); } }),
}));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { state.redirected = to; throw new Error('NEXT_REDIRECT'); } }));
vi.mock('next/server', () => ({ after: (work: () => unknown) => { state.after.push(work); } }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()), submitRegistration: state.submit, changeNextStepInView: state.nextStep,
  withdrawRegistration: state.withdraw,
}));
vi.mock('@/server/runtime', () => ({
  currentPartnerPerson: async () => state.person,
  sendRegistrationIn: state.sendIn,
  partnerAccessDeps: () => ({ ...state.deps, log: (type: string, ids: unknown) => { state.logged.push([type, ids]); } }),
  partnerRelinkDeps: () => ({
    ...state.deps, mail: { sendLink: async (to: { email: string }, token: string) => { state.mail.push({ email: to.email, token }); } },
    defer: (work: () => Promise<void>) => { state.pending.push(work); },
    // Lena is in People at the address her link was made for.
    partnerBooksOf: async () => ({
      read: async () => ({ ok: true, snapshot: { value: { people: [{ id: 'e_lena01', accountId: 'a_lit001', email: 'lena@example.com' }] }, issues: [] } }),
    }),
  }),
}));

const { changeNextStep, leavePartnerPage, registerDeal, requestPartnerLink, withdrawMyRegistration } = await import('./actions');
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
  state.person = { kind: 'none' };
  state.submit.mockReset();
  state.nextStep.mockReset();
  state.withdraw.mockReset();
  state.sendIn.mockReset();
  state.after = [];
  state.logged = [];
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

describe('registerDeal', () => {
  const lena = { kind: 'partnerPerson', userId: 'u1', linkId: 'pl_lena000000000001', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', access: ['registerDeals'], name: 'Lena Ortiz' };
  const input = { partnerId: 'p_res001', customer: 'Northwind', customerWebsite: 'northwind.example', workDone: 'Calls.' };
  const row = { id: 'dr_aaaaaa', customer: 'Northwind' };
  const activeLena = async () => {
    const token = await link({ id: 'pl_lena000000000001', email: 'lena@example.com', person: 'e_lena01' });
    const session = await openPartnerLink(state.deps, token);
    if (session.kind !== 'session') throw new Error('setup');
    state.cookie = session.sessionToken;
    state.person = { kind: 'active', actor: lena, deps: { marker: 'owner deps' }, ourName: 'Contoso', ownerName: 'Anna', sessionToken: session.sessionToken };
    return session.sessionToken;
  };

  it('runs the command with the session’s actor and deps and the first x-forwarded-for address, and answers the registration', async () => {
    await activeLena();
    state.forwarded = '203.0.113.7, 10.0.0.1';
    state.submit.mockResolvedValue({ ok: true, value: { registration: row } });
    expect(await registerDeal(input)).toEqual({ ok: true, registration: row });
    expect(state.submit).toHaveBeenCalledWith({ marker: 'owner deps' }, lena, input, { ip: '203.0.113.7' });
  });

  it('takes no company, account or person from its input: the input goes to the command whole, which refuses what it does not know', async () => {
    await activeLena();
    const smuggled = { ...input, companyId: 'co_other', registeredById: 'e_sara01' };
    state.submit.mockResolvedValue({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS });
    await registerDeal(smuggled);
    expect(state.submit).toHaveBeenCalledWith(expect.anything(), lena, smuggled, expect.anything());
    expect(state.submit.mock.calls[0]![1]).toBe(lena);
  });

  it('sends the incoming email after the answer, with the owner of the session, the company and the registration', async () => {
    await activeLena();
    state.submit.mockResolvedValue({ ok: true, value: { registration: row } });
    await registerDeal(input);
    expect(state.sendIn).not.toHaveBeenCalled();
    expect(state.after).toHaveLength(1);
    state.sendIn.mockResolvedValue(1);
    await state.after[0]!();
    expect(state.sendIn).toHaveBeenCalledWith({ ownerUserId: 'u1', companyId: COMPANY, registrationId: 'dr_aaaaaa' });
  });

  it('a send that throws never fails the registration, and the log holds ids only', async () => {
    await activeLena();
    state.submit.mockResolvedValue({ ok: true, value: { registration: row } });
    state.sendIn.mockRejectedValue(new Error('boom for Northwind'));
    expect(await registerDeal(input)).toEqual({ ok: true, registration: row });
    await expect(Promise.resolve(state.after[0]!())).resolves.not.toThrow();
    expect(JSON.stringify(state.logged)).toContain('dr_aaaaaa');
    expect(JSON.stringify(state.logged)).not.toContain('Northwind');
  });

  it('sends nothing when the registration was refused', async () => {
    await activeLena();
    state.submit.mockResolvedValue({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { customer: 'Customer is required' } });
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { customer: 'Customer is required' } });
    expect(state.after).toEqual([]);
  });

  it('answers a conflict as it is', async () => {
    await activeLena();
    state.submit.mockResolvedValue({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
  });

  it('any other refusal answers the unavailable text, never the owner’s storage words, and keeps the session', async () => {
    const token = await activeLena();
    for (const error of ['auth_expired', 'file_not_found', 'not_found', 'rate_limited', 'unavailable']) {
      state.submit.mockResolvedValue({ ok: false, error, message: 'Google says anna@owner.example is revoked' });
      expect(await registerDeal(input)).toEqual({ ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE });
    }
    expect(state.deps.partnerSessions.rows.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
    expect(state.deleted).toEqual([]);
  });

  it('forbidden ends the session and the cookie and answers that the access was turned off', async () => {
    await activeLena();
    state.submit.mockResolvedValue({ ok: false, error: 'forbidden', message: 'x' });
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deps.partnerSessions.rows).toEqual([]);
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
    expect(state.after).toEqual([]);
  });

  it('unticked between the action’s check and the command’s: the link is still on, so nothing is shared and the session stays', async () => {
    const token = await activeLena();
    state.submit.mockImplementation(async () => {
      await state.deps.partnerLinks.setAccess(lena.linkId, []);
      return { ok: false, error: 'forbidden', message: 'x' };
    });
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED });
    expect(state.deps.partnerSessions.rows.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
    expect(state.deleted).toEqual([]);
    expect(state.after).toEqual([]);
  });

  it('turned off between the action’s check and the command’s: the session and the cookie end', async () => {
    await activeLena();
    state.submit.mockImplementation(async () => {
      await state.deps.partnerLinks.turnOff('u1', 'e_lena01', TEST_NOW);
      return { ok: false, error: 'forbidden', message: 'x' };
    });
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deps.partnerSessions.rows).toEqual([]);
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
  });

  it('unticking Register deals while the page is open is not Turn off: it says nothing is shared, calls no command and ends nothing', async () => {
    const token = await activeLena();
    state.person = { ...state.person, actor: { ...lena, access: [] } };
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED });
    expect(state.submit).not.toHaveBeenCalled();
    expect(state.deps.partnerSessions.rows.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
    expect(state.deleted).toEqual([]);
  });

  it('without a session it answers forbidden and calls nothing', async () => {
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'session_ended', message: COPY.PARTNER_SESSION_ENDED });
    expect(state.deleted).toEqual([]);
    state.person = { kind: 'off' };
    expect(await registerDeal(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
    expect(state.submit).not.toHaveBeenCalled();
  });
});

describe('changeNextStep', () => {
  const lena = {
    kind: 'partnerPerson', userId: 'u1', linkId: 'pl_lena000000000001', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', access: ['sharedDeals'], name: 'Lena Ortiz',
  };
  const input = { dealId: 'd_aaaaaa', nextStep: 'Call on Monday', expectedNextStep: 'Demo on Friday' };
  const activeLena = async (access: readonly string[] = ['sharedDeals']) => {
    const token = await link({ id: 'pl_lena000000000001', email: 'lena@example.com', person: 'e_lena01' });
    const session = await openPartnerLink(state.deps, token);
    if (session.kind !== 'session') throw new Error('setup');
    state.cookie = session.sessionToken;
    state.person = { kind: 'active', actor: { ...lena, access }, deps: { marker: 'owner deps' }, ourName: 'Contoso', ownerName: 'Anna', sessionToken: session.sessionToken };
    return session.sessionToken;
  };

  it('runs the command with the session’s actor and deps, the input whole and the first x-forwarded-for address, and answers the stored text', async () => {
    await activeLena();
    state.forwarded = '203.0.113.7, 10.0.0.1';
    state.nextStep.mockResolvedValue({ ok: true, value: { nextStep: 'Call on Monday' } });
    expect(await changeNextStep(input)).toEqual({ ok: true, nextStep: 'Call on Monday' });
    expect(state.nextStep).toHaveBeenCalledWith({ marker: 'owner deps' }, { ...lena, access: ['sharedDeals'] }, input, { ip: '203.0.113.7' });
    const smuggled = { ...input, companyId: 'co_other', partnerOwnerId: 'e_benk01' };
    await changeNextStep(smuggled);
    expect(state.nextStep.mock.calls[1]![2]).toBe(smuggled);
  });

  it('either deal tick lets it through; without both it says nothing is shared, calls no command and keeps the session', async () => {
    const token = await activeLena(['registerDeals']);
    state.nextStep.mockResolvedValue({ ok: true, value: { nextStep: 'Call on Monday' } });
    expect((await changeNextStep(input)).ok).toBe(true);
    state.nextStep.mockReset();
    // The company unticks while the page is open: not Turn off (decision 5), so the person stays signed in.
    for (const access of [[], ['businessCase', 'reviewSummaries']]) {
      state.person = { ...state.person, actor: { ...lena, access } };
      expect(await changeNextStep(input)).toEqual({ ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED });
    }
    expect(state.nextStep).not.toHaveBeenCalled();
    expect(state.deps.partnerSessions.rows.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
    expect(state.deleted).toEqual([]);
  });

  it('without a session it says so; an off link answers forbidden and deletes the cookie; neither calls the command', async () => {
    expect(await changeNextStep(input)).toEqual({ ok: false, error: 'session_ended', message: COPY.PARTNER_SESSION_ENDED });
    expect(state.deleted).toEqual([]);
    state.person = { kind: 'off' };
    expect(await changeNextStep(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
    expect(state.nextStep).not.toHaveBeenCalled();
  });

  it('the command’s forbidden ends the session and the cookie and answers that the access was turned off', async () => {
    await activeLena();
    state.nextStep.mockResolvedValue({ ok: false, error: 'forbidden', message: 'x' });
    expect(await changeNextStep(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deps.partnerSessions.rows).toEqual([]);
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
  });

  it('both deal ticks taken off between the action’s check and the command’s: the link is still on, so nothing is shared and the session stays', async () => {
    for (const access of [[], ['businessCase', 'reviewSummaries']] as const) {
      state.deps = makeTestDeps({ companies: { u1: COMPANY } });
      state.deps.directory.books.set(COMPANY, { fileId: 'f_partners', ownerUserId: 'u1' });
      state.deleted = [];
      const token = await activeLena();
      state.nextStep.mockImplementation(async () => {
        await state.deps.partnerLinks.setAccess(lena.linkId, access);
        return { ok: false, error: 'forbidden', message: 'x' };
      });
      expect(await changeNextStep(input), access.join()).toEqual({ ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED });
      expect(state.deps.partnerSessions.rows.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
      expect(state.deleted).toEqual([]);
    }
  });

  it('turned off between the action’s check and the command’s: the session and the cookie end', async () => {
    await activeLena();
    state.nextStep.mockImplementation(async () => {
      await state.deps.partnerLinks.turnOff('u1', 'e_lena01', TEST_NOW);
      return { ok: false, error: 'forbidden', message: 'x' };
    });
    expect(await changeNextStep(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deps.partnerSessions.rows).toEqual([]);
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
  });

  it('passes on invalid, conflict and not_found with the message and the field errors', async () => {
    await activeLena();
    const answers = [
      { ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { nextStep: COPY.DEAL_TOO_LONG(300) } },
      { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_YOURS },
      { ok: false, error: 'conflict', message: COPY.PARTNER_NEXT_STEP_CHANGED },
      { ok: false, error: 'not_found', message: COPY.PARTNER_DEAL_GONE },
    ];
    for (const answer of answers) {
      state.nextStep.mockResolvedValue(answer);
      expect(await changeNextStep(input)).toEqual(answer);
    }
    expect(state.deleted).toEqual([]);
  });

  it('any other refusal answers that saving doesn’t work right now, never the owner’s storage words, and keeps the session', async () => {
    const token = await activeLena();
    for (const error of ['auth_expired', 'file_not_found', 'rate_limited', 'unavailable', 'auth']) {
      state.nextStep.mockResolvedValue({ ok: false, error, message: 'Google says anna@owner.example is revoked' });
      expect(await changeNextStep(input)).toEqual({ ok: false, error: 'unavailable', message: COPY.PARTNER_NEXT_STEP_UNAVAILABLE });
    }
    expect(state.deps.partnerSessions.rows.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
    expect(state.deleted).toEqual([]);
  });
});

describe('withdrawMyRegistration', () => {
  const lena = {
    kind: 'partnerPerson', userId: 'u1', linkId: 'pl_lena000000000001', companyId: COMPANY, accountId: 'a_lit001', personId: 'e_lena01', access: ['registerDeals'], name: 'Lena Ortiz',
  };
  const input = { id: 'dr_aaaaaa', expectedUpdatedAt: '2026-11-27T09:30:00.000Z' };
  const activeLena = async (access: readonly string[] = ['registerDeals']) => {
    const token = await link({ id: 'pl_lena000000000001', email: 'lena@example.com', person: 'e_lena01' });
    const session = await openPartnerLink(state.deps, token);
    if (session.kind !== 'session') throw new Error('setup');
    state.cookie = session.sessionToken;
    state.person = { kind: 'active', actor: { ...lena, access }, deps: { marker: 'owner deps' }, ourName: 'Contoso', ownerName: 'Anna', sessionToken: session.sessionToken };
    return session.sessionToken;
  };

  it('runs the command with the session’s actor and deps and the input whole', async () => {
    await activeLena();
    state.withdraw.mockResolvedValue({ ok: true, value: null });
    expect(await withdrawMyRegistration(input)).toEqual({ ok: true });
    expect(state.withdraw).toHaveBeenCalledWith({ marker: 'owner deps' }, { ...lena, access: ['registerDeals'] }, input);
  });

  it('without Register deals it says nothing is shared, calls no command and keeps the session', async () => {
    const token = await activeLena(['sharedDeals']);
    expect(await withdrawMyRegistration(input)).toEqual({ ok: false, error: 'nothing_shared', message: COPY.PARTNER_NOTHING_SHARED });
    expect(state.withdraw).not.toHaveBeenCalled();
    expect(state.deps.partnerSessions.rows.map((r) => r.tokenHash)).toEqual([hashToken(token)]);
  });

  it('without a session it says so; an off link answers forbidden and deletes the cookie; neither calls the command', async () => {
    expect(await withdrawMyRegistration(input)).toEqual({ ok: false, error: 'session_ended', message: COPY.PARTNER_SESSION_ENDED });
    state.person = { kind: 'off' };
    expect(await withdrawMyRegistration(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
    expect(state.withdraw).not.toHaveBeenCalled();
  });

  it('the command’s forbidden ends the session and the cookie', async () => {
    await activeLena();
    state.withdraw.mockResolvedValue({ ok: false, error: 'forbidden', message: 'x' });
    expect(await withdrawMyRegistration(input)).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.deps.partnerSessions.rows).toEqual([]);
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
  });

  it('passes on invalid, conflict and not_found with the message; anything else says withdrawing does not work now', async () => {
    await activeLena();
    for (const error of ['invalid', 'conflict', 'not_found'] as const) {
      state.withdraw.mockResolvedValue({ ok: false, error, message: COPY.REGISTRATION_ANSWERED });
      expect(await withdrawMyRegistration(input)).toEqual({ ok: false, error, message: COPY.REGISTRATION_ANSWERED });
    }
    state.withdraw.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Drive said no' });
    expect(await withdrawMyRegistration(input)).toEqual({ ok: false, error: 'unavailable', message: COPY.MY_REGISTRATION_WITHDRAW_UNAVAILABLE });
  });
});
