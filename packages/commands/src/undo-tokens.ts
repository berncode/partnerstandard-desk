// An Undo's token (issue 16, coordinator 2026-11-29): what a save's Undo may put back, signed by the server, so a page
// can only send back what its own save answered. HMAC-SHA256 with a key of its own, derived (HKDF) from the app secret
// Desk already has (BETTER_AUTH_SECRET). Nothing is stored: the token carries its claims.
import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import type { IsoDateTime } from '@partner-desk/core';
import { z } from 'zod';

/** The HKDF label: a key for Undo tokens only, apart from every other use of the app secret. */
const LABEL = 'desk-undo-v1';
/** How long a save's token puts anything back: far longer than the Undo toast stays. */
export const UNDO_TOKEN_TTL_MS = 15 * 60_000;
/**
 * The longest token: room for every claim at its longest. [builder's call] 6,000 characters. Costs if wrong: none a
 * person sees; a token is a few hundred characters.
 */
export const UNDO_TOKEN_MAX = 6000;
/** payload.signature, both base64url: a SHA-256 signature is 43 characters. */
const SHAPE = new RegExp(`^[A-Za-z0-9_-]{1,${UNDO_TOKEN_MAX - 44}}\\.[A-Za-z0-9_-]{43}$`);
/** A SHA-256 digest in base64url (`patchDigest`). */
const DIGEST = /^[A-Za-z0-9_-]{43}$/;
/**
 * The longest "updated by" a token carries. [builder's call] 200 characters, as a MAP's own draft allows
 * (`mapDraftSchema`). Costs if wrong: the Undo of a save on a row with a longer name stamps the row now, not as before.
 */
export const MAX_STAMP_NAME = 200;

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
  /**
   * For an update of an activity checked against its stamp: the stamp the row had before the save, which its Undo puts
   * back (final review, 2026-11-29). Signed at the save, so an Undo can't name another.
   */
  before?: { updatedAt: string | null; updatedBy: string | null };
  /** For a link holder's update: the digest (`patchDigest`) of the one patch its Undo may send, the save's inverse. */
  inverse?: string;
}

/**
 * The claims of format 2 (final review, 2026-11-29). A format 1 token, from a page left open over the deploy, opens to
 * nothing: its Undo still takes the change back, and puts no date back, as a token past its 15 minutes.
 */
const claimsSchema = z.object({
  v: z.literal(2),
  m: z.string().min(1).max(64),
  a: z.string().min(1).max(200),
  k: z.enum(['delete', 'update', 'updateInfo']),
  e: z.string().min(1).max(64).nullable(),
  w: z.iso.datetime(),
  r: z.iso.datetime(),
  t: z.number().int().nonnegative(),
  // A stored stamp in another format still opens: the row gets back what it had.
  b: z.object({ t: z.string().max(64).nullable(), n: z.string().max(MAX_STAMP_NAME).nullable() }).strict().optional(),
  p: z.string().regex(DIGEST).optional(),
}).strict();

const signatureOf = (key: Uint8Array, payload: string): string => createHmac('sha256', key).update(payload).digest('base64url');

export function signUndoToken(key: Uint8Array, claims: UndoClaims): string {
  const { mapId, actor, kind, row, wrote, restore, issuedAt, before, inverse } = claims;
  const json = JSON.stringify({
    v: 2, m: mapId, a: actor, k: kind, e: row, w: wrote, r: restore, t: issuedAt,
    ...(before ? { b: { t: before.updatedAt, n: before.updatedBy } } : {}), ...(inverse !== undefined ? { p: inverse } : {}),
  });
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
  const { m, a, k, e, w, r, t, b, p } = parsed.data;
  return {
    mapId: m, actor: a, kind: k, row: e, wrote: w, restore: r, issuedAt: t,
    ...(b ? { before: { updatedAt: b.t, updatedBy: b.n } } : {}), ...(p !== undefined ? { inverse: p } : {}),
  };
}

/**
 * The digest of a patch: its keys in order, a missing value as null. A link holder's token carries its inverse's, so
 * their Undo puts the dates back only when it is that inverse; the token carries no plan text.
 */
export function patchDigest(patch: Record<string, unknown>): string {
  const entries = Object.keys(patch).sort().map((key) => [key, patch[key] ?? null]);
  return createHash('sha256').update(JSON.stringify(entries)).digest('base64url');
}
