import { applyMapChange, type MapActor, type MapChange, type MapPlan } from '@partner-desk/core';
import { makeActivity, makeMapPlan, makeRecord, MAP_NOW as NOW, MAP_TODAY as TODAY } from '@partner-desk/core/test-builders';
import { COPY } from '@partner-desk/copy';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { viewOf } from './editor';
import { createEditorEngine } from './editor-engine';
import type { MapSnapshot, RemoteResult, SaveBefore, SaveExtra, UndoInput } from './remote';

const T1 = '2026-10-16T10:05:00.000Z';
const WINDOW = 5000;
const owner: MapActor = { kind: 'owner' };
const record = makeRecord();
const snapshot = (activities = [makeActivity({ id: 'a_1', updatedAt: NOW })], plan: Partial<MapPlan> = {}): MapSnapshot =>
  ({ value: makeMapPlan({ activities, ...plan }), issues: [], record, startedOn: '2026-10-01', lastProgressAt: NOW });
/** Lets the engine's promise callbacks run; fake timers don't touch promises. */
const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

function setup(initial = snapshot(), actor: MapActor = owner, showsReconnect = false) {
  const calls: Array<{ change: MapChange; undo: UndoInput | undefined; before: SaveBefore | undefined; resolve: (r: RemoteResult) => void }> = [];
  const remote = vi.fn((change: MapChange, extra?: SaveExtra) => new Promise<RemoteResult>((resolve) => {
    calls.push({ change, undo: extra?.undo, before: extra?.before, resolve });
  }));
  const notify = { undo: vi.fn(), dismissUndo: vi.fn(), error: vi.fn(), info: vi.fn() };
  const engine = createEditorEngine({ initial, remote, notify, actor, actorName: 'Anna Keller', undoWindowMs: WINDOW, showsReconnect });
  return { engine, calls, notify };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('editor engine: the conflict prompt', () => {
  it('shows the latest version and says so when an activity changed since it was read', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'in_progress' } }, { label: 'Marked in progress' });
    await settle();
    expect(calls[0]!.change).toEqual({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'in_progress' }, expectedUpdatedAt: NOW, expected: { status: 'not_started', completedDate: null } });
    const theirs = snapshot([makeActivity({ id: 'a_1', status: 'blocked', updatedAt: T1, updatedBy: 'Lena Ortiz' })]);
    calls[0]!.resolve({ ok: false, error: 'conflict', message: 'Updated by Lena Ortiz since you opened it', snapshot: theirs });
    await settle();
    expect(notify.info).toHaveBeenCalledWith('Updated by Lena Ortiz since you opened it. You’re now seeing the latest version.');
    expect(notify.dismissUndo).toHaveBeenCalled();
    expect(viewOf(engine.getState(), 'Anna Keller').activities.map((a) => [a.id, a.status])).toEqual([['a_1', 'blocked']]);
  });

  it('offers Retry for a failure a retry can help with, and not for a refusal', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'x' } });
    await settle();
    calls[0]!.resolve({ ok: false, error: 'unavailable', message: 'Google isn’t answering.' });
    await settle();
    expect(notify.error).toHaveBeenLastCalledWith('Google isn’t answering.', expect.any(Function));
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'y' } });
    await settle();
    calls[1]!.resolve({ ok: false, error: 'forbidden', message: 'Not yours.' });
    await settle();
    expect(notify.error).toHaveBeenLastCalledWith('Not yours.');
  });

  it('says the connection failed when the server action itself throws', async () => {
    const remote = vi.fn(async () => { throw new Error('offline'); });
    const notify = { undo: vi.fn(), dismissUndo: vi.fn(), error: vi.fn(), info: vi.fn() };
    const engine = createEditorEngine({ initial: snapshot(), remote, notify, actor: owner, actorName: 'Anna Keller', undoWindowMs: WINDOW });
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'x' } });
    await settle();
    expect(notify.error).toHaveBeenCalledWith('Couldn’t save your change. Check your connection and try again.', expect.any(Function));
    expect(engine.getState().lastSave).toBe('failed');
  });
});

describe('editor engine: a save that needs Google again (question 16)', () => {
  const AUTH: RemoteResult = { ok: false, error: 'auth', message: COPY.AUTH_MESSAGE };

  it('an owner’s save answered auth shows no toast and needs Google, on a page with the banner', async () => {
    const { engine, calls, notify } = setup(snapshot(), owner, true);
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } }, { label: 'Marked done' });
    await settle();
    calls[0]!.resolve(AUTH);
    await settle();
    expect(notify.error).not.toHaveBeenCalled();
    expect(notify.info).not.toHaveBeenCalled();
    expect(notify.dismissUndo).toHaveBeenCalled();
    expect(engine.getState().needsGoogle).toBe(true);
    expect(engine.getState().lastSave).toBe('failed');
  });

  it('an owner’s auth failure drops the queue and the held deletes', async () => {
    const { engine, calls, notify } = setup(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW }), makeActivity({ id: 'a_2', updatedAt: NOW })]), owner, true);
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } });
    engine.dispatch({ kind: 'delete', entity: 'activity', id: 'a_2' }, { label: 'Activity deleted' });
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'later' } });
    await settle();
    expect(calls).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);

    calls[0]!.resolve(AUTH);
    await settle();
    expect(engine.getState().queue).toEqual([]);
    expect(engine.getState().deferred).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(notify.dismissUndo).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(WINDOW * 2);
    await settle();
    expect(calls).toHaveLength(1);
    expect(viewOf(engine.getState(), 'Anna Keller').activities.map((a) => a.id)).toEqual(['a_1', 'a_2']);
  });

  it('says the read-only line in the words it was given: a company server’s "Sign in again" (plan 14)', async () => {
    const calls: Array<{ resolve: (r: RemoteResult) => void }> = [];
    const remote = vi.fn(() => new Promise<RemoteResult>((resolve) => { calls.push({ resolve }); }));
    const notify = { undo: vi.fn(), dismissUndo: vi.fn(), error: vi.fn(), info: vi.fn() };
    const engine = createEditorEngine({
      initial: snapshot(), remote, notify, actor: owner, actorName: 'Anna Keller', undoWindowMs: WINDOW, showsReconnect: true,
      readOnlyMessage: 'Sign in again to keep editing.',
    });
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } });
    await settle();
    calls[0]!.resolve(AUTH);
    await settle();
    expect(engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'x' } }))
      .toEqual({ ok: false, error: 'invalid', message: 'Sign in again to keep editing.' });
  });

  it('after it, a change is refused and nothing is sent', async () => {
    const { engine, calls, notify } = setup(snapshot(), owner, true);
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } });
    await settle();
    calls[0]!.resolve(AUTH);
    await settle();

    const outcome = engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'x' } }, { label: 'Note changed' });
    expect(outcome).toEqual({ ok: false, error: 'invalid', message: COPY.SAVE_READ_ONLY });
    expect(engine.dispatch({ kind: 'delete', entity: 'activity', id: 'a_1' }, { label: 'Activity deleted' }).ok).toBe(false);
    await settle();
    vi.advanceTimersByTime(WINDOW * 2);
    await settle();
    expect(calls).toHaveLength(1);
    expect(notify.undo).not.toHaveBeenCalled();
    expect(engine.getState().queue).toEqual([]);
    expect(engine.getState().deferred).toEqual([]);
  });

  it('an owner page without the banner keeps the message, without Retry, and still stops saving', async () => {
    const { engine, calls, notify } = setup(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW }), makeActivity({ id: 'a_2', updatedAt: NOW })]));
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } });
    engine.dispatch({ kind: 'delete', entity: 'activity', id: 'a_2' }, { label: 'Activity deleted' });
    await settle();
    calls[0]!.resolve(AUTH);
    await settle();
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(notify.error).toHaveBeenCalledWith(COPY.AUTH_MESSAGE);
    expect(engine.getState().needsGoogle).toBe(true);
    expect(engine.getState().deferred).toEqual([]);
    expect(engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'x' } }).ok).toBe(false);
    vi.advanceTimersByTime(WINDOW * 2);
    await settle();
    expect(calls).toHaveLength(1);
  });

  it('a link holder’s auth failure still shows its message without Retry', async () => {
    const link: MapActor = { kind: 'link', personId: 'p_1', side: 'partner', name: 'Lena' };
    const { engine, calls, notify } = setup(snapshot([makeActivity({ id: 'a_1', side: 'partner', updatedAt: NOW })]), link);
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } });
    await settle();
    calls[0]!.resolve({ ok: false, error: 'auth', message: 'Your link has ended.' });
    await settle();
    expect(notify.error).toHaveBeenCalledTimes(1);
    expect(notify.error).toHaveBeenCalledWith('Your link has ended.');
    expect(engine.getState().needsGoogle).toBe(false);
  });
});

describe('editor engine: held-back deletes dropped by a failure', () => {
  it('clears the timer of a delete that depended on a failed add, withdraws its undo and never sends it', async () => {
    const { engine, calls, notify } = setup();
    const added = engine.dispatch({ kind: 'add', entity: 'activity', values: { title: 'Call' } });
    if (!added.ok) throw new Error('add refused');
    const localId = added.plan.activities.find((a) => a.title === 'Call')!.id;
    engine.dispatch({ kind: 'delete', entity: 'activity', id: localId }, { label: 'Activity deleted' });
    await settle();
    expect(calls).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);

    calls[0]!.resolve({ ok: false, error: 'unavailable', message: 'Google isn’t answering.' });
    await settle();
    expect(engine.getState().deferred).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(notify.dismissUndo).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(WINDOW * 2);
    await settle();
    expect(calls).toHaveLength(1);
  });

  it('keeps a held-back delete of another activity through a conflict, and sends it when its window ends', async () => {
    const { engine, calls } = setup(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW }), makeActivity({ id: 'a_2', updatedAt: NOW })]));
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } });
    engine.dispatch({ kind: 'delete', entity: 'activity', id: 'a_2' }, { label: 'Activity deleted' });
    await settle();
    calls[0]!.resolve({ ok: false, error: 'conflict', message: 'Updated', snapshot: snapshot([makeActivity({ id: 'a_1', updatedAt: T1 }), makeActivity({ id: 'a_2', updatedAt: NOW })]) });
    await settle();
    expect(engine.getState().deferred.map((i) => i.change)).toEqual([{ kind: 'delete', entity: 'activity', id: 'a_2' }]);

    vi.advanceTimersByTime(WINDOW);
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.change).toEqual({ kind: 'delete', entity: 'activity', id: 'a_2' });
  });

  it('cancels a held-back delete with Undo, and says it is too late once it was sent', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'delete', entity: 'activity', id: 'a_1' }, { label: 'Activity deleted' });
    (notify.undo.mock.calls[0]![1] as () => void)();
    expect(engine.getState().deferred).toEqual([]);
    engine.dispatch({ kind: 'delete', entity: 'activity', id: 'a_1' }, { label: 'Activity deleted' });
    vi.advanceTimersByTime(WINDOW);
    await settle();
    expect(calls).toHaveLength(1);
    (notify.undo.mock.calls[1]![1] as () => void)();
    expect(notify.info).toHaveBeenCalledWith('Too late to undo. It was already deleted.');
  });
});

describe('editor engine: a new horizon’s milestones', () => {
  it('saves an activity added under a new milestone before the horizon was confirmed with the real milestone id', async () => {
    const initial = snapshot([]);
    const { engine, calls } = setup(initial);
    const started = engine.dispatch({
      kind: 'startHorizon', expectedStartDate: record.signedDate!, expectedHorizon: 0, startDate: TODAY, horizonDays: 30,
      milestones: [{ name: 'Horizon 2: Business review', criteria: '', day: 30 }],
    });
    if (!started.ok) throw new Error(started.message);
    const localMilestone = started.plan.milestones[0]!.id;
    expect(engine.dispatch({ kind: 'add', entity: 'activity', values: { title: 'Prepare the business review', milestoneId: localMilestone } }).ok).toBe(true);

    await settle();
    expect(calls).toHaveLength(1);
    const server = snapshot([], {
      info: { ...initial.value.info, laterHorizons: [{ startDate: TODAY, horizonDays: 30 }] },
      milestones: [{ id: 'm_server', name: 'Horizon 2: Business review', targetDate: '2026-11-14', criteria: '', achievedDate: null }],
    });
    calls[0]!.resolve({ ok: true, snapshot: server, entityId: null, undoToken: null });
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.change).toEqual({ kind: 'add', entity: 'activity', values: { title: 'Prepare the business review', milestoneId: 'm_server' } });
  });
});

describe('editor engine: undo only what can be undone', () => {
  it('offers undo for a change, and none for starting a horizon', () => {
    const { engine, notify } = setup();
    engine.dispatch({ kind: 'updateInfo', patch: { horizonDays: 60 } }, { label: 'Onboarding length changed' });
    expect(notify.undo).toHaveBeenCalledWith('Onboarding length changed', expect.any(Function));
    notify.undo.mockClear();
    engine.dispatch({
      kind: 'startHorizon', expectedStartDate: record.signedDate!, expectedHorizon: 0, startDate: TODAY, horizonDays: 30, milestones: [],
    }, { label: 'Horizon started' });
    expect(notify.undo).not.toHaveBeenCalled();
  });

  it('offers no undo a person with a link couldn’t make', () => {
    const link: MapActor = { kind: 'link', personId: 'p_1', side: 'partner', name: 'Lena' };
    const { engine, notify } = setup(snapshot([makeActivity({ id: 'a_1', side: 'partner', updatedAt: NOW })]), link);
    // The undo of an add is a delete, which only the owner makes.
    engine.dispatch({ kind: 'add', entity: 'activity', values: { title: 'Ours', side: 'partner' } }, { label: 'Activity added' });
    expect(notify.undo).not.toHaveBeenCalled();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } }, { label: 'Marked done' });
    expect(notify.undo).toHaveBeenCalledWith('Marked done', expect.any(Function));
  });
});

describe('editor engine: an Undo sends its save’s token (issue 16)', () => {
  const ok = (snap: MapSnapshot, undoToken: string | null, entityId: string | null = null): RemoteResult => ({ ok: true, snapshot: snap, entityId, undoToken });
  const WROTE = '2026-10-16T10:07:00.000Z';

  it('a labeled add answered with a token: its Undo sends the delete with that token', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'add', entity: 'activity', values: { title: 'New', side: 'us' } }, { label: 'Activity added' });
    await settle();
    expect(calls[0]!.undo).toBeUndefined();
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW }), makeActivity({ id: 'a_new', title: 'New', updatedAt: WROTE })]), 'T', 'a_new'));
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    expect(calls[1]!.change).toEqual({ kind: 'delete', entity: 'activity', id: 'a_new' });
    expect(calls[1]!.undo).toEqual({ token: 'T' });
  });

  it('a labeled activity update sends the row’s updated-by with the save; its Undo sends only the token, and the save’s own stamp as expectedUpdatedAt', async () => {
    const { engine, calls, notify } = setup(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW, updatedBy: 'Lena Ortiz' })]));
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } }, { label: 'Marked done' });
    await settle();
    expect(calls[0]!.before).toEqual({ updatedBy: 'Lena Ortiz' });
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', status: 'done', updatedAt: WROTE, updatedBy: 'Anna Keller' })]), 'T'));
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    expect(calls[1]!.undo).toEqual({ token: 'T' });
    expect(calls[1]!.change).toMatchObject({ kind: 'update', id: 'a_1', expectedUpdatedAt: WROTE });
  });

  it('sends no updated-by with an add or the plan details, nor with an activity it can’t pair with the stamp it sends', async () => {
    const { engine, calls } = setup(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW, updatedBy: 'Lena Ortiz' })]));
    engine.dispatch({ kind: 'add', entity: 'activity', values: { title: 'New', side: 'us' } });
    engine.dispatch({ kind: 'updateInfo', patch: { horizonDays: 60 } });
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'x' } });
    // A newer read came in while the update waited: the stamp it sends is the one it was made on, not the row shown now.
    engine.refresh(snapshot([makeActivity({ id: 'a_1', updatedAt: T1, updatedBy: 'Priya Shah' })]));
    for (let i = 0; i < 3; i += 1) {
      await settle();
      calls[i]!.resolve({ ok: false, error: 'unavailable', message: 'Google isn’t answering.' });
    }
    await settle();
    expect(calls[2]!.change).toMatchObject({ id: 'a_1', expectedUpdatedAt: NOW });
    expect(calls.map((c) => c.before)).toEqual([undefined, undefined, undefined]);
  });

  it('two labeled saves in a row: the Undo of the second sends the second save’s token', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } }, { label: 'One' });
    await settle();
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', note: 'one', updatedAt: WROTE })]), 'T1'));
    await settle();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'two' } }, { label: 'Two' });
    await settle();
    calls[1]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', note: 'two', updatedAt: T1 })]), 'T2'));
    await settle();
    notify.undo.mock.calls[1]![1]();
    await settle();
    expect(calls[2]!.undo).toMatchObject({ token: 'T2' });
  });

  it('an Undo pressed before the answer waits behind its save, and goes with the token the answer brings, on the save’s new stamp', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } }, { label: 'One' });
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    expect(calls).toHaveLength(1);
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', note: 'one', updatedAt: WROTE })]), 'T'));
    await settle();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.undo).toEqual({ token: 'T' });
    expect(calls[1]!.change).toMatchObject({ kind: 'update', id: 'a_1', patch: { note: '' }, expectedUpdatedAt: WROTE });
  });

  it('an Undo of an add pressed before the answer deletes the row by the id the answer gave, with its token', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'add', entity: 'activity', values: { title: 'New', side: 'us' } }, { label: 'Activity added' });
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW }), makeActivity({ id: 'a_new', title: 'New', updatedAt: WROTE })]), 'T', 'a_new'));
    await settle();
    expect(calls[1]!.change).toEqual({ kind: 'delete', entity: 'activity', id: 'a_new' });
    expect(calls[1]!.undo).toEqual({ token: 'T' });
  });

  it('an Undo pressed before a save that answers no token goes without one', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } }, { label: 'One' });
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', note: 'one', updatedAt: WROTE })]), null));
    await settle();
    expect(calls[1]!.undo).toBeUndefined();
  });

  it('an Undo pressed before a save that fails gives no token: as ever, it goes without one, or is dropped with the row’s edits after a conflict', async () => {
    const failed = setup();
    failed.engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } }, { label: 'One' });
    await settle();
    failed.notify.undo.mock.calls[0]![1]();
    await settle();
    failed.calls[0]!.resolve({ ok: false, error: 'unavailable', message: 'Google isn’t answering.' });
    await settle();
    expect(failed.calls).toHaveLength(2);
    expect(failed.calls[1]!.undo).toBeUndefined();
    expect(failed.calls[1]!.change).toMatchObject({ kind: 'update', id: 'a_1', patch: { note: '' }, expectedUpdatedAt: NOW });

    const conflict = setup();
    conflict.engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } }, { label: 'One' });
    await settle();
    conflict.notify.undo.mock.calls[0]![1]();
    await settle();
    const theirs = snapshot([makeActivity({ id: 'a_1', note: 'theirs', updatedAt: T1, updatedBy: 'Lena Ortiz' })]);
    conflict.calls[0]!.resolve({ ok: false, error: 'conflict', message: 'Updated by Lena Ortiz since you opened it', snapshot: theirs });
    await settle();
    expect(conflict.calls).toHaveLength(1);
  });

  it('a null token sends no undo', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } }, { label: 'One' });
    await settle();
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', note: 'one', updatedAt: WROTE })]), null));
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    expect(calls[1]!.undo).toBeUndefined();
  });

  it.each([['succeeds', true], ['fails as unavailable', false]])('a second update made before the first is answered sends the server’s updated-by with it when the first %s', async (_name, firstOk) => {
    const { engine, calls, notify } = setup(snapshot([makeActivity({ id: 'a_1', updatedAt: NOW, updatedBy: 'Lena Ortiz' })]));
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } });
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } }, { label: 'Marked done' });
    await settle();
    if (firstOk) calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', note: 'one', updatedAt: WROTE, updatedBy: 'Anna Keller' })]), 'T1'));
    else calls[0]!.resolve({ ok: false, error: 'unavailable', message: 'Google isn’t answering.' });
    await settle();
    const second = calls[1]!;
    // Never the name the browser stamped its own view with: the one the server had, with the stamp sent.
    expect(second.before).toEqual({ updatedBy: firstOk ? 'Anna Keller' : 'Lena Ortiz' });
    expect(second.change).toMatchObject({ expectedUpdatedAt: firstOk ? WROTE : NOW });
    second.resolve(ok(snapshot([makeActivity({ id: 'a_1', status: 'done', updatedAt: T1, updatedBy: 'Anna Keller' })]), 'T2'));
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    expect(calls[2]!.undo).toEqual({ token: 'T2' });
  });

  it('a retried Undo keeps its token: Retry sends the same change with the same token (final review, 2026-11-29)', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { note: 'one' } }, { label: 'One' });
    await settle();
    calls[0]!.resolve(ok(snapshot([makeActivity({ id: 'a_1', note: 'one', updatedAt: WROTE })]), 'T'));
    await settle();
    notify.undo.mock.calls[0]![1]();
    await settle();
    expect(calls[1]!.undo).toEqual({ token: 'T' });
    calls[1]!.resolve({ ok: false, error: 'unavailable', message: 'Google isn’t answering.' });
    await settle();
    expect(notify.error).toHaveBeenLastCalledWith('Google isn’t answering.', expect.any(Function));
    notify.error.mock.lastCall![1]();
    await settle();
    expect(calls).toHaveLength(3);
    expect(calls[2]!.undo).toEqual({ token: 'T' });
    expect(calls[2]!.change).toMatchObject({ kind: 'update', id: 'a_1', patch: { note: '' }, expectedUpdatedAt: WROTE });
  });

  it('a held-back delete cancelled in its window sends nothing', async () => {
    const { engine, calls, notify } = setup();
    engine.dispatch({ kind: 'delete', entity: 'activity', id: 'a_1' }, { label: 'Deleted' });
    notify.undo.mock.calls[0]![1]();
    vi.advanceTimersByTime(WINDOW + 1);
    await settle();
    expect(calls).toHaveLength(0);
  });
});

describe('editor engine: a quick Undo of a status change takes the completed date from its save’s answer', () => {
  const DONE_ON = '2026-10-16';

  /** A stand-in server: it applies each change with core's own check (and fills the completed date), then answers with its row. */
  function serverSetup(first: Partial<ReturnType<typeof makeActivity>>) {
    let row = makeActivity({ id: 'a_1', updatedAt: NOW, ...first });
    let clock = 0;
    const sent: MapChange[] = [];
    const answers: Array<() => void> = [];
    const asSnapshot = (): MapSnapshot => snapshot([row]);
    const remote = vi.fn((change: MapChange) => new Promise<RemoteResult>((resolve) => {
      sent.push(change);
      answers.push(() => {
        clock += 1;
        const now = new Date(Date.parse('2026-10-16T10:06:00.000Z') + clock * 60_000).toISOString();
        const out = applyMapChange(makeMapPlan({ activities: [row] }), change, { now, actorName: 'Anna Keller' }, record);
        if (!out.ok) { resolve({ ok: false, error: 'conflict', message: out.message, snapshot: asSnapshot() }); return; }
        row = (out.plan.activities as typeof row[])[0]!;
        resolve({ ok: true, snapshot: asSnapshot(), entityId: null, undoToken: `T${clock}` });
      });
    }));
    const notify = { undo: vi.fn(), dismissUndo: vi.fn(), error: vi.fn(), info: vi.fn() };
    const engine = createEditorEngine({ initial: asSnapshot(), remote, notify, actor: owner, actorName: 'Anna Keller', undoWindowMs: WINDOW });
    return { engine, notify, sent, answer: async (i: number) => { answers[i]!(); await settle(); }, setRow: (patch: Partial<typeof row>) => { row = { ...row, ...patch }; }, row: () => row };
  }

  it('marked done, Undo before the answer: the Undo expects the date the save filled in, and the server takes it', async () => {
    const s = serverSetup({});
    s.engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } }, { label: 'Marked done' });
    await settle();
    s.notify.undo.mock.calls[0]![1]();
    await settle();
    await s.answer(0);
    expect(s.row()).toMatchObject({ status: 'done', completedDate: DONE_ON });
    expect(s.sent[0]).toMatchObject({ expected: { status: 'not_started', completedDate: null } });
    expect(s.sent[1]).toMatchObject({ patch: { status: 'not_started', completedDate: null }, expected: { status: 'done', completedDate: DONE_ON } });
    await s.answer(1);
    expect(s.notify.info).not.toHaveBeenCalled();
    expect(s.row()).toMatchObject({ status: 'not_started', completedDate: null });
  });

  it('moved back from done, Undo before the answer: the Undo expects the cleared date, and puts the status and date back', async () => {
    const s = serverSetup({ status: 'done', completedDate: '2026-10-10' });
    s.engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'in_progress' } }, { label: 'Moved back' });
    await settle();
    s.notify.undo.mock.calls[0]![1]();
    await settle();
    await s.answer(0);
    expect(s.sent[1]).toMatchObject({ patch: { status: 'done', completedDate: '2026-10-10' }, expected: { status: 'in_progress', completedDate: null } });
    await s.answer(1);
    expect(s.notify.info).not.toHaveBeenCalled();
    expect(s.row()).toMatchObject({ status: 'done', completedDate: '2026-10-10' });
  });

  it('Lena changes the activity’s due date after the save: the waiting Undo is still refused', async () => {
    const s = serverSetup({});
    s.engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } }, { label: 'Marked done' });
    await settle();
    s.notify.undo.mock.calls[0]![1]();
    await settle();
    await s.answer(0);
    s.setRow({ dueDate: '2026-12-24', updatedAt: '2026-10-16T10:09:00.000Z', updatedBy: 'Lena Ortiz' });
    await s.answer(1);
    expect(s.row()).toMatchObject({ status: 'done', dueDate: '2026-12-24' });
    expect(s.notify.info).toHaveBeenCalledWith(expect.stringContaining('latest version'));
    expect(viewOf(s.engine.getState(), 'Anna Keller').activities[0]).toMatchObject({ dueDate: '2026-12-24', status: 'done' });
  });

  it('two status changes in a row, then Undo of the second: the second goes back, the first stays', async () => {
    const s = serverSetup({});
    s.engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'in_progress' } }, { label: 'One' });
    s.engine.dispatch({ kind: 'update', entity: 'activity', id: 'a_1', patch: { status: 'done' } }, { label: 'Two' });
    await settle();
    s.notify.undo.mock.calls[1]![1]();
    await settle();
    await s.answer(0);
    await s.answer(1);
    await s.answer(2);
    expect(s.notify.info).not.toHaveBeenCalled();
    expect(s.row()).toMatchObject({ status: 'in_progress', completedDate: null });
  });
});
