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
