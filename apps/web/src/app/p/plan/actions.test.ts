// A save from the plan inside the one view: the person comes from the session alone, the plan's rules are the command's,
// and every answer the page reads means one thing: the change saved, refused with the plan as it is now, the plan no
// longer shared, the person's access gone (the session ends), or the plan can't be reached.
import { COPY } from '@partner-desk/copy';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  person: { kind: 'none' } as { kind: string; [key: string]: unknown },
  change: vi.fn(),
  read: vi.fn(),
  ended: vi.fn(),
  paused: vi.fn(),
  deleted: [] as unknown[],
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ delete: (cookie: unknown) => { state.deleted.push(cookie); } }) }));
vi.mock('@/server/runtime', () => ({
  currentPartnerPerson: async () => state.person, partnerAccessDeps: () => ({ marker: 'access' }), pauseMapForAuth: state.paused,
}));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()),
  changePlanInView: state.change, readPlanInView: state.read, endPartnerSession: state.ended,
}));

const { planInViewChange } = await import('./actions');

const MAP = 'map_lit0000001';
const change = { kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } };
const active = { kind: 'active', actor: { kind: 'partnerPerson', userId: 'u_anna', access: [] }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna', sessionToken: 'tok' };
const snapshot = { value: { people: [] }, issues: [], record: { stage: 'active' }, startedOn: '2026-09-01', lastProgressAt: '2026-11-27T09:30:00.000Z' };
const fresh = { ok: true, value: { read: { ...snapshot, fileUrl: '', info: {}, plannedStart: '2026-09-01', datesMoveFailed: false }, personId: 'mp_1', name: 'Lena Ortiz', readAt: 'now' } };

beforeEach(() => {
  state.person = active;
  state.change.mockReset();
  state.read.mockReset().mockResolvedValue(fresh);
  state.ended.mockReset();
  state.paused.mockReset();
  state.deleted = [];
});

describe('planInViewChange', () => {
  it('saves through the command, for the session’s person, with the input as sent', async () => {
    state.change.mockResolvedValue({
      ok: true,
      value: {
        snapshot: { value: snapshot.value, issues: [] }, entityId: 'a_1', record: snapshot.record, startedOn: '2026-09-01', lastProgressAt: 'then',
        replacedProgressAt: 'before', info: {},
      },
    });
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({
      ok: true, entityId: 'a_1', snapshot: { value: snapshot.value, issues: [], record: snapshot.record, startedOn: '2026-09-01', lastProgressAt: 'then' },
      replacedProgressAt: 'before',
    });
    expect(state.change).toHaveBeenCalledWith({ marker: 'deps' }, active.actor, { mapId: MAP, change });
  });

  it('passes an Undo’s dates on to the command as sent, which checks them (issue 16)', async () => {
    state.change.mockResolvedValue({
      ok: true,
      value: {
        snapshot: { value: snapshot.value, issues: [] }, entityId: null, record: snapshot.record, startedOn: '2026-09-01', lastProgressAt: 'before',
        replacedProgressAt: 'then', info: {},
      },
    });
    const undo = { wrote: '2026-11-27T10:00:00.000Z', restore: '2026-11-27T09:30:00.000Z' };
    expect(await planInViewChange({ mapId: MAP, change, undo })).toMatchObject({ ok: true, snapshot: { lastProgressAt: 'before' } });
    expect(state.change).toHaveBeenCalledWith({ marker: 'deps' }, active.actor, { mapId: MAP, change, undo });
  });

  it('refuses anything but a MAP id, a change and an Undo’s dates, before any read', async () => {
    for (const input of [{ mapId: 'nope', change }, { mapId: MAP, change, side: 'us' }, null]) {
      expect(await planInViewChange(input)).toMatchObject({ ok: false, error: 'invalid' });
    }
    expect(state.change).not.toHaveBeenCalled();
  });

  it('not signed in: the session ended; a link turned off: access off, as `forbidden`, the one code the page goes to /p?access=off for', async () => {
    for (const kind of ['none', 'expired']) {
      state.person = { kind };
      expect(await planInViewChange({ mapId: MAP, change })).toEqual({ ok: false, error: 'auth', message: COPY.PARTNER_SESSION_ENDED });
    }
    expect(state.deleted).toEqual([]);
    state.person = { kind: 'off' };
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    // As part 1's register does: the cookie of a link turned off goes.
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
    expect(state.change).not.toHaveBeenCalled();
  });

  it('forbidden: the session ends here and on our side, and the answer says access was turned off', async () => {
    state.change.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.FORBIDDEN });
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
    expect(state.deleted).toEqual([{ name: 'pd_p', path: '/p' }]);
  });

  it('no longer shared: says so, and the session stays', async () => {
    state.change.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE });
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({ ok: false, error: 'auth', message: COPY.PARTNER_PLAN_GONE });
    expect(state.ended).not.toHaveBeenCalled();
    expect(state.deleted).toEqual([]);
  });

  it.each(['invalid', 'conflict'])('%s: the plan’s own words, with the plan read again', async (error) => {
    state.change.mockResolvedValue({ ok: false, error, message: 'This activity belongs to the other side' });
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({
      ok: false, error, message: 'This activity belongs to the other side',
      snapshot: { value: snapshot.value, issues: [], record: snapshot.record, startedOn: '2026-09-01', lastProgressAt: snapshot.lastProgressAt },
    });
    expect(state.read).toHaveBeenCalledWith({ marker: 'deps' }, active.actor, { mapId: MAP });
  });

  it('anything else: the plan can’t be reached, never why, and nothing is paused', async () => {
    state.change.mockResolvedValue({ ok: false, error: 'quota', message: 'Drive full' });
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({ ok: false, error: 'unavailable', message: COPY.LINK_MAP_UNAVAILABLE });
    expect(state.paused).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('the plan’s own file broke on the owner’s Google access: the MAP the command names pauses its emails', async () => {
    state.change.mockResolvedValue({ ok: false, error: 'auth', message: COPY.PARTNER_VIEW_UNAVAILABLE, pauseMapId: MAP });
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({ ok: false, error: 'unavailable', message: COPY.LINK_MAP_UNAVAILABLE });
    expect(state.paused).toHaveBeenCalledTimes(1);
    expect(state.paused).toHaveBeenCalledWith(MAP);
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('a foreign plan id never reaches the pause: an `auth` the command did not tie to the person’s plan pauses nothing', async () => {
    const FOREIGN = 'map_fab0000001';
    state.change.mockResolvedValue({ ok: false, error: 'auth', message: 'Reconnect Google for anna@owner.example' });
    expect(await planInViewChange({ mapId: FOREIGN, change })).toEqual({ ok: false, error: 'unavailable', message: COPY.LINK_MAP_UNAVAILABLE });
    expect(state.paused).not.toHaveBeenCalled();
  });

  it('a store that throws reads as unavailable, and the session stays', async () => {
    const { StoreFailure } = await import('@partner-desk/storage');
    state.change.mockRejectedValue(new StoreFailure('unavailable', 'Google kept failing.'));
    expect(await planInViewChange({ mapId: MAP, change })).toEqual({ ok: false, error: 'unavailable', message: COPY.LINK_MAP_UNAVAILABLE });
    expect(state.ended).not.toHaveBeenCalled();
  });
});
