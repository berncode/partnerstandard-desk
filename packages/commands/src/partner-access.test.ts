import { describe, expect, it, vi } from 'vitest';
import type { PartnerBook } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { StoreFailure } from '@partner-desk/storage';
import type { Actor } from './actor';
import { DuplicateEntry, type PartnerLink } from './directory';
import { changeMap, startMap } from './maps';
import { emailHash, shareMap } from './map-links';
import {
  endStaleAccess, issuePartnerLink, newPartnerLinkId, PARTNER_LINK_IDLE_DAYS, partnerLinkState, readPartnerAccess, setPartnerAccess,
  turnOffPartnerAccess,
} from './partner-access';
import { changePartner, readPartners } from './partners';
import { hashToken, isToken } from './share-tokens';
import { makeTestDeps } from './testing';

const companyId = 'co_aaaaaaaaaa';
const NOW = '2026-11-27T09:30:00.000Z';
const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
  kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
});
const member = (role: 'viewer' | 'partnerManager', userId = 'u1'): Actor => ({
  kind: 'owner', userId, displayName: 'Vera', member: { personId: 'u_vera', role },
});
const daysAgo = (n: number) => new Date(Date.parse(NOW) - n * 86_400_000).toISOString();

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/** Litware (reseller type with a MAP, Lena and Ben), Fabrikam (a type with a MAP, Sara). Lena is on both MAPs by address. */
async function setup(userId = 'u1') {
  const deps = makeTestDeps({ companies: { [userId]: companyId } });
  deps.clock = () => NOW;
  const boss: Actor = { kind: 'owner', userId, displayName: 'Ruth' };
  await readPartners(deps, boss, { companyId });
  const add = async (entity: string, values: Record<string, unknown>) =>
    value(await changePartner(deps, boss, { companyId, change: { kind: 'add', entity, values } as never })).entityId!;
  const litware = await add('account', { company: 'Litware' });
  const fabrikam = await add('account', { company: 'Fabrikam' });
  const lena = await add('person', { accountId: litware, name: 'Lena Ortiz', role: 'seller', email: 'Lena.Ortiz@Example.com' });
  const ben = await add('person', { accountId: litware, name: 'Ben Kim', role: 'contact', email: 'ben.kim@example.com' });
  const sara = await add('person', { accountId: fabrikam, name: 'Sara Diaz', role: 'seller', email: 'sara.diaz@example.com' });
  const reseller = await add('partner', { accountId: litware, partnerType: 'reseller' });
  const fabPartner = await add('partner', { accountId: fabrikam, partnerType: 'reseller' });
  const mapOf = async (partnerId: string) => value(await startMap(deps, boss, { companyId, partnerId })).mapId;
  const litwareMap = await mapOf(reseller);
  const fabrikamMap = await mapOf(fabPartner);
  let named = 0;
  const onMap = async (mapId: string, side: 'partner' | 'us', email: string) =>
    value(await changeMap(deps, boss, { mapId, change: { kind: 'add', entity: 'person', values: { side, name: `Lena Ortiz ${++named}`, title: '', email, role: 'other' } } })).entityId!;
  const entry = (await deps.directory.partnerBook(companyId))!;
  const book = async (): Promise<PartnerBook> => {
    const read = await deps.partnerBooks.read({ fileId: entry.fileId });
    if (!read.ok) throw new Error('setup');
    return read.snapshot.value;
  };
  deps.events.events.length = 0;
  return { deps, boss, litware, fabrikam, lena, ben, sara, litwareMap, fabrikamMap, onMap, entry, book };
}
type World = Awaited<ReturnType<typeof setup>>;

const lenaInput = (w: World, access: unknown = ['registerDeals']) => ({ companyId, accountId: w.litware, personId: w.lena, access });
const live = (w: World, personId = w.lena) => w.deps.partnerLinks.liveFor('u1', personId);

describe('partnerLinkState', () => {
  const link = (over: Partial<PartnerLink>): PartnerLink => ({
    id: 'pl_1', ownerUserId: 'u1', companyId, accountId: 'a', personId: 'p', emailHash: 'h', access: ['registerDeals'],
    createdAt: daysAgo(200), issuedAt: daysAgo(200), lastUsedAt: null, turnedOffAt: null, ...over,
  });

  it('is off when turned off, before anything else', () => {
    expect(partnerLinkState(link({ turnedOffAt: daysAgo(1) }), NOW)).toBe('off');
    expect(partnerLinkState(link({ turnedOffAt: daysAgo(1), issuedAt: daysAgo(1), lastUsedAt: daysAgo(0) }), NOW)).toBe('off');
  });

  it('expires 90 days after the later of the last use and the last issue', () => {
    expect(PARTNER_LINK_IDLE_DAYS).toBe(90);
    expect(partnerLinkState(link({ issuedAt: daysAgo(91) }), NOW)).toBe('expired');
    expect(partnerLinkState(link({ issuedAt: daysAgo(100), lastUsedAt: daysAgo(10) }), NOW)).toBe('active');
    expect(partnerLinkState(link({ issuedAt: daysAgo(1), lastUsedAt: daysAgo(100) }), NOW)).toBe('active');
  });

  it('makes ids that are ids', () => {
    expect(newPartnerLinkId()).toMatch(/^pl_[0-9a-z]{16}$/);
  });
});

describe('readPartnerAccess', () => {
  it('answers no links before any is made, records nothing and does not read the Partners file', async () => {
    const w = await setup();
    const read = vi.spyOn(w.deps.partnerBooks, 'read');
    expect(value(await readPartnerAccess(w.deps, owner, { companyId, accountId: w.litware }))).toEqual({ links: [] });
    expect(read).not.toHaveBeenCalled();
    expect(w.deps.events.events).toEqual([]);
  });

  it('lists the live links of the account with their state, not those turned off', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w), personId: w.ben }));
    value(await turnOffPartnerAccess(w.deps, owner, { companyId, accountId: w.litware, personId: w.ben }));
    w.deps.events.events.length = 0;
    const { links } = value(await readPartnerAccess(w.deps, owner, { companyId, accountId: w.litware }));
    expect(links).toEqual([{
      personId: w.lena, linkId: expect.stringMatching(/^pl_/), access: ['registerDeals'], state: 'active', opens: true, issuedAt: NOW, lastUsedAt: null,
    }]);
    expect(JSON.stringify(links)).not.toContain('Hash');
    expect(w.deps.events.events).toEqual([]);
  });

  it('shows an idle link as expired, and as one that opens: asking at /p brings it back, nobody at the company acts (decision 15)', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.clock = () => daysAgo(-91);
    expect(value(await readPartnerAccess(w.deps, owner, { companyId, accountId: w.litware })).links[0]!).toMatchObject({ state: 'expired', opens: true });
  });

  it('says a link opens the person’s page only while the person is in People, of the account, with the address it went to', async () => {
    const opens = async (w: World) => Object.fromEntries(value(await readPartnerAccess(w.deps, owner, { companyId, accountId: w.litware })).links.map((l) => [l.personId, l.opens]));
    const handEdit = async (w: World, change: Record<string, unknown>) => {
      const out = await w.deps.partnerBooks.apply({ fileId: w.entry.fileId }, change as never, { now: NOW, actor: 'Hand' });
      if (!out.ok) throw new Error('edit');
    };
    const ready = async () => {
      const w = await setup();
      value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
      value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w), personId: w.ben }));
      return w;
    };
    const fine = await ready();
    expect(await opens(fine)).toEqual({ [fine.lena]: true, [fine.ben]: true });
    // Hand edits of the sheet, which no sweep saw: the link is still on, and still listed, but does not open.
    const email = await ready();
    await handEdit(email, { kind: 'update', entity: 'person', id: email.ben, patch: { email: 'ben.k@example.com' } });
    expect(await opens(email)).toEqual({ [email.lena]: true, [email.ben]: false });
    const gone = await ready();
    await handEdit(gone, { kind: 'delete', entity: 'person', id: gone.ben });
    expect(await opens(gone)).toEqual({ [gone.lena]: true, [gone.ben]: false });
    const moved = await ready();
    await handEdit(moved, { kind: 'update', entity: 'person', id: moved.ben, patch: { accountId: moved.fabrikam } });
    expect(await opens(moved)).toEqual({ [moved.lena]: true, [moved.ben]: false });
    // Idle opens: the person asks for a new link at /p and the same row comes back. With a hand edit as well, it does not.
    const idle = await ready();
    idle.deps.clock = () => daysAgo(-91);
    expect(await opens(idle)).toEqual({ [idle.lena]: true, [idle.ben]: true });
    await handEdit(idle, { kind: 'update', entity: 'person', id: idle.ben, patch: { email: 'ben.k@example.com' } });
    expect(await opens(idle)).toEqual({ [idle.lena]: true, [idle.ben]: false });
    // The case of an address changes nothing.
    const cased = await ready();
    await handEdit(cased, { kind: 'update', entity: 'person', id: cased.ben, patch: { email: 'Ben.Kim@Example.com' } });
    expect(await opens(cased)).toEqual({ [cased.lena]: true, [cased.ben]: true });
  });

  it('with a Partners file it cannot read, lists the links as before and says none opens', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.events.events.length = 0;
    vi.spyOn(w.deps.partnerBooks, 'read').mockResolvedValueOnce({ ok: false, error: 'unavailable', message: 'Google kept failing.' });
    expect(value(await readPartnerAccess(w.deps, owner, { companyId, accountId: w.litware })).links).toMatchObject([{ personId: w.lena, state: 'active', opens: false }]);
    vi.spyOn(w.deps.partnerBooks, 'read').mockRejectedValueOnce(new Error('thrown'));
    expect(value(await readPartnerAccess(w.deps, owner, { companyId, accountId: w.litware })).links).toMatchObject([{ personId: w.lena, opens: false }]);
    expect(w.deps.events.events).toEqual([]);
  });
});

describe('issuePartnerLink', () => {
  it('makes the link, keeps only hashes, makes the Deals file and records one event', async () => {
    const w = await setup();
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
    const result = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(isToken(result.token)).toBe(true);
    expect(result).toMatchObject({
      email: 'lena.ortiz@example.com', personName: 'Lena Ortiz',
      link: { personId: w.lena, access: ['registerDeals'], state: 'active', opens: true, issuedAt: NOW, lastUsedAt: null },
    });
    expect(w.deps.partnerLinks.rows).toEqual([{
      id: result.link.linkId, ownerUserId: 'u1', companyId, accountId: w.litware, personId: w.lena, emailHash: emailHash(' Lena.Ortiz@Example.com '),
      access: ['registerDeals'], createdAt: NOW, issuedAt: NOW, lastUsedAt: null, turnedOffAt: null, tokenHash: hashToken(result.token),
    }]);
    expect(JSON.stringify(w.deps.partnerLinks.rows)).not.toContain(result.token);
    expect(await w.deps.directory.dealBook(companyId)).not.toBeNull();
    expect(w.deps.events.events).toEqual([expect.objectContaining({
      command: 'partnerAccess.link', entityIds: [result.link.linkId, w.lena], fileId: w.entry.fileId,
    })]);
    expect(w.deps.events.events[0]).not.toHaveProperty('change');
    expect(JSON.stringify(w.deps.events.events)).not.toContain(result.token);
  });

  it('reissues the same link with a new token that replaces the one before, and sets the ticks', async () => {
    const w = await setup();
    const first = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.clock = () => daysAgo(-5);
    const second = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(second.link.linkId).toBe(first.link.linkId);
    expect(second.token).not.toBe(first.token);
    expect(await w.deps.partnerLinks.findByTokenHash(hashToken(first.token))).toBeNull();
    expect((await w.deps.partnerLinks.findByTokenHash(hashToken(second.token)))?.id).toBe(first.link.linkId);
    expect(second.link.issuedAt).toBe(daysAgo(-5));
    expect(w.deps.partnerLinks.rows).toHaveLength(1);
  });

  it('revives an idle link with a new token', async () => {
    const w = await setup();
    const first = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.clock = () => daysAgo(-200);
    const again = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(again.link).toMatchObject({ linkId: first.link.linkId, state: 'active' });
  });

  it('never writes to a turned-off link: giving access again makes a new row', async () => {
    const w = await setup();
    const first = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    value(await turnOffPartnerAccess(w.deps, owner, { companyId, accountId: w.litware, personId: w.lena }));
    const [off] = w.deps.partnerLinks.rows;
    w.deps.clock = () => daysAgo(-1);
    const again = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(again.link.linkId).not.toBe(first.link.linkId);
    const rows = w.deps.partnerLinks.rows;
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.id === first.link.linkId)).toEqual(off);
    expect(rows.find((r) => r.id === again.link.linkId)).toMatchObject({ turnedOffAt: null, tokenHash: hashToken(again.token) });
  });

  it('does not trust a turned-off row that a store hands back as live', async () => {
    const w = await setup();
    const first = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    value(await turnOffPartnerAccess(w.deps, owner, { companyId, accountId: w.litware, personId: w.lena }));
    const off = (await w.deps.partnerLinks.get(first.link.linkId))!;
    vi.spyOn(w.deps.partnerLinks, 'liveFor').mockResolvedValue(off);
    const reissue = vi.spyOn(w.deps.partnerLinks, 'reissue');
    const setAccess = vi.spyOn(w.deps.partnerLinks, 'setAccess');
    const again = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(again.link.linkId).not.toBe(first.link.linkId);
    expect(reissue).not.toHaveBeenCalled();
    expect(setAccess).not.toHaveBeenCalled();
    const set = await setPartnerAccess(w.deps, owner, lenaInput(w, []));
    expect(set).toMatchObject({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    expect(setAccess).not.toHaveBeenCalled();
  });

  it('turns off a link made for another address and makes a new one when the person’s address changed', async () => {
    const w = await setup();
    const first = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    value(await changePartner(w.deps, owner, {
      companyId, change: { kind: 'update', entity: 'person', id: w.lena, patch: { email: 'lena@litware.example' } } as never,
    }));
    const again = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(again.link.linkId).not.toBe(first.link.linkId);
    expect(again.email).toBe('lena@litware.example');
    expect((await w.deps.partnerLinks.get(first.link.linkId))?.turnedOffAt).toBe(NOW);
  });

  it('answers a second Send at the same moment by reissuing the row that won', async () => {
    const w = await setup();
    const winner = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    // The first look finds nothing (the other Send was not there yet); the create then loses.
    vi.spyOn(w.deps.partnerLinks, 'liveFor').mockResolvedValueOnce(null);
    const result = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(result.link.linkId).toBe(winner.link.linkId);
    expect(result.token).not.toBe(winner.token);
    expect(w.deps.partnerLinks.rows).toHaveLength(1);
  });

  it('answers not_found, hands out no token and records no event when Turn off wins the race', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.events.events.length = 0;
    vi.spyOn(w.deps.partnerLinks, 'reissue').mockResolvedValue(false);
    const result = await issuePartnerLink(w.deps, owner, lenaInput(w));
    expect(result).toMatchObject({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    expect(result).not.toHaveProperty('value');
    expect(w.deps.events.events).toEqual([]);
  });

  it('answers not_found and records no event when the row was turned off before the token or the ticks landed', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.events.events.length = 0;
    // A reissue writes the token only: the ticks of a link that exists are not its to change.
    const setAccess = vi.spyOn(w.deps.partnerLinks, 'setAccess').mockResolvedValue(false);
    vi.spyOn(w.deps.partnerLinks, 'reissue').mockResolvedValue(false);
    expect(await issuePartnerLink(w.deps, owner, lenaInput(w, ['registerDeals', 'sharedDeals']))).toMatchObject({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    expect(setAccess).not.toHaveBeenCalled();
    expect(await setPartnerAccess(w.deps, owner, lenaInput(w, []))).toMatchObject({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    expect(w.deps.events.events).toEqual([]);
  });

  describe('the Deals file cannot be made', () => {
    const noFile = (w: World) => vi.spyOn(w.deps.dealBooks, 'create').mockRejectedValue(new StoreFailure('quota', 'Your Drive is full.'));

    it('a new row is turned off again: no token goes out, no event, and the next Send makes a working row', async () => {
      const w = await setup();
      noFile(w);
      expect(await issuePartnerLink(w.deps, owner, lenaInput(w))).toMatchObject({ ok: false, error: 'quota' });
      expect(w.deps.partnerLinks.rows).toHaveLength(1);
      expect(w.deps.partnerLinks.rows[0]).toMatchObject({ personId: w.lena, turnedOffAt: NOW });
      expect(await live(w)).toBeNull();
      expect(w.deps.events.events).toEqual([]);
      vi.restoreAllMocks();
      const again = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
      expect(again.link.linkId).not.toBe(w.deps.partnerLinks.rows[0]!.id);
      expect((await live(w))?.id).toBe(again.link.linkId);
    });

    it('a link made for another address was turned off first, and the new row is turned off again', async () => {
      const w = await setup();
      const first = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['businessCase']), personId: w.ben }));
      const edit = await w.deps.partnerBooks.apply({ fileId: w.entry.fileId }, { kind: 'update', entity: 'person', id: w.ben, patch: { email: 'ben@litware.example' } } as never, { now: NOW, actor: 'Hand' });
      if (!edit.ok) throw new Error('edit');
      w.deps.events.events.length = 0;
      noFile(w);
      expect(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['registerDeals']), personId: w.ben })).toMatchObject({ ok: false, error: 'quota' });
      expect((await w.deps.partnerLinks.get(first.link.linkId))?.turnedOffAt).toBe(NOW);
      const made = w.deps.partnerLinks.rows.filter((r) => r.id !== first.link.linkId);
      expect(made).toEqual([expect.objectContaining({ personId: w.ben, access: ['registerDeals'], turnedOffAt: NOW })]);
      expect(await live(w, w.ben)).toBeNull();
      expect(w.deps.events.events).toEqual([]);
    });
  });

  it('refuses nothing ticked, no address, another account and an unknown person, and writes nothing', async () => {
    const w = await setup();
    expect(await issuePartnerLink(w.deps, owner, lenaInput(w, []))).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { access: COPY.ACCESS_TICK_ONE } });
    value(await changePartner(w.deps, owner, { companyId, change: { kind: 'update', entity: 'person', id: w.ben, patch: { email: null } } as never }));
    w.deps.events.events.length = 0;
    expect(await issuePartnerLink(w.deps, owner, { ...lenaInput(w), personId: w.ben })).toMatchObject({ ok: false, fieldErrors: { personId: COPY.ACCESS_NO_EMAIL } });
    expect(await issuePartnerLink(w.deps, owner, { ...lenaInput(w), personId: w.sara })).toMatchObject({ ok: false, fieldErrors: { personId: COPY.MAP_PERSON_GONE } });
    expect(await issuePartnerLink(w.deps, owner, { ...lenaInput(w), personId: 'e_gone' })).toMatchObject({ ok: false, fieldErrors: { personId: COPY.MAP_PERSON_GONE } });
    expect(w.deps.partnerLinks.rows).toEqual([]);
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
    expect(w.deps.events.events).toEqual([]);
  });

  it('passes on a Partners file that cannot be read, and makes nothing', async () => {
    const w = await setup();
    vi.spyOn(w.deps.partnerBooks, 'read').mockResolvedValue({ ok: false, error: 'file_not_found', message: 'gone' });
    expect(await issuePartnerLink(w.deps, owner, lenaInput(w))).toMatchObject({ ok: false, error: 'file_not_found', message: 'gone' });
    expect(w.deps.partnerLinks.rows).toEqual([]);
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
  });
});

describe('setPartnerAccess', () => {
  it('sets the ticks of the live link, none included, and records it', async () => {
    const w = await setup();
    const { link } = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.events.events.length = 0;
    expect(value(await setPartnerAccess(w.deps, owner, lenaInput(w, []))).link).toMatchObject({ linkId: link.linkId, access: [], opens: true });
    expect((await live(w))?.access).toEqual([]);
    expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'partnerAccess.set', entityIds: [link.linkId, w.lena] })]);
    expect(value(await setPartnerAccess(w.deps, owner, lenaInput(w))).link.access).toEqual(['registerDeals']);
  });

  it('says the person has no link yet, and writes nothing', async () => {
    const w = await setup();
    expect(await setPartnerAccess(w.deps, owner, lenaInput(w))).toMatchObject({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    expect(w.deps.partnerLinks.rows).toEqual([]);
    expect(w.deps.events.events).toEqual([]);
  });

  it('refuses a kind it does not know', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(await setPartnerAccess(w.deps, owner, lenaInput(w, ['maybe']))).toMatchObject({ ok: false, error: 'invalid' });
    expect((await live(w))?.access).toEqual(['registerDeals']);
  });

  it('takes every kind', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['sharedDeals', 'businessCase']), personId: w.ben }));
    expect((await live(w, w.ben))?.access).toEqual(['sharedDeals', 'businessCase']);
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(value(await setPartnerAccess(w.deps, owner, lenaInput(w, ['reviewSummaries', 'registerDeals']))).link.access)
      .toEqual(['registerDeals', 'reviewSummaries']);
    expect((await live(w))?.access).toEqual(['registerDeals', 'reviewSummaries']);
    const before = (await live(w))?.access;
    expect(await setPartnerAccess(w.deps, owner, lenaInput(w, ['businessCase', 'maybe']))).toMatchObject({ ok: false, error: 'invalid' });
    expect((await live(w))?.access).toEqual(before);
  });

  it('keeps the ticks of a link people already have', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['registerDeals']), personId: w.ben }));
    const { links } = value(await readPartnerAccess(w.deps, owner, { companyId, accountId: w.litware }));
    expect(links.find((item) => item.personId === w.ben)?.access).toEqual(['registerDeals']);
  });

  it('makes the Deals file only for Register deals', async () => {
    const w = await setup();
    const sponsor = value(await changePartner(w.deps, w.boss, {
      companyId, change: { kind: 'add', entity: 'person', values: { accountId: w.litware, name: 'Tom Weiss', role: 'sponsor', email: 'tom.weiss@example.com' } } as never,
    })).entityId!;
    value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['businessCase', 'reviewSummaries']), personId: sponsor }));
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
    const { link } = value(await issuePartnerLink(w.deps, owner, lenaInput(w, ['businessCase'])));
    value(await setPartnerAccess(w.deps, owner, lenaInput(w, ['businessCase', 'registerDeals'])));
    expect(link.access).toEqual(['businessCase']);
    expect(await w.deps.directory.dealBook(companyId)).not.toBeNull();
    const fresh = await setup('u2');
    value(await issuePartnerLink(fresh.deps, { ...owner, userId: 'u2' }, lenaInput(fresh, ['registerDeals'])));
    expect(await fresh.deps.directory.dealBook(companyId)).not.toBeNull();
  });

  describe('a link that exists keeps its stored ticks: Send link and Copy link only give it a new token', () => {
    const ALL = ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'];
    it('a stale tab: its Send carries four ticks, the row keeps the three it holds, and the answer says three', async () => {
      const w = await setup();
      // Tab A shows Ben with all four. In tab B, "See all shared deals" is unticked, which saves at once.
      const first = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben }));
      const three = ['registerDeals', 'businessCase', 'reviewSummaries'];
      value(await setPartnerAccess(w.deps, owner, { ...lenaInput(w, three), personId: w.ben }));
      w.deps.events.events.length = 0;
      // Tab A clicks Send link (or Copy link) with the four ticks it last saw.
      const out = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben }));
      expect((await live(w, w.ben))?.access).toEqual(three);
      expect(out.link).toMatchObject({ linkId: first.link.linkId, access: three });
      expect(isToken(out.token)).toBe(true);
      expect(out.token).not.toBe(first.token);
      expect(await w.deps.partnerLinks.findByTokenHash(hashToken(first.token))).toBeNull();
      expect((await w.deps.partnerLinks.findByTokenHash(hashToken(out.token)))?.id).toBe(first.link.linkId);
      expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'partnerAccess.link', entityIds: [first.link.linkId, w.ben] })]);
      expect(w.deps.events.events[0]).not.toHaveProperty('change');
    });
    it('takes no link id from the caller: a Send that names one is refused and changes nothing', async () => {
      const w = await setup();
      const first = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['registerDeals']), personId: w.ben }));
      w.deps.events.events.length = 0;
      expect(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben, seenLinkId: first.link.linkId }))
        .toMatchObject({ ok: false, error: 'invalid' });
      expect((await live(w, w.ben))?.access).toEqual(['registerDeals']);
      expect((await w.deps.partnerLinks.findByTokenHash(hashToken(first.token)))?.id).toBe(first.link.linkId);
      expect(w.deps.events.events).toEqual([]);
    });
    it('a Send from a panel opened before the link existed reissues it with the stored ticks and answers them', async () => {
      const w = await setup();
      const first = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['registerDeals']), personId: w.ben }));
      w.deps.events.events.length = 0;
      const stale = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben }));
      expect(stale.link).toMatchObject({ linkId: first.link.linkId, access: ['registerDeals'] });
      expect((await live(w, w.ben))?.access).toEqual(['registerDeals']);
      expect(isToken(stale.token)).toBe(true);
      expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'partnerAccess.link', entityIds: [first.link.linkId, w.ben] })]);
    });
    it('ticks on a link that exists change only through setPartnerAccess: Send never writes them', async () => {
      const w = await setup();
      value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['registerDeals']), personId: w.ben }));
      const setAccess = vi.spyOn(w.deps.partnerLinks, 'setAccess');
      const out = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben }));
      expect(out.link.access).toEqual(['registerDeals']);
      expect(setAccess).not.toHaveBeenCalled();
      value(await setPartnerAccess(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben }));
      expect((await live(w, w.ben))?.access).toEqual(ALL);
    });
    it('a create race keeps the winner’s ticks: the loser’s are ignored and no Deals file is made without Register deals', async () => {
      const w = await setup();
      const real = w.deps.partnerLinks.create.bind(w.deps.partnerLinks);
      vi.spyOn(w.deps.partnerLinks, 'create').mockImplementationOnce(async (row) => {
        await real({ ...row, id: 'pl_winner000000001', access: ['businessCase'], tokenHash: hashToken('winner') });
        throw new DuplicateEntry();
      });
      const out = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben }));
      expect(out.link).toMatchObject({ linkId: 'pl_winner000000001', access: ['businessCase'] });
      expect((await live(w, w.ben))?.access).toEqual(['businessCase']);
      expect(await w.deps.directory.dealBook(companyId)).toBeNull();
    });
    it('the Deals file follows the stored ticks when the link is kept', async () => {
      const w = await setup();
      value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['businessCase']), personId: w.ben }));
      expect(await w.deps.directory.dealBook(companyId)).toBeNull();
      value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben }));
      expect(await w.deps.directory.dealBook(companyId)).toBeNull();
      // Register deals stored, the Deals file gone: the next Send makes it again, before the token goes out.
      value(await setPartnerAccess(w.deps, owner, { ...lenaInput(w, ['registerDeals', 'businessCase']), personId: w.ben }));
      const gone = (await w.deps.directory.dealBook(companyId))!;
      await w.deps.directory.removeDealBook({ companyId, fileId: gone.fileId });
      value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['businessCase']), personId: w.ben }));
      expect(await w.deps.directory.dealBook(companyId)).not.toBeNull();
    });
    it('with no live link the ticks sent start the new row', async () => {
      const w = await setup();
      expect(value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ALL), personId: w.ben })).link.access).toEqual(ALL);
      expect((await live(w, w.ben))?.access).toEqual(ALL);
    });
    it('a live link made for another address ends, and the ticks sent start the new row', async () => {
      const w = await setup();
      const first = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['registerDeals']), personId: w.ben }));
      // A hand edit of the address that no sweep saw yet: the link is still on, but not for Ben's address now.
      const edit = await w.deps.partnerBooks.apply({ fileId: w.entry.fileId }, { kind: 'update', entity: 'person', id: w.ben, patch: { email: 'ben@litware.example' } } as never, { now: NOW, actor: 'Hand' });
      if (!edit.ok) throw new Error('edit');
      const out = value(await issuePartnerLink(w.deps, owner, { ...lenaInput(w, ['businessCase']), personId: w.ben }));
      expect(out.link.linkId).not.toBe(first.link.linkId);
      expect(out.link.access).toEqual(['businessCase']);
      expect((await w.deps.partnerLinks.get(first.link.linkId))?.turnedOffAt).toBe(NOW);
      expect((await live(w, w.ben))).toMatchObject({ id: out.link.linkId, access: ['businessCase'], emailHash: emailHash('ben@litware.example') });
    });
  });

  it('makes the Deals file again when it is gone from the directory', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w, ['registerDeals'])));
    const gone = (await w.deps.directory.dealBook(companyId))!;
    await w.deps.directory.removeDealBook({ companyId, fileId: gone.fileId });
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
    value(await setPartnerAccess(w.deps, owner, lenaInput(w)));
    expect(await w.deps.directory.dealBook(companyId)).not.toBeNull();
  });

  it('does not make a Deals file for an empty tick', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    const gone = (await w.deps.directory.dealBook(companyId))!;
    await w.deps.directory.removeDealBook({ companyId, fileId: gone.fileId });
    value(await setPartnerAccess(w.deps, owner, lenaInput(w, [])));
    expect(await w.deps.directory.dealBook(companyId)).toBeNull();
  });
});

describe('turnOffPartnerAccess', () => {
  const turnOff = (w: World, personId = w.lena) => turnOffPartnerAccess(w.deps, owner, { companyId, accountId: w.litware, personId });

  it('ends the link and the person’s partner-side plan links of this account’s MAPs, and no other', async () => {
    const w = await setup();
    const { link } = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    const address = 'lena.ortiz@example.com';
    const litwarePerson = await w.onMap(w.litwareMap, 'partner', address);
    const fabrikamPerson = await w.onMap(w.fabrikamMap, 'partner', address);
    const ourSide = await w.onMap(w.litwareMap, 'us', address);
    const planLink = async (mapId: string, personId: string) => value(await shareMap(w.deps, owner, { mapId, personId })).linkId;
    const theirs = await planLink(w.litwareMap, litwarePerson);
    const fabrikams = await planLink(w.fabrikamMap, fabrikamPerson);
    const ours = await planLink(w.litwareMap, ourSide);
    w.deps.events.events.length = 0;
    expect(value(await turnOff(w))).toEqual({ turnedOff: true, planLinks: 1 });
    expect(await live(w)).toBeNull();
    const state = (id: string) => w.deps.mapLinks.rows.find((l) => l.id === id)!.revokedAt;
    expect(state(theirs)).toBe(NOW);
    expect(state(fabrikams)).toBeNull();
    expect(state(ours)).toBeNull();
    expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'partnerAccess.turnOff', entityIds: [w.lena, link.linkId, w.litwareMap] })]);
    expect(value(await turnOff(w))).toEqual({ turnedOff: false, planLinks: 0 });
    expect(w.deps.events.events).toHaveLength(1);
  });

  it('ends plan links for someone with no personal link', async () => {
    const w = await setup();
    const benOnMap = await w.onMap(w.litwareMap, 'partner', 'ben.kim@example.com');
    await shareMap(w.deps, owner, { mapId: w.litwareMap, personId: benOnMap });
    expect(value(await turnOff(w, w.ben))).toEqual({ turnedOff: false, planLinks: 1 });
    expect(value(await turnOff(w, w.ben))).toEqual({ turnedOff: false, planLinks: 0 });
  });

  it('also ends plan links that went to the address before the person’s address changed', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    const old = await w.onMap(w.litwareMap, 'partner', 'lena.ortiz@example.com');
    await shareMap(w.deps, owner, { mapId: w.litwareMap, personId: old });
    // A hand edit of the sheet, which no sweep saw: through the store, as a change by a command would end the link at once.
    await w.deps.partnerBooks.apply({ fileId: w.entry.fileId }, { kind: 'update', entity: 'person', id: w.lena, patch: { email: 'lena@litware.example' } } as never, { now: NOW, actor: 'Ruth' });
    expect(value(await turnOff(w))).toEqual({ turnedOff: true, planLinks: 1 });
  });

  it('turns off the link of a person who is gone from People', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    // A hand edit of the sheet, which no sweep saw: through the store.
    await w.deps.partnerBooks.apply({ fileId: w.entry.fileId }, { kind: 'delete', entity: 'person', id: w.lena } as never, { now: NOW, actor: 'Ruth' });
    expect(value(await turnOff(w))).toEqual({ turnedOff: true, planLinks: 0 });
  });

  it('still ends the personal link when the Partners file cannot be read, passes the failure on and names what it turned off', async () => {
    const w = await setup();
    const { link } = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.events.events.length = 0;
    vi.spyOn(w.deps.partnerBooks, 'read').mockResolvedValue({ ok: false, error: 'file_not_found', message: 'gone' });
    expect(await turnOff(w)).toMatchObject({ ok: false, error: 'file_not_found', message: 'gone' });
    expect(await live(w)).toBeNull();
    expect(w.deps.events.events).toEqual([expect.objectContaining({ command: 'partnerAccess.turnOff', entityIds: [w.lena, link.linkId] })]);
  });

  it('changes nothing for a link of another account than the one passed in', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    w.deps.events.events.length = 0;
    expect(await turnOffPartnerAccess(w.deps, owner, { companyId, accountId: w.fabrikam, personId: w.lena }))
      .toMatchObject({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    expect(await live(w)).not.toBeNull();
    expect(w.deps.events.events).toEqual([]);
  });

  it('turns off the row it read, not a newer one made in between', async () => {
    const w = await setup();
    const first = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    const read = w.deps.partnerLinks.liveFor.bind(w.deps.partnerLinks);
    vi.spyOn(w.deps.partnerLinks, 'liveFor').mockImplementationOnce(async (...args) => {
      const seen = await read(...args);
      await w.deps.partnerLinks.turnOffLink(first.link.linkId, NOW);
      value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
      return seen;
    });
    expect(value(await turnOff(w))).toMatchObject({ turnedOff: false });
    expect(await live(w)).not.toBeNull();
  });
});

describe('endStaleAccess', () => {
  const sweep = async (w: World, change: (book: PartnerBook) => PartnerBook | void) => {
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    const book = structuredClone(await w.book());
    const changed = change(book) ?? book;
    const ended = await endStaleAccess(w.deps, 'u1', changed, []);
    return { ended, still: await live(w) };
  };

  it('ends the link of a person who is gone', async () => {
    const w = await setup();
    const { ended, still } = await sweep(w, (b) => { b.people = b.people.filter((p) => p.id !== w.lena); });
    expect([ended, still]).toEqual([1, null]);
  });

  it('keeps it when only the case of the address changed', async () => {
    const w = await setup();
    const { ended, still } = await sweep(w, (b) => { b.people.find((p) => p.id === w.lena)!.email = 'LENA.ORTIZ@example.com'; });
    expect(ended).toBe(0);
    expect(still).not.toBeNull();
  });

  it('ends it when the address is another, missing, or the person moved to another account', async () => {
    for (const change of [
      (b: PartnerBook, w: World) => { b.people.find((p) => p.id === w.lena)!.email = 'lena@litware.example'; },
      (b: PartnerBook, w: World) => { b.people.find((p) => p.id === w.lena)!.email = null; },
      (b: PartnerBook, w: World) => { b.people.find((p) => p.id === w.lena)!.accountId = w.fabrikam; },
    ]) {
      const w = await setup();
      const { ended, still } = await sweep(w, (b) => change(b, w));
      expect([ended, still]).toEqual([1, null]);
    }
  });

  describe('with a People row that cannot be read', () => {
    const unreadable = [{ tab: 'People', row: 2, message: 'Active seller must be "yes" or empty' }];

    it('leaves alone every link whose person is not in the readable rows', async () => {
      const w = await setup();
      value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
      const book = { ...(await w.book()), people: (await w.book()).people.filter((p) => p.id !== w.lena) };
      expect(await endStaleAccess(w.deps, 'u1', book, unreadable)).toBe(0);
      expect(await live(w)).not.toBeNull();
    });

    it('still ends the link of a person who is there with another address or in another account', async () => {
      for (const change of [
        (b: PartnerBook, w: World) => { b.people.find((p) => p.id === w.lena)!.email = 'lena@litware.example'; },
        (b: PartnerBook, w: World) => { b.people.find((p) => p.id === w.lena)!.accountId = w.fabrikam; },
      ]) {
        const w = await setup();
        value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
        const book = structuredClone(await w.book());
        change(book, w);
        expect(await endStaleAccess(w.deps, 'u1', book, unreadable)).toBe(1);
        expect(await live(w)).toBeNull();
      }
    });

    it('an unreadable row on another tab does not keep a missing person’s link', async () => {
      const w = await setup();
      value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
      const book = { ...(await w.book()), people: [] };
      expect(await endStaleAccess(w.deps, 'u1', book, [{ tab: 'Partners', row: 3, message: 'Step in Partners row 3' }])).toBe(1);
      expect(await live(w)).toBeNull();
    });
  });

  it('never turns off a link made after it listed its rows', async () => {
    const w = await setup();
    const first = value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    const list = w.deps.partnerLinks.liveForOwner.bind(w.deps.partnerLinks);
    vi.spyOn(w.deps.partnerLinks, 'liveForOwner').mockImplementationOnce(async (...args) => {
      const seen = await list(...args);
      // Another tab: Send turns the first link off and makes a second.
      await w.deps.partnerLinks.turnOffLink(first.link.linkId, NOW);
      value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
      return seen;
    });
    expect(await endStaleAccess(w.deps, 'u1', { ...(await w.book()), people: [] }, [])).toBe(0);
    expect(await live(w)).not.toBeNull();
  });

  it('leaves the plan links alone and another owner’s links', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    expect(await endStaleAccess(w.deps, 'u_other', { ...(await w.book()), people: [] }, [])).toBe(0);
    expect(await live(w)).not.toBeNull();
  });
});

describe('who may run them', () => {
  it('lets a viewer read and refuses the other three', async () => {
    const w = await setup();
    const viewer = member('viewer');
    expect(value(await readPartnerAccess(w.deps, viewer, { companyId, accountId: w.litware }))).toEqual({ links: [] });
    for (const run of [issuePartnerLink, setPartnerAccess]) expect(await run(w.deps, viewer, lenaInput(w))).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await turnOffPartnerAccess(w.deps, viewer, { companyId, accountId: w.litware, personId: w.lena })).toMatchObject({ ok: false, error: 'forbidden' });
    expect(w.deps.partnerLinks.rows).toEqual([]);
  });

  it('refuses an agent at every level all four', async () => {
    const w = await setup();
    value(await issuePartnerLink(w.deps, owner, lenaInput(w)));
    for (const level of ['read', 'change', 'propose'] as const) {
      const a = agent(level);
      expect(await readPartnerAccess(w.deps, a, { companyId, accountId: w.litware })).toMatchObject({ ok: false, error: 'forbidden' });
      expect(await issuePartnerLink(w.deps, a, lenaInput(w))).toMatchObject({ ok: false, error: 'forbidden' });
      expect(await setPartnerAccess(w.deps, a, lenaInput(w, []))).toMatchObject({ ok: false, error: 'forbidden' });
      expect(await turnOffPartnerAccess(w.deps, a, { companyId, accountId: w.litware, personId: w.lena })).toMatchObject({ ok: false, error: 'forbidden' });
    }
    expect((await live(w))?.access).toEqual(['registerDeals']);
  });

  it('refuses a company that is not the actor’s', async () => {
    const w = await setup();
    const other = { ...lenaInput(w), companyId: 'co_bbbbbbbbbb' };
    expect(await issuePartnerLink(w.deps, owner, other)).toMatchObject({ ok: false, error: 'forbidden' });
    expect(await readPartnerAccess(w.deps, owner, { companyId: 'co_bbbbbbbbbb', accountId: w.litware })).toMatchObject({ ok: false, error: 'forbidden' });
  });

  it('keys a partner manager’s link by the workspace key on a company server', async () => {
    const w = await setup('ws_aaaaaaaaaa');
    const manager = member('partnerManager', 'ws_aaaaaaaaaa');
    const result = value(await issuePartnerLink(w.deps, manager, lenaInput(w)));
    expect(w.deps.partnerLinks.rows[0]).toMatchObject({ id: result.link.linkId, ownerUserId: 'ws_aaaaaaaaaa' });
    expect(w.deps.events.events[0]).toMatchObject({ actorKind: 'owner' });
  });
});

describe('the package', () => {
  it('keeps the rule of who holds a link to itself: `holderOf` is not exported', async () => {
    expect(await import('./index')).not.toHaveProperty('holderOf');
  });
});
