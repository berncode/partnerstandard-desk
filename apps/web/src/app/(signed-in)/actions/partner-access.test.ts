import { changePartner, readPartners, type Actor } from '@partner-desk/commands';
import { makeTestDeps } from '@partner-desk/commands/testing';
import { COPY } from '@partner-desk/copy';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OwnerSession } from '@/server/runtime';

const COMPANY = 'co_aaaaaaaaaa';
type Sent = { to: { ownerUserId: string; companyId: string; accountId: string; personId: string; email: string }; token: string; sender: unknown };
const state = vi.hoisted(() => ({
  session: null as OwnerSession | null, deps: null as unknown as ReturnType<typeof makeTestDeps>, mail: false, sendOk: true, sendThrows: false,
  sent: [] as Sent[],
}));
vi.mock('@/server/runtime', () => ({
  currentOwner: async () => state.session,
  depsFor: () => state.deps,
  companyFor: async () => ({ companyId: COMPANY, name: 'Halden' }),
  actorFor: (session: OwnerSession): Actor => ({ kind: 'owner', userId: session.owner.userId, displayName: session.owner.displayName }),
  partnerLinkFor: (token: string) => `https://desk.test/p/${token}`,
  mailConfigured: () => state.mail,
  sendPartnerLink: async (to: Sent['to'], token: string, sender: unknown) => {
    state.sent.push({ to, token, sender });
    if (state.sendThrows) throw new Error('boom');
    return state.sendOk;
  },
}));

const { partnerAccessCopy, partnerAccessRead, partnerAccessSend, partnerAccessSet, partnerAccessTurnOff } = await import('./partner-access');

const anna: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const session: OwnerSession = { owner: { userId: 'u_anna', displayName: 'Anna' }, email: 'anna@example.test', storage: 'memory', personId: 'u_anna', member: null };

async function litware() {
  const send = (change: unknown) => changePartner(state.deps, anna, { companyId: COMPANY, change });
  const account = await send({ kind: 'add', entity: 'account', values: { company: 'Litware' } });
  const lena = await send({ kind: 'add', entity: 'person', values: { accountId: account.ok && account.value.entityId, name: 'Lena Ortiz', role: 'seller', email: 'lena.ortiz@example.com' } });
  const ben = await send({ kind: 'add', entity: 'person', values: { accountId: account.ok && account.value.entityId, name: 'Ben Kim', role: 'contact' } });
  if (!account.ok || !lena.ok || !ben.ok || !account.value.entityId || !lena.value.entityId || !ben.value.entityId) throw new Error('setup');
  return { accountId: account.value.entityId, lena: lena.value.entityId, ben: ben.value.entityId };
}

beforeEach(async () => {
  state.session = session;
  state.mail = false;
  state.sendOk = true;
  state.sendThrows = false;
  state.sent = [];
  state.deps = makeTestDeps({ companies: { u_anna: COMPANY } });
  await readPartners(state.deps, anna, { companyId: COMPANY });
});

describe('partnerAccessRead', () => {
  it('answers signed out, and the links with whether email is set up', async () => {
    const w = await litware();
    expect(await partnerAccessRead({ accountId: w.accountId })).toMatchObject({ ok: true, links: [], mailConfigured: false });
    state.mail = true;
    await partnerAccessCopy({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] });
    const read = await partnerAccessRead({ accountId: w.accountId });
    expect(read).toMatchObject({ ok: true, mailConfigured: true, links: [{ personId: w.lena, access: ['registerDeals'], state: 'active' }] });
    state.session = null;
    expect(await partnerAccessRead({ accountId: w.accountId })).toMatchObject({ ok: false, error: 'auth' });
  });
});

describe('partnerAccessCopy', () => {
  it('makes a link and answers its address once, sending nothing', async () => {
    const w = await litware();
    const out = await partnerAccessCopy({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] });
    if (!out.ok) throw new Error(out.message);
    expect(out.url).toMatch(/^https:\/\/desk\.test\/p\/.+/);
    expect(out.link).toMatchObject({ personId: w.lena, access: ['registerDeals'], state: 'active' });
    expect(JSON.stringify(out.link)).not.toContain(out.url.split('/p/')[1]);
    expect(state.sent).toEqual([]);
  });

  it('says why when no tick, no email or no person', async () => {
    const w = await litware();
    expect(await partnerAccessCopy({ accountId: w.accountId, personId: w.lena, access: [] })).toMatchObject({ ok: false, message: COPY.ACCESS_TICK_ONE });
    expect(await partnerAccessCopy({ accountId: w.accountId, personId: w.ben, access: ['registerDeals'] })).toMatchObject({ ok: false, message: COPY.ACCESS_NO_EMAIL });
  });
});

describe('Send link and Copy link: a link that exists keeps its ticks', () => {
  it('take no link id: an input that names one is refused, and nothing is made or sent', async () => {
    const w = await litware();
    state.mail = true;
    for (const action of [partnerAccessCopy, partnerAccessSend]) {
      expect(await action({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'], seenLinkId: 'pl_seen' })).toMatchObject({ ok: false, error: 'invalid' });
    }
    expect(state.deps.partnerLinks.rows).toEqual([]);
    expect(state.sent).toEqual([]);
  });

  it('a Copy with other ticks than the stored ones answers the stored ticks', async () => {
    const w = await litware();
    await partnerAccessCopy({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] });
    const again = await partnerAccessCopy({ accountId: w.accountId, personId: w.lena, access: ['registerDeals', 'sharedDeals'] });
    expect(again).toMatchObject({ ok: true, link: { access: ['registerDeals'] } });
    expect(await partnerAccessRead({ accountId: w.accountId })).toMatchObject({ ok: true, links: [{ personId: w.lena, access: ['registerDeals'] }] });
  });
});

describe('partnerAccessSend', () => {
  it('without email set up answers ACCESS_NO_MAIL and makes no link', async () => {
    const w = await litware();
    expect(await partnerAccessSend({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] })).toMatchObject({ ok: false, message: COPY.ACCESS_NO_MAIL });
    expect(state.sent).toEqual([]);
    expect(await partnerAccessRead({ accountId: w.accountId })).toMatchObject({ ok: true, links: [] });
  });

  it('sends the email to the People address with the token and the sender, and says where it went', async () => {
    state.mail = true;
    const w = await litware();
    const out = await partnerAccessSend({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] });
    expect(out).toMatchObject({ ok: true, message: COPY.MAP_LINK_SENT_TO('lena.ortiz@example.com'), link: { personId: w.lena } });
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0]).toMatchObject({
      to: { ownerUserId: 'u_anna', companyId: COMPANY, accountId: w.accountId, personId: w.lena, email: 'lena.ortiz@example.com' },
      sender: { name: 'Anna', email: 'anna@example.test' },
    });
    expect(state.sent[0]?.token).toBeTruthy();
    expect(JSON.stringify(out)).not.toContain(state.sent[0]!.token);
  });

  it('answers MAP_LINK_NOT_SENT when the email fails or throws, and the link still exists', async () => {
    state.mail = true;
    const w = await litware();
    state.sendOk = false;
    expect(await partnerAccessSend({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] })).toMatchObject({ ok: false, message: COPY.MAP_LINK_NOT_SENT });
    state.sendThrows = true;
    expect(await partnerAccessSend({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] })).toMatchObject({ ok: false, message: COPY.MAP_LINK_NOT_SENT });
    expect(await partnerAccessRead({ accountId: w.accountId })).toMatchObject({ ok: true, links: [{ personId: w.lena, state: 'active' }] });
  });
});

describe('partnerAccessSend: the log', () => {
  it('logs one line with ids only when the mailer throws', async () => {
    state.mail = true;
    state.sendThrows = true;
    const w = await litware();
    const log = vi.spyOn(state.deps, 'log');
    await partnerAccessSend({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] });
    expect(log).toHaveBeenCalledTimes(1);
    const line = JSON.stringify(log.mock.calls[0]);
    expect(line).toContain(w.lena);
    expect(line).not.toContain('lena.ortiz@example.com');
    expect(line).not.toContain(state.sent[0]!.token);
  });
});

describe('partnerAccessSet and partnerAccessTurnOff', () => {
  it('sets the ticks of a live link, and says there is no link when none', async () => {
    const w = await litware();
    expect(await partnerAccessSet({ accountId: w.accountId, personId: w.lena, access: [] })).toMatchObject({ ok: false, message: COPY.ACCESS_NO_LINK });
    await partnerAccessCopy({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] });
    expect(await partnerAccessSet({ accountId: w.accountId, personId: w.lena, access: [] })).toMatchObject({ ok: true, link: { personId: w.lena, access: [] } });
  });

  it('turns off the link, counting the plan links, and leaves the person with no link', async () => {
    const w = await litware();
    await partnerAccessCopy({ accountId: w.accountId, personId: w.lena, access: ['registerDeals'] });
    expect(await partnerAccessTurnOff({ accountId: w.accountId, personId: w.lena })).toEqual({ ok: true, message: COPY.ACCESS_TURNED_OFF(0) });
    expect(await partnerAccessRead({ accountId: w.accountId })).toMatchObject({ ok: true, links: [] });
  });
});
