import { describe, expect, it } from 'vitest';
import { DuplicateEntry } from './directory';
import { createMemoryDirectory } from './testing';

describe('the memory directory: Deals files', () => {
  it('finds a company’s Deals file, and a second one for the company or the file is a DuplicateEntry', async () => {
    const directory = createMemoryDirectory();
    expect(await directory.dealBook('co_a')).toBeNull();
    await directory.addDealBook({ companyId: 'co_a', ownerUserId: 'u1', fileId: 'fd' });
    expect(await directory.dealBook('co_a')).toEqual({ fileId: 'fd', ownerUserId: 'u1' });
    await expect(directory.addDealBook({ companyId: 'co_a', ownerUserId: 'u2', fileId: 'fd2' })).rejects.toBeInstanceOf(DuplicateEntry);
    await expect(directory.addDealBook({ companyId: 'co_b', ownerUserId: 'u2', fileId: 'fd' })).rejects.toBeInstanceOf(DuplicateEntry);
    expect(await directory.dealBook('co_b')).toBeNull();
  });

  it('removes a Deals file’s row only while it still names the file', async () => {
    const directory = createMemoryDirectory();
    expect(await directory.removeDealBook({ companyId: 'co_a', fileId: 'fd' })).toBe(false);
    await directory.addDealBook({ companyId: 'co_a', ownerUserId: 'u1', fileId: 'fd' });
    expect(await directory.removeDealBook({ companyId: 'co_a', fileId: 'other' })).toBe(false);
    expect(await directory.dealBook('co_a')).toEqual({ fileId: 'fd', ownerUserId: 'u1' });
    expect(await directory.removeDealBook({ companyId: 'co_a', fileId: 'fd' })).toBe(true);
    expect(await directory.dealBook('co_a')).toBeNull();
    // The company can start a new file, and the old file id is free again.
    await directory.addDealBook({ companyId: 'co_a', ownerUserId: 'u1', fileId: 'fd' });
  });
});

describe('the memory directory: a MAP’s last change put back (an Undo, issue 16)', () => {
  const CREATED = '2026-08-01T09:00:00.000Z';
  const SAVED = '2026-10-28T10:00:00.000Z';

  it('writes only while the MAP’s last progress (its last change, else its start) is still the one expected, and says whether it did', async () => {
    const directory = createMemoryDirectory();
    expect(await directory.setMapLastChangeIf('map_none', CREATED, SAVED)).toBe(false);
    await directory.addMap({
      mapId: 'map_1', fileId: 'fmap1', ownerUserId: 'u1', companyId: 'co_a', partnerId: 'p_1', partnerType: 'reseller',
      displayName: 'Acme as reseller', createdAt: CREATED, startedOn: '2026-08-01',
    });
    // No change yet: its last progress is its start.
    expect(await directory.setMapLastChangeIf('map_1', SAVED, CREATED)).toBe(false);
    expect(await directory.map('map_1')).toMatchObject({ lastChangeAt: null });
    expect(await directory.setMapLastChangeIf('map_1', CREATED, SAVED)).toBe(true);
    expect(await directory.map('map_1')).toMatchObject({ lastChangeAt: SAVED });
    // A save since: nothing is put back over it.
    await directory.setMapLastChange('map_1', '2026-10-29T10:00:00.000Z');
    expect(await directory.setMapLastChangeIf('map_1', SAVED, CREATED)).toBe(false);
    expect(await directory.map('map_1')).toMatchObject({ lastChangeAt: '2026-10-29T10:00:00.000Z' });
    expect(await directory.setMapLastChangeIf('map_1', '2026-10-29T10:00:00.000Z', CREATED)).toBe(true);
    expect(await directory.map('map_1')).toMatchObject({ lastChangeAt: CREATED });
  });
});
