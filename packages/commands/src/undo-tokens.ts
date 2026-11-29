// An Undo's token (issue 16, coordinator 2026-11-29): what a save's Undo may put back, signed by the server, so a page
// can only send back what its own save answered. HMAC-SHA256 with a key of its own, derived (HKDF) from the app secret
// Desk already has (BETTER_AUTH_SECRET). Nothing is stored: the token carries its claims.
import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { IsoDateTime } from '@partner-desk/core';
import { z } from 'zod';

/** The HKDF label: a key for Undo tokens only, apart from every other use of the app secret. */
const LABEL = 'desk-undo-v1';
/** How long a save's token puts anything back: far longer than the Undo toast stays. */
export const UNDO_TOKEN_TTL_MS = 15 * 60_000;
/** payload.signature, both base64url: a SHA-256 signature is 43 characters. */
const SHAPE = /^[A-Za-z0-9_-]{1,900}\.[A-Za-z0-9_-]{43}$/;

/** The key that signs Undo tokens, from the app secret. The same secret gives the same key on every instance. */
export const undoTokenKey = (secret: string): Uint8Array => new Uint8Array(hkdfSync('sha256', secret, new Uint8Array(0), LABEL, 32));

/** What a save's token names. */
export interface UndoClaims {
  mapId: string;
  /** Who saved: `u:` and the person's id, or `l:` and a link holder's row in the MAP's People (`undoActorOf`). */
  actor: string;
  /** The change its Undo must be, on the row it must name: null for the plan details. */
  kind: 'delete' | 'update' | 'updateInfo';
  row: string | null;
  /** The MAP's last progress the save wrote, and the one it replaced: what its Undo puts back. */
  wrote: IsoDateTime;
  restore: IsoDateTime;
  /** When the save was made, in epoch milliseconds. */
  issuedAt: number;
}

const claimsSchema = z.object({
  v: z.literal(1),
  m: z.string().min(1).max(64),
  a: z.string().min(1).max(200),
  k: z.enum(['delete', 'update', 'updateInfo']),
  e: z.string().min(1).max(64).nullable(),
  w: z.iso.datetime(),
  r: z.iso.datetime(),
  t: z.number().int().nonnegative(),
}).strict();

const signatureOf = (key: Uint8Array, payload: string): string => createHmac('sha256', key).update(payload).digest('base64url');

export function signUndoToken(key: Uint8Array, claims: UndoClaims): string {
  const { mapId, actor, kind, row, wrote, restore, issuedAt } = claims;
  const json = JSON.stringify({ v: 1, m: mapId, a: actor, k: kind, e: row, w: wrote, r: restore, t: issuedAt });
  const payload = Buffer.from(json, 'utf8').toString('base64url');
  return `${payload}.${signatureOf(key, payload)}`;
}

/** The claims of a token this key signed, or null for anything else. Never throws. */
export function openUndoToken(key: Uint8Array, token: string): UndoClaims | null {
  if (!SHAPE.test(token)) return null;
  const [payload = '', given = ''] = token.split('.');
  // Compared as text: the canonical encoding only, since base64url decoding ignores the last character's spare bits.
  const expected = Buffer.from(signatureOf(key, payload), 'utf8');
  const actual = Buffer.from(given, 'utf8');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = claimsSchema.safeParse(json);
  if (!parsed.success) return null;
  const { m, a, k, e, w, r, t } = parsed.data;
  return { mapId: m, actor: a, kind: k, row: e, wrote: w, restore: r, issuedAt: t };
}
