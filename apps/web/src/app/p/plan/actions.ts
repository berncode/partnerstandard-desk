'use server';

// A save from the plan inside the one view (partner access, part 2): as the plan link's save (`mapLinkChange`), with the
// person from the personal link's session alone, checked again on every call. The MAP, the person and the side come from
// the command's own checks, never from input.
import { changePlanInView, endPartnerSession, invalid, readPlanInView, type MapChanged, type PlanInViewResult } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { snapshotOf, type RemoteResult } from '@/maps/remote';
import { isMapId } from '@/server/map-session';
import { PARTNER_COOKIE, PARTNER_PATH } from '@/server/partner-session';
import { currentPartnerPerson, partnerAccessDeps, pauseMapForAuth } from '@/server/runtime';
import { guarded } from '../view';

const changeInput = z.object({ mapId: z.string().refine(isMapId), change: z.unknown(), undo: z.unknown().optional() }).strict();

/**
 * One change from the plan in the view, through `changePlanInView`, with an Undo's `undo` as the plan link's page sends
 * it (issue 16). Its answers each mean one thing to the page: saved; refused or in conflict, with the plan read again;
 * no longer shared, or the session ended (`auth`, so the page offers no retry); the person's access gone (`forbidden`,
 * its only use here: the page goes to /p?access=off, as the register form does), which ends the session here and on our
 * side; or the plan can't be reached, never why. A store that throws reads as unavailable and keeps the session.
 */
export async function planInViewChange(input: unknown): Promise<RemoteResult> {
  const parsed = changeInput.safeParse(input);
  if (!parsed.success) return { ...invalid(), ok: false };
  const person = await currentPartnerPerson();
  if (person.kind !== 'active') {
    // [builder's call] As part 1's register does: a link turned off loses its cookie; an ended session only needs the
    // page read again. Costs if wrong: one line.
    if (person.kind === 'off') {
      (await cookies()).delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
      return { ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF };
    }
    return { ok: false, error: 'auth', message: COPY.PARTNER_SESSION_ENDED };
  }
  const out: PlanInViewResult<MapChanged> = await guarded(() => changePlanInView(person.deps, person.actor, parsed.data));
  if (out.ok) {
    const { snapshot, entityId, record, startedOn, lastProgressAt, replacedProgressAt } = out.value;
    return { ok: true, snapshot: { ...snapshot, record, startedOn, lastProgressAt }, entityId, replacedProgressAt };
  }
  // [builder's call] The access off answers `forbidden`, as part 1's register does, so the page can tell it from a plan
  // no longer shared (`auth`) without reading a message. Costs if wrong: one code.
  if (out.error === 'forbidden') {
    await endPartnerSession(partnerAccessDeps(), person.sessionToken);
    (await cookies()).delete({ name: PARTNER_COOKIE, path: PARTNER_PATH });
    return { ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF };
  }
  if (out.error === 'not_found') return { ok: false, error: 'auth', message: COPY.PARTNER_PLAN_GONE };
  if (out.error === 'invalid' || out.error === 'conflict') {
    const fresh = await guarded(() => readPlanInView(person.deps, person.actor, { mapId: parsed.data.mapId }));
    return {
      ok: false, error: out.error, message: out.message, ...(out.fieldErrors ? { fieldErrors: out.fieldErrors } : {}),
      ...(fresh.ok ? { snapshot: snapshotOf(fresh.value.read) } : {}),
    };
  }
  // The owner's Google access is broken on the plan's own file: that MAP's emails pause and its owner is told, once (as
  // the plan link's save). Only for the MAP the command names (`pauseMapId`), which it gives for a plan it has shown to be
  // the person's: the id in the input can be any company's, and an `auth` from the person's own check never names one.
  if (out.pauseMapId) pauseMapForAuth(out.pauseMapId);
  return { ok: false, error: 'unavailable', message: COPY.LINK_MAP_UNAVAILABLE };
}
