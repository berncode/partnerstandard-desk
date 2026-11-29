import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openUndoToken, patchDigest, signUndoToken, undoTokenKey, type UndoClaims } from './undo-tokens';

const claims: UndoClaims = {
  mapId: 'map_aaaaaaaaaa', actor: 'u:u1', kind: 'delete', row: 'a_webinar1', wrote: '2026-10-28T10:00:00.000Z',
  restore: '2026-08-01T09:00:00.000Z', issuedAt: Date.parse('2026-10-28T10:00:00.000Z'),
};

describe('an Undo token (issue 16)', () => {
  const key = undoTokenKey('a server secret of at least 32 characters');

  it('opens to the claims its key signed, and the key is the secret’s own HKDF key, not the secret', () => {
    expect(openUndoToken(key, signUndoToken(key, claims))).toEqual(claims);
    expect(openUndoToken(key, signUndoToken(key, { ...claims, kind: 'updateInfo', row: null }))).toMatchObject({ kind: 'updateInfo', row: null });
    expect(key).toHaveLength(32);
    expect(Buffer.from(key).toString('utf8')).not.toContain('a server secret');
    expect(undoTokenKey('a server secret of at least 32 characters')).toEqual(key);
  });

  it('carries an update’s earlier row stamp and its inverse’s digest when it has them, and none when it doesn’t', () => {
    const update: UndoClaims = {
      ...claims, kind: 'update', row: 'a_kickoff01', before: { updatedAt: '2026-08-01T09:00:00.000Z', updatedBy: 'Lena Ortiz (by link)' },
      inverse: patchDigest({ status: 'not_started', completedDate: null }),
    };
    expect(openUndoToken(key, signUndoToken(key, update))).toEqual(update);
    expect(openUndoToken(key, signUndoToken(key, { ...update, before: { updatedAt: null, updatedBy: null } }))).toMatchObject({ before: { updatedAt: null, updatedBy: null } });
    expect(openUndoToken(key, signUndoToken(key, claims))).not.toHaveProperty('before');
    expect(openUndoToken(key, signUndoToken(key, claims))).not.toHaveProperty('inverse');
  });

  it('a patch’s digest is the same in any key order and for a missing value as for null, and differs for any other key or value', () => {
    const digest = patchDigest({ status: 'not_started', completedDate: null });
    expect(digest).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(patchDigest({ completedDate: null, status: 'not_started' })).toBe(digest);
    expect(patchDigest({ completedDate: undefined, status: 'not_started' })).toBe(digest);
    for (const other of [{ status: 'not_started' }, { status: 'in_progress', completedDate: null }, { status: 'not_started', completedDate: null, note: '' }, {}]) {
      expect(patchDigest(other), JSON.stringify(other)).not.toBe(digest);
    }
  });

  it('opens to nothing when signed with another key, altered, or not a token at all', () => {
    const token = signUndoToken(key, claims);
    expect(openUndoToken(undoTokenKey('another secret'), token)).toBeNull();
    const [payload = '', signature = ''] = token.split('.');
    const altered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')), r: '2026-01-01T00:00:00.000Z' }), 'utf8');
    expect(openUndoToken(key, `${altered.toString('base64url')}.${signature}`)).toBeNull();
    expect(openUndoToken(key, `${payload}.${signature.slice(0, -1)}${signature.endsWith('A') ? 'B' : 'A'}`)).toBeNull();
    for (const junk of ['', 'x', `${payload}`, `${payload}.${signature}.x`, 'é.é']) expect(openUndoToken(key, junk)).toBeNull();
  });

  it('opens to nothing for a payload signed with the key that isn’t a token’s claims', () => {
    const signed = (json: unknown) => {
      const payload = Buffer.from(JSON.stringify(json), 'utf8').toString('base64url');
      return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`;
    };
    const good = JSON.parse(Buffer.from(signUndoToken(key, claims).split('.')[0]!, 'base64url').toString('utf8')) as Record<string, unknown>;
    expect(openUndoToken(key, signed(good))).toEqual(claims);
    // A token of the first format (v 1), from a page left open over the deploy, opens to nothing.
    for (const bad of [
      { ...good, v: 1 }, { ...good, extra: 1 }, { ...good, k: 'add' }, { ...good, w: 'today' }, { ...good, b: { t: null } },
      { ...good, b: { t: null, n: 'x'.repeat(201) } }, { ...good, p: 'not a digest' }, 'text', null,
    ]) {
      expect(openUndoToken(key, signed(bad)), JSON.stringify(bad)).toBeNull();
    }
  });
});
