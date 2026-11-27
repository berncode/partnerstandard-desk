// For the personal links of people at partner companies and their sessions: ids, access codes and hashes only.
import { describe, expect, it } from 'vitest';
import { DuplicateEntry, type PartnerLink, type PartnerLinks, type PartnerSessions } from './directory';

const T0 = '2026-11-27T09:30:00.000Z';
type NewLink = Omit<PartnerLink, 'lastUsedAt' | 'turnedOffAt'> & { tokenHash: string };
const link = (overrides: Partial<NewLink> = {}): NewLink => ({
  id: 'pl_0000000000000001', ownerUserId: 'u_anna', companyId: 'co_test000001', accountId: 'a_lit001', personId: 'e_lena01',
  emailHash: 'email-lena', access: ['registerDeals'], tokenHash: 'hash-1', createdAt: T0, issuedAt: T0, ...overrides,
});
const session = (id: string, linkId: string, expiresAt = '2026-12-27T09:30:00.000Z') => ({ id, linkId, tokenHash: `token-${id}`, expiresAt });
const ids = (list: PartnerLink[]): string[] => list.map((l) => l.id);

/** Every PartnerLinks and PartnerSessions pair (one database) must pass this suite. */
export function describePartnerAccessContract(name: string, make: () => Promise<{ links: PartnerLinks; sessions: PartnerSessions }>) {
  describe(`PartnerLinks and PartnerSessions contract: ${name}`, () => {
    it('adds a link and finds it by id and token hash, without returning the token hash', async () => {
      const { links } = await make();
      await links.create(link());
      const stored = {
        id: 'pl_0000000000000001', ownerUserId: 'u_anna', companyId: 'co_test000001', accountId: 'a_lit001', personId: 'e_lena01',
        emailHash: 'email-lena', access: ['registerDeals'], createdAt: T0, issuedAt: T0, lastUsedAt: null, turnedOffAt: null,
      };
      expect(await links.get('pl_0000000000000001')).toEqual(stored);
      expect(await links.findByTokenHash('hash-1')).toEqual(stored);
      expect(await links.get('pl_missing')).toBeNull();
      expect(await links.findByTokenHash('nope')).toBeNull();
    });

    it('refuses a second live link for one person, until the first is turned off, and a taken token hash', async () => {
      const { links } = await make();
      await links.create(link());
      await expect(links.create(link({ id: 'pl_2', tokenHash: 'h2' }))).rejects.toBeInstanceOf(DuplicateEntry);
      await expect(links.create(link({ id: 'pl_3', personId: 'e_benk01' }))).rejects.toBeInstanceOf(DuplicateEntry);
      await links.turnOff('u_anna', 'e_lena01', T0);
      await links.create(link({ id: 'pl_2', tokenHash: 'h2' }));
      expect((await links.liveFor('u_anna', 'e_lena01'))?.id).toBe('pl_2');
      await links.create(link({ id: 'pl_4', tokenHash: 'h4', ownerUserId: 'u_bert' }));
      expect((await links.liveFor('u_bert', 'e_lena01'))?.id).toBe('pl_4');
    });

    it('finds the live links of a person, a company, an owner and an address hash, oldest first', async () => {
      const { links } = await make();
      await links.create(link({ id: 'pl_b', tokenHash: 'hb', personId: 'e_benk01', emailHash: 'email-ben', createdAt: '2026-11-27T11:00:00.000Z' }));
      await links.create(link({ id: 'pl_a', tokenHash: 'ha', createdAt: '2026-11-27T08:00:00.000Z' }));
      await links.create(link({ id: 'pl_f', tokenHash: 'hf', personId: 'e_sara01', accountId: 'a_fab001', emailHash: 'email-sara' }));
      await links.create(link({ id: 'pl_off', tokenHash: 'hoff', personId: 'e_off001' }));
      await links.create(link({ id: 'pl_x', tokenHash: 'hx', ownerUserId: 'u_bert', createdAt: '2026-11-27T10:00:00.000Z' }));
      await links.turnOff('u_anna', 'e_off001', T0);
      expect((await links.liveFor('u_anna', 'e_benk01'))?.id).toBe('pl_b');
      expect(await links.liveFor('u_anna', 'e_off001')).toBeNull();
      expect(await links.liveFor('u_anna', 'e_nobody')).toBeNull();
      expect(ids(await links.liveForAccount('u_anna', 'a_lit001'))).toEqual(['pl_a', 'pl_b']);
      expect(ids(await links.liveForAccount('u_anna', 'a_fab001'))).toEqual(['pl_f']);
      expect(ids(await links.liveForOwner('u_anna'))).toEqual(['pl_a', 'pl_f', 'pl_b']);
      expect(ids(await links.liveByEmailHash('email-lena'))).toEqual(['pl_a', 'pl_x']);
      expect(await links.liveByEmailHash('nobody')).toEqual([]);
    });

    it('sets the access, and stores an empty list as an empty list', async () => {
      const { links } = await make();
      await links.create(link({ access: ['registerDeals', 'sharedDeals'] }));
      expect((await links.get('pl_0000000000000001'))?.access).toEqual(['registerDeals', 'sharedDeals']);
      await links.setAccess('pl_0000000000000001', ['sharedDeals', 'registerDeals']);
      expect((await links.get('pl_0000000000000001'))?.access).toEqual(['registerDeals', 'sharedDeals']);
      await links.setAccess('pl_0000000000000001', []);
      expect((await links.get('pl_0000000000000001'))?.access).toEqual([]);
      await links.setAccess('pl_0000000000000001', ['registerDeals']);
      expect((await links.get('pl_0000000000000001'))?.access).toEqual(['registerDeals']);
    });

    it('reissues: the old token stops working, the new one finds the link, its sessions stay', async () => {
      const { links, sessions } = await make();
      await links.create(link());
      await sessions.create(session('ps_1', 'pl_0000000000000001'));
      const later = '2026-12-01T09:30:00.000Z';
      await links.reissue('pl_0000000000000001', 'hash-new', later);
      expect(await links.findByTokenHash('hash-1')).toBeNull();
      const found = await links.findByTokenHash('hash-new');
      expect(found?.id).toBe('pl_0000000000000001');
      expect(found?.issuedAt).toBe(later);
      expect(found?.createdAt).toBe(T0);
      expect(await sessions.findByTokenHash('token-ps_1')).not.toBeNull();
    });

    it('changes nothing on a turned-off row, and says whether it changed a row', async () => {
      const { links } = await make();
      await links.create(link());
      expect(await links.setAccess('pl_0000000000000001', [])).toBe(true);
      expect(await links.reissue('pl_0000000000000001', 'hash-2', '2026-12-01T09:30:00.000Z')).toBe(true);
      await links.turnOff('u_anna', 'e_lena01', '2026-12-02T09:30:00.000Z');
      const before = await links.get('pl_0000000000000001');
      expect(await links.setAccess('pl_0000000000000001', ['registerDeals'])).toBe(false);
      expect(await links.reissue('pl_0000000000000001', 'hash-3', '2026-12-03T09:30:00.000Z')).toBe(false);
      expect(await links.get('pl_0000000000000001')).toEqual(before);
      expect(await links.findByTokenHash('hash-2')).not.toBeNull();
      expect(await links.findByTokenHash('hash-3')).toBeNull();
      expect(await links.setAccess('pl_missing', [])).toBe(false);
      expect(await links.reissue('pl_missing', 'hash-4', T0)).toBe(false);
    });

    it('turns off exactly one link by its id, only while it is live', async () => {
      const { links } = await make();
      await links.create(link());
      expect(await links.turnOffLink('pl_0000000000000001', '2026-11-28T08:00:00.000Z')).toBe(true);
      expect((await links.get('pl_0000000000000001'))?.turnedOffAt).toBe('2026-11-28T08:00:00.000Z');
      // A new link for the same person was made after: turning off the first again leaves the second live.
      await links.create(link({ id: 'pl_2', tokenHash: 'h2' }));
      expect(await links.turnOffLink('pl_0000000000000001', '2026-11-29T08:00:00.000Z')).toBe(false);
      expect((await links.get('pl_0000000000000001'))?.turnedOffAt).toBe('2026-11-28T08:00:00.000Z');
      expect((await links.liveFor('u_anna', 'e_lena01'))?.id).toBe('pl_2');
      expect(await links.turnOffLink('pl_missing', T0)).toBe(false);
    });

    it('refuses a reissue to a token hash another link holds', async () => {
      const { links } = await make();
      await links.create(link());
      await links.create(link({ id: 'pl_2', tokenHash: 'h2', personId: 'e_benk01' }));
      await expect(links.reissue('pl_2', 'hash-1', '2026-12-01T09:30:00.000Z')).rejects.toThrow();
      expect((await links.findByTokenHash('hash-1'))?.id).toBe('pl_0000000000000001');
      expect((await links.findByTokenHash('h2'))?.id).toBe('pl_2');
      expect((await links.get('pl_2'))?.issuedAt).toBe(T0);
    });

    it('records the last use', async () => {
      const { links } = await make();
      await links.create(link());
      await links.touch('pl_0000000000000001', '2026-11-28T08:00:00.000Z');
      expect((await links.get('pl_0000000000000001'))?.lastUsedAt).toBe('2026-11-28T08:00:00.000Z');
    });

    it('turns a person’s live link off once, and says whether there was one', async () => {
      const { links } = await make();
      await links.create(link());
      const at = '2026-11-28T08:00:00.000Z';
      expect(await links.turnOff('u_anna', 'e_lena01', at)).toBe(true);
      expect(await links.turnOff('u_anna', 'e_lena01', '2026-11-29T08:00:00.000Z')).toBe(false);
      expect(await links.turnOff('u_bert', 'e_lena01', at)).toBe(false);
      expect((await links.get('pl_0000000000000001'))?.turnedOffAt).toBe(at);
      expect(await links.liveFor('u_anna', 'e_lena01')).toBeNull();
    });

    it('deletes every link of one owner with its sessions, and nothing of another owner', async () => {
      const { links, sessions } = await make();
      await links.create(link({ id: 'pl_1', tokenHash: 'h1' }));
      await links.create(link({ id: 'pl_2', tokenHash: 'h2', personId: 'e_benk01' }));
      await links.create(link({ id: 'pl_3', tokenHash: 'h3', ownerUserId: 'u_bert' }));
      await links.turnOff('u_anna', 'e_benk01', T0);
      await sessions.create(session('ps_1', 'pl_1'));
      await sessions.create(session('ps_2', 'pl_2'));
      await sessions.create(session('ps_3', 'pl_3'));
      await links.deleteForOwner('u_anna');
      await links.deleteForOwner('u_anna');
      expect(await links.get('pl_1')).toBeNull();
      expect(await links.get('pl_2')).toBeNull();
      expect(await sessions.findByTokenHash('token-ps_1')).toBeNull();
      expect(await sessions.findByTokenHash('token-ps_2')).toBeNull();
      expect(await links.get('pl_3')).not.toBeNull();
      expect(await sessions.findByTokenHash('token-ps_3')).not.toBeNull();
    });

    it('stores, finds by token hash, extends and ends a session, never giving back its hash', async () => {
      const { sessions } = await make();
      await sessions.create(session('ps_1', 'pl_1'));
      expect(await sessions.findByTokenHash('token-ps_1')).toEqual({ id: 'ps_1', linkId: 'pl_1', expiresAt: '2026-12-27T09:30:00.000Z' });
      await sessions.extend('ps_1', '2026-12-30T09:30:00.000Z');
      expect((await sessions.findByTokenHash('token-ps_1'))?.expiresAt).toBe('2026-12-30T09:30:00.000Z');
      expect(await sessions.findByTokenHash('other')).toBeNull();
      await expect(sessions.create(session('ps_1', 'pl_2'))).rejects.toThrow();
      await sessions.delete('ps_unknown');
      expect(await sessions.findByTokenHash('token-ps_1')).not.toBeNull();
      await sessions.delete('ps_1');
      expect(await sessions.findByTokenHash('token-ps_1')).toBeNull();
    });

    it('deletes sessions that expired before now, and keeps the rest', async () => {
      const { sessions } = await make();
      const now = '2026-12-01T00:00:00.000Z';
      await sessions.create(session('ps_old', 'pl_1', '2026-11-30T23:59:59.999Z'));
      await sessions.create(session('ps_now', 'pl_1', now));
      await sessions.create(session('ps_new', 'pl_2'));
      expect(await sessions.deleteExpired(now)).toBe(1);
      expect(await sessions.findByTokenHash('token-ps_old')).toBeNull();
      expect(await sessions.findByTokenHash('token-ps_now')).not.toBeNull();
      expect(await sessions.findByTokenHash('token-ps_new')).not.toBeNull();
      expect(await sessions.deleteExpired(now)).toBe(0);
    });
  });
}
