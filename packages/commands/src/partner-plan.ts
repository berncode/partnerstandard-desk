// The Mutual Action Plan inside the one view (`/p/plan`, partner access part 2, decision 3): a person at a partner,
// signed in with their personal link, reads and changes the plan exactly as their plan link lets them today. The plan is
// read and changed as the `link` actor of that plan link, through `readMap` and `changeMap` unchanged: their own side
// only, read only after the exit, no review rows, no file address. That actor is made here only and never leaves the
// package. Every call checks the person (`standing`), the MAP, the plan link and the MAP's People row itself.
import type { IsoDateTime, MapPlan } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { z } from 'zod';
import type { Actor } from './actor';
import type { Deps } from './deps';
import type { MapEntry } from './directory';
import { emailHash } from './map-links';
import { changeMap, readMap, type MapChanged, type MapRead } from './maps';
import { liveLink, ownType, viewStanding, viewUnavailable, type Standing } from './partner-standing';
import { FORBIDDEN, invalid, ok, type CommandResult, type Failure } from './result';

const mapId = z.string().regex(/^map_[0-9a-z]{10}$/);
const readInput = z.object({ mapId }).strict();
const changeInput = z.object({ mapId, change: z.unknown() }).strict();

/** The plan as the view shows it: what `readMap` answers the plan link, and who the person is in its People. */
export interface PlanInView {
  /** As `readMap` answers a plan link holder: no review rows, no file address. */
  read: MapRead;
  /** The person's row id in the MAP's People. */
  personId: string;
  /** Their name there. */
  name: string;
  /** When it was read: the page keys its client part by it, so a fresh read replaces what it kept. */
  readAt: IsoDateTime;
}

/** Not the person's plan (any more): its link revoked, they are out of its People, it is another company's, or gone. */
const PLAN_GONE: Failure = { ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE };

type LinkActor = Extract<Actor, { kind: 'link' }>;

interface Holder {
  s: Standing;
  entry: MapEntry;
  /** The plan link's actor (decision 3): the side and the person come from the link's row, never from the input. */
  actor: LinkActor;
}

/**
 * The person, and the plan link through which they reach this MAP. The MAP is of the person's owner and company, of one
 * of their company's partner types, as Task 2's reads check (`ownType`). The plan link is of this MAP and owner, on the
 * partner side, for the personal link's address hash, and not revoked; the newest when several. An idle plan link (90
 * days unused) still counts; a revoked one never does (owner, 2026-11-27): a person who uses the view never opens the
 * plan link itself, so idleness must not hide the plan. Anything else is "no longer shared", never telling whether the
 * MAP exists.
 */
async function planHolder(deps: Deps, actor: Actor, id: string): Promise<{ ok: true; holder: Holder } | Failure> {
  const who = await viewStanding(deps, actor, 'partnerView.plan');
  if (!who.ok) return who;
  const s = who.standing;
  const entry = await deps.directory.map(id);
  if (!entry || !ownType(s, entry)) return PLAN_GONE;
  const owner = s.entry.ownerUserId;
  const link = (await deps.mapLinks.listForMap(id))
    .filter((l) => l.mapId === id && l.ownerUserId === owner && l.revokedAt === null && l.side === 'partner' && l.emailHash === s.link.emailHash)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!link) return PLAN_GONE;
  return {
    ok: true,
    holder: { s, entry, actor: { kind: 'link', userId: owner, linkId: link.id, mapId: id, personId: link.personId, side: 'partner', name: '' } },
  };
}

/** The plan link's person in the MAP's People, while their address there still hashes as the personal link's. */
function personIn(plan: Pick<MapPlan, 'people'>, holder: Holder): { id: string; name: string } | null {
  const person = plan.people.find((p) => p.id === holder.actor.personId);
  return person && person.email && emailHash(person.email) === holder.s.link.emailHash ? person : null;
}

/** A MAP the store answers as gone is no longer shared; any other failure can't be shown now, never `forbidden`. */
const fromMapStore = (error: Failure['error']): Failure => (error === 'file_not_found' ? PLAN_GONE : viewUnavailable(error));

/**
 * The plan as the person's plan link reads it, with who they are in its People. `forbidden` only ever means the
 * person's access is gone; a plan that isn't theirs (any more) answers `not_found` with `PARTNER_PLAN_GONE`; a file that
 * can't be used answers unavailable (its code kept, so `auth` still tells the page to pause the MAP's emails).
 */
export async function readPlanInView(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<PlanInView>> {
  const parsed = readInput.safeParse(input);
  if (!parsed.success) return invalid();
  const held = await planHolder(deps, actor, parsed.data.mapId);
  if (!held.ok) return held;
  const { holder } = held;
  const read = await readMap(deps, holder.actor, { mapId: parsed.data.mapId });
  if (!read.ok) return fromMapStore(read.error);
  const person = personIn(read.value.value, holder);
  if (!person) return PLAN_GONE;
  return ok({ read: read.value, personId: person.id, name: person.name, readAt: deps.clock() });
}

/**
 * One change to the plan, as the person's plan link would make it (`changeMap` with its actor): their own side only,
 * none after the exit, recorded as `maps.change` with the plan link's id, with the company's partner alerts. Checked
 * like the read, then, right before the write (as `submitRegistration` reads its link before its write), both links are
 * read again: the personal link gone is `forbidden`, the plan link gone or revoked is `PARTNER_PLAN_GONE`; either way
 * nothing is written.
 *
 * [builder's call] (decision 10) `changeMap` answers `forbidden` for a change of the other side and for a plan after the
 * exit; here those are `invalid` with the same message, so `forbidden` from the view only ever means the person's access
 * is gone. Costs if wrong: one mapping. [builder's call] A MAP `changeMap` finds gone is "no longer shared", as in the
 * read, and a row the store no longer finds (`not_found`) is `invalid` with its message, so `not_found` here only ever
 * means the plan is no longer shared. Costs if wrong: one mapping each. Any other failure is a file that can't be used:
 * unavailable, in the view's words, never the store's.
 */
export async function changePlanInView(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<MapChanged>> {
  const parsed = changeInput.safeParse(input);
  if (!parsed.success) return invalid();
  const held = await planHolder(deps, actor, parsed.data.mapId);
  if (!held.ok) return held;
  const { holder } = held;
  // The People check on the file itself (the read cache makes it cheap): out of People, or another address, no change.
  const file = await deps.maps.read({ fileId: holder.entry.fileId });
  if (!file.ok) return fromMapStore(file.error);
  if (!personIn(file.snapshot.value, holder)) return PLAN_GONE;
  // Both links again, right before the write.
  if (!(await liveLink(deps, holder.s.named, null))) return FORBIDDEN;
  const planLink = await deps.mapLinks.get(holder.actor.linkId);
  if (!planLink || planLink.revokedAt !== null || planLink.mapId !== holder.actor.mapId || planLink.ownerUserId !== holder.actor.userId) {
    return PLAN_GONE;
  }
  const out = await changeMap(deps, holder.actor, parsed.data);
  if (out.ok) return out;
  if (out.error === 'forbidden' || out.error === 'not_found') return { ...out, error: 'invalid' };
  if (out.error === 'invalid' || out.error === 'conflict') return out;
  return fromMapStore(out.error);
}
