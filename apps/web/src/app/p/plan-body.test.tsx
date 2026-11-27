// @vitest-environment jsdom
// The plan inside the one view (partner access, part 2): one plan in place, two as a list by partner type; the plan
// link's own page with the view's save and Present, and no Sign out of its own; and every answer that is not the plan.
import { planInfoFor } from '@partner-desk/core';
import { MAP_TODAY } from '@partner-desk/core/test-builders';
import { COPY, PARTNER_VIEW_LABELS } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mapSnapshot, SAMPLE_PLAN, SAMPLE_RECORD } from '@/test/map-workspace';
import { viewOf } from './fixtures';
import type { ViewRead } from './view';

const state = vi.hoisted(() => ({
  plan: vi.fn(),
  ended: vi.fn(),
  holder: vi.fn(),
  paused: vi.fn(),
  change: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
}));
vi.mock('@/server/runtime', () => ({
  currentPartnerPerson: vi.fn(), partnerAccessDeps: () => ({ marker: 'access' }), currentLinkHolder: state.holder, pauseMapForAuth: state.paused,
}));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()),
  readPlanInView: state.plan, endPartnerSession: state.ended, ownerToday: async () => MAP_TODAY,
}));
vi.mock('next/navigation', () => ({ redirect: state.redirect, notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn(), registerDeal: vi.fn() }));
vi.mock('./plan/actions', () => ({ planInViewChange: state.change }));
vi.mock('@/app/m/[mapId]/actions', () => ({ mapLinkChange: vi.fn(), leaveMap: vi.fn() }));

const { PlanBody, PlanOfMap, PlanPresent } = await import('./plan-body');

const MAP = 'map_lit0000001';
const partnerPerson = SAMPLE_PLAN.people.find((p) => p.side === 'partner')!;

const readOf = (plans: Array<{ mapId: string; partnerId: string; partnerType: 'reseller' | 'referral' }>): Extract<ViewRead, { kind: 'ready' }> => ({
  kind: 'ready', companyName: 'Contoso', view: viewOf({ kinds: ['deals', 'plan'], plans }),
  person: { kind: 'active', actor: { kind: 'partnerPerson', access: [], userId: 'u_anna' }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna Berg', sessionToken: 'tok' } as never,
});
const ONE = readOf([{ mapId: MAP, partnerId: 'p_res001', partnerType: 'reseller' }]);
const planOf = (readAt = '2026-11-27T09:30:00.000Z') => ({
  ok: true,
  value: { read: { ...mapSnapshot(), fileUrl: '' }, personId: partnerPerson.id, name: partnerPerson.name, readAt },
});

beforeEach(() => {
  state.plan.mockReset().mockResolvedValue(planOf());
  state.ended.mockReset();
  state.holder.mockReset().mockResolvedValue({ kind: 'none' });
  state.paused.mockReset();
  state.redirect.mockClear();
});

describe('PlanBody', () => {
  it('one plan: the plan in place, read for the session’s person, with the view’s Present and no Sign out of its own', async () => {
    render(await PlanBody({ read: ONE }));
    expect(state.plan).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), { mapId: MAP });
    const banner = screen.getAllByRole('note')[0]!;
    expect(banner).toHaveTextContent('Anna Berg shared this MAP with you.');
    expect(banner).toHaveTextContent(`You’re editing as ${partnerPerson.name}`);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Present' })).toHaveAttribute('href', `/p/plan/${MAP}/present`);
    expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
  });

  it('two plans: a list "Mutual Action Plans" with one link per partner type, and no plan is read', async () => {
    render(await PlanBody({
      read: readOf([{ mapId: MAP, partnerId: 'p_res001', partnerType: 'reseller' }, { mapId: 'map_lit0000002', partnerId: 'p_ref001', partnerType: 'referral' }]),
    }));
    expect(screen.getByRole('heading', { level: 1, name: COPY.PARTNER_PLANS_TITLE })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: PARTNER_TYPE_LABELS.reseller })).toHaveAttribute('href', `/p/plan/${MAP}`);
    expect(screen.getByRole('link', { name: PARTNER_TYPE_LABELS.referral })).toHaveAttribute('href', '/p/plan/map_lit0000002');
    expect(state.plan).not.toHaveBeenCalled();
  });

  it('the client root is keyed by the read’s own time, so a fresh read replaces what the page kept', async () => {
    const first = await PlanBody({ read: ONE });
    state.plan.mockResolvedValue(planOf('2026-11-27T09:31:00.000Z'));
    const second = await PlanBody({ read: ONE });
    expect((first as { key: string }).key).toBe('2026-11-27T09:30:00.000Z');
    expect((second as { key: string }).key).toBe('2026-11-27T09:31:00.000Z');
  });
});

describe('PlanOfMap: the way back to the list', () => {
  const TWO = readOf([{ mapId: MAP, partnerId: 'p_res001', partnerType: 'reseller' }, { mapId: 'map_lit0000002', partnerId: 'p_ref001', partnerType: 'referral' }]);
  const back = () => screen.getByRole('link', { name: COPY.PARTNER_BACK_PLANS });

  it('with two plans, above the plan', async () => {
    render(await PlanOfMap({ read: TWO, mapId: MAP }));
    expect(back()).toHaveAttribute('href', '/p/plan');
    const banner = screen.getAllByRole('note')[0]!;
    expect(back().compareDocumentPosition(banner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('with two plans, above the note of a plan no longer shared or one that can’t be reached', async () => {
    for (const answer of [{ ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE }, { ok: false, error: 'unavailable', message: 'x' }]) {
      state.plan.mockResolvedValue(answer);
      const { unmount } = render(await PlanOfMap({ read: TWO, mapId: MAP }));
      expect(back()).toHaveAttribute('href', '/p/plan');
      expect(back().compareDocumentPosition(screen.getByRole('alert')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      unmount();
    }
  });

  it('with one plan, none: the plan is the page itself', async () => {
    render(await PlanOfMap({ read: ONE, mapId: MAP }));
    expect(screen.queryByRole('link', { name: COPY.PARTNER_BACK_PLANS })).toBeNull();
    state.plan.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE });
    render(await PlanOfMap({ read: ONE, mapId: MAP }));
    expect(screen.queryByRole('link', { name: COPY.PARTNER_BACK_PLANS })).toBeNull();
  });
});

describe('PlanOfMap: what is not the plan', () => {
  it('no longer shared, in a browser that holds the plan link’s own session: the plan link’s page', async () => {
    state.plan.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE });
    state.holder.mockResolvedValue({ kind: 'active' });
    await expect(PlanOfMap({ read: ONE, mapId: MAP })).rejects.toThrow(`redirect /m/${MAP}`);
    expect(state.holder).toHaveBeenCalledWith(MAP);
    expect(state.ended).not.toHaveBeenCalled();
  });

  it.each(['none', 'expired', 'revoked'])('no longer shared, without an active plan session (%s): the note in the frame', async (kind) => {
    state.plan.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE });
    state.holder.mockResolvedValue({ kind });
    render(await PlanOfMap({ read: ONE, mapId: MAP }));
    expect(screen.getByText(COPY.PARTNER_PLAN_GONE)).toBeInTheDocument();
    expect(state.redirect).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('forbidden: the session ends and the page goes to /p?access=off', async () => {
    state.plan.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.FORBIDDEN });
    await expect(PlanOfMap({ read: ONE, mapId: MAP })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });

  it('unavailable: the plan link’s words, and the session stays', async () => {
    state.plan.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing for anna@owner.example' });
    render(await PlanOfMap({ read: ONE, mapId: MAP }));
    expect(screen.getByText(COPY.LINK_MAP_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).toBeNull();
    expect(state.paused).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('the owner’s Google access broken on the plan’s own file: unavailable, and the MAP the command names pauses its emails', async () => {
    state.plan.mockResolvedValue({ ok: false, error: 'auth', message: COPY.PARTNER_VIEW_UNAVAILABLE, pauseMapId: MAP });
    render(await PlanOfMap({ read: ONE, mapId: MAP }));
    expect(screen.getByText(COPY.LINK_MAP_UNAVAILABLE)).toBeInTheDocument();
    expect(state.paused).toHaveBeenCalledTimes(1);
    expect(state.paused).toHaveBeenCalledWith(MAP);
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('an `auth` the command did not tie to the person’s plan pauses nothing, whatever plan the address names', async () => {
    state.plan.mockResolvedValue({ ok: false, error: 'auth', message: COPY.PARTNER_VIEW_UNAVAILABLE });
    render(await PlanOfMap({ read: ONE, mapId: 'map_fab0000001' }));
    expect(screen.getByText(COPY.LINK_MAP_UNAVAILABLE)).toBeInTheDocument();
    expect(state.paused).not.toHaveBeenCalled();
  });

  it('a store that throws reads as unavailable, and the session stays', async () => {
    const { StoreFailure } = await import('@partner-desk/storage');
    state.plan.mockRejectedValue(new StoreFailure('unavailable', 'Google kept failing.'));
    render(await PlanOfMap({ read: ONE, mapId: MAP }));
    expect(screen.getByText(COPY.LINK_MAP_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });
});

describe('PlanPresent: the present view answers as the plan’s page', () => {
  it('a person whose menu has no plan: the not-shared note in the frame, as on the plan’s page; nothing is read', async () => {
    state.holder.mockResolvedValue({ kind: 'active' });
    const noPlan: Extract<ViewRead, { kind: 'ready' }> = { ...ONE, view: viewOf({ kinds: ['deals'], plans: [] }) };
    render(await PlanPresent({ read: noPlan, mapId: MAP }));
    expect(screen.getByRole('heading', { level: 1, name: PARTNER_VIEW_LABELS.plan })).toBeInTheDocument();
    expect(screen.getByText(COPY.PARTNER_VIEW_NOT_SHARED)).toBeInTheDocument();
    expect(state.plan).not.toHaveBeenCalled();
    expect(state.redirect).not.toHaveBeenCalled();
  });

  it('a plan in the menu that is no longer shared: the note inside the frame, as on the plan’s page', async () => {
    state.plan.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.PARTNER_PLAN_GONE });
    render(await PlanPresent({ read: ONE, mapId: MAP }));
    expect(screen.getByText(COPY.PARTNER_PLAN_GONE)).toBeInTheDocument();
    expect(screen.getByText(COPY.REGISTER_SIGNED_IN_AS(ONE.view.personName, ONE.view.partnerName))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: COPY.SIGN_OUT })).toBeInTheDocument();
  });

  it('with the plan: the plan read only, with the way back to it in the view', async () => {
    const read = { ...mapSnapshot(), fileUrl: '', info: planInfoFor(SAMPLE_PLAN.info, SAMPLE_RECORD, MAP_TODAY) };
    state.plan.mockResolvedValue({ ok: true, value: { ...planOf().value, read } });
    render(await PlanPresent({ read: ONE, mapId: MAP }));
    expect(state.plan).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), { mapId: MAP });
    expect(screen.getByRole('link', { name: COPY.MAP_BACK_TO_MAP })).toHaveAttribute('href', `/p/plan/${MAP}`);
  });
});
