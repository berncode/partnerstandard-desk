// The Mutual Action Plan inside the one view (`/p/plan`, partner access part 2, decision 3): a person at a partner,
// signed in with their personal link, reads and changes the plan exactly as their plan link lets them today. The plan is
// read and changed as the `link` actor of that plan link, through `readMap` and `changeMap` unchanged: their own side
// only, read only after the exit, no review rows, no file address. That actor is made here only and never leaves the
// package. Every call checks the person (`standing`), the MAP, the plan link and the MAP's People row itself.
import type { IsoDateTime, MapPlan } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { FileStore } from '@partner-desk/storage';
import { z } from 'zod';
import type { Actor } from './actor';
import type { Deps } from './deps';
import type { MapEntry } from './directory';
import { emailHash } from './map-links';
import { changeMap, readMap, type MapChanged, type MapRead } from './maps';
import { liveLink, ownType, planLinksOf, viewStanding, viewUnavailable, type Standing } from './partner-standing';
import { FORBIDDEN, invalid, ok, type Failure } from './result';

const mapId = z.string().regex(/^map_[0-9a-z]{10}$/);
const readInput = z.object({ mapId }).strict();
/** The change, and with the Undo of a save the dates `changeMap` checks (issue 16), as the plan link's page sends them. */
const changeInput = z.object({ mapId, change: z.unknown(), undo: z.unknown().optional() }).strict();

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

/**
 * A failure of the plan in the view. `pauseMapId` is there only when the plan's own files answered `auth` (the owner's
 * Google access is broken) for a plan already shown to be the person's (`planHolder`: of their owner, company and
 * partner type, with their plan link): only then may a page or an action pause that MAP's emails and tell its owner.
 * The plan id in the input or the address can be any company's, so the code alone never says which plan broke. A failure
 * of the person's own standing never carries it, and never keeps `auth`.
 */
export type PlanInViewFailure = Failure & { pauseMapId?: string };
export type PlanInViewResult<T> = { ok: true; value: T } | PlanInViewFailure;

type LinkActor = Extract<Actor, { kind: 'link' }>;

interface Holder {
  s: Standing;
  entry: MapEntry;
  /** The plan link's actor (decision 3): the side and the person come from the link's row, never from the input. */
  actor: LinkActor;
}

/**
 * The person, and the plan link through which they reach this MAP. The MAP is of the person's owner and company, of one
 * of their company's partner types, as Task 2's reads check (`ownType`). The plan link is one `planLinksOf` gives (this
 * MAP and owner, partner side, the personal link's address hash, not revoked), the newest whose person is in the MAP's
 * People with an address that hashes the same: a newer link of a row taken out of People never hides an older one that
 * still works. An idle plan link (90 days unused) still counts; a revoked one never does (owner, 2026-11-27): a person
 * who uses the view never opens the plan link itself, so idleness must not hide the plan. This is stricter than the
 * menu, which never reads the MAP (decision 7). Anything else is "no longer shared", never telling whether the MAP
 * exists. The MAP file is read here (the read cache makes the reads after it cheap).
 */
async function planHolder(deps: Deps, actor: Actor, id: string): Promise<{ ok: true; holder: Holder } | PlanInViewFailure> {
  const who = await viewStanding(deps, actor, 'partnerView.plan');
  // Nothing is known of the plan yet: the person's access gone is `forbidden`, anything else is plain unavailable, never
  // `auth` (`viewUnavailable` keeps a store's code), so no page pauses a plan for a failure that isn't the plan's own.
  // [builder's call] A Partners file that answers `auth` here pauses no MAP from the view; the plan link's page, the
  // owner's own pages and the jobs still find the broken access. Costs if wrong: the owner's Reconnect email comes later.
  if (!who.ok) return who.error === 'forbidden' ? who : viewUnavailable();
  const s = who.standing;
  const entry = await deps.directory.map(id);
  if (!entry || !ownType(s, entry)) return PLAN_GONE;
  const owner = s.entry.ownerUserId;
  const links = planLinksOf(await deps.mapLinks.listForMap(id), { mapId: id, ownerUserId: owner, emailHash: s.link.emailHash });
  if (links.length === 0) return PLAN_GONE;
  // From here the plan is of the person's owner, company and partner type, and they hold its plan link.
  const file = await deps.maps.read({ fileId: entry.fileId });
  if (!file.ok) return fromMapStore(file.error, id);
  const link = links.find((l) => personOf(file.snapshot.value, l.personId, s.link.emailHash));
  if (!link) return PLAN_GONE;
  return {
    ok: true,
    holder: { s, entry, actor: { kind: 'link', userId: owner, linkId: link.id, mapId: id, personId: link.personId, side: 'partner', name: '' } },
  };
}

/** The row `personId` in the MAP's People, while its address there still hashes as `hash`. */
function personOf(plan: Pick<MapPlan, 'people'>, personId: string, hash: string): { id: string; name: string } | null {
  const person = plan.people.find((p) => p.id === personId);
  return person && person.email && emailHash(person.email) === hash ? person : null;
}

/** The plan link's person in the MAP's People, while their address there still hashes as the personal link's. */
const personIn = (plan: Pick<MapPlan, 'people'>, holder: Holder) => personOf(plan, holder.actor.personId, holder.s.link.emailHash);

const unforbidden = <T extends { ok: boolean }>(out: T): T => (!out.ok && (out as { error?: unknown }).error === 'forbidden' ? { ...out, error: 'unavailable' } : out);

/** A store whose reads and writes answer a `forbidden` as unavailable; everything else is the store's own. */
function unforbiddenStore<T, C, S extends FileStore<T, C>>(store: S): S {
  return Object.assign(Object.create(store) as S, {
    read: async (...args: Parameters<FileStore<T, C>['read']>) => unforbidden(await store.read(...args)),
    apply: async (...args: Parameters<FileStore<T, C>['apply']>) => unforbidden(await store.apply(...args)),
    applyMany: async (...args: Parameters<FileStore<T, C>['applyMany']>) => unforbidden(await store.applyMany(...args)),
  });
}

/**
 * The stores as `changeMap` gets them from the view, the MAP's and the Partners file's (its partner record): a store's
 * `forbidden` reads as unavailable, so a `forbidden` from `changeMap` is only ever the plan's own rule (the other side,
 * after the exit) and a file that can't be used never reaches the person as a refusal in the store's words.
 * [builder's call] No adapter answers `forbidden` today. Costs if wrong: none a person sees; one wrapper.
 */
function withoutStoreForbidden(deps: Deps): Deps {
  return { ...deps, maps: unforbiddenStore(deps.maps), partnerBooks: unforbiddenStore(deps.partnerBooks) };
}

/**
 * The plan's own files failed, for a plan shown to be the person's (`planHolder`): a MAP the store answers as gone is no
 * longer shared; any other failure can't be shown now, never `forbidden`; `auth` names the MAP to pause (`pauseMapId`).
 */
const fromMapStore = (error: Failure['error'], mapId: string): PlanInViewFailure => {
  if (error === 'file_not_found') return PLAN_GONE;
  const failure = viewUnavailable(error);
  return failure.error === 'auth' ? { ...failure, pauseMapId: mapId } : failure;
};

/**
 * The plan as the person's plan link reads it, with who they are in its People. `forbidden` only ever means the
 * person's access is gone; a plan that isn't theirs (any more) answers `not_found` with `PARTNER_PLAN_GONE`; a file that
 * can't be used answers unavailable (its code kept; `auth` of the plan's own files with `pauseMapId`, which alone tells
 * the page to pause the MAP's emails).
 */
export async function readPlanInView(deps: Deps, actor: Actor, input: unknown): Promise<PlanInViewResult<PlanInView>> {
  const parsed = readInput.safeParse(input);
  if (!parsed.success) return invalid();
  const held = await planHolder(deps, actor, parsed.data.mapId);
  if (!held.ok) return held;
  const { holder } = held;
  const read = await readMap(deps, holder.actor, { mapId: parsed.data.mapId });
  if (!read.ok) return fromMapStore(read.error, parsed.data.mapId);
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
 * means the plan is no longer shared. Costs if wrong: one mapping each. A store's own `forbidden` never gets that far
 * (`withoutStoreForbidden`): like any other failure it is a file that can't be used, unavailable in the view's words,
 * never the store's.
 */
export async function changePlanInView(deps: Deps, actor: Actor, input: unknown): Promise<PlanInViewResult<MapChanged>> {
  const parsed = changeInput.safeParse(input);
  if (!parsed.success) return invalid();
  const held = await planHolder(deps, actor, parsed.data.mapId);
  if (!held.ok) return held;
  const { holder } = held;
  // The People check was made on the file itself (`planHolder`): out of People, or another address, no change.
  // Both links again, right before the write.
  if (!(await liveLink(deps, holder.s.named, null))) return FORBIDDEN;
  const planLink = await deps.mapLinks.get(holder.actor.linkId);
  if (!planLink || planLink.revokedAt !== null || planLink.mapId !== holder.actor.mapId || planLink.ownerUserId !== holder.actor.userId) {
    return PLAN_GONE;
  }
  const out = await changeMap(withoutStoreForbidden(deps), holder.actor, parsed.data);
  if (out.ok) return out;
  if (out.error === 'forbidden' || out.error === 'not_found') return { ...out, error: 'invalid' };
  if (out.error === 'invalid' || out.error === 'conflict') return out;
  return fromMapStore(out.error, parsed.data.mapId);
}
