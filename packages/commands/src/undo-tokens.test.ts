import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { openUndoToken, signUndoToken, undoTokenKey, type UndoClaims } from './undo-tokens';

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
    for (const bad of [{ ...good, v: 2 }, { ...good, extra: 1 }, { ...good, k: 'add' }, { ...good, w: 'today' }, 'text', null]) {
      expect(openUndoToken(key, signed(bad)), JSON.stringify(bad)).toBeNull();
    }
  });
});
