// @vitest-environment jsdom
// The plan inside the one view saves through the view's server function. A save answered with the access off takes the
// person to /p?access=off, as the register form does; every other answer leaves them on the plan.
import { MAP_TODAY } from '@partner-desk/core/test-builders';
import { COPY } from '@partner-desk/copy';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mapSnapshot, SAMPLE_PLAN } from '@/test/map-workspace';

const state = vi.hoisted(() => ({ change: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock('./plan/actions', () => ({ planInViewChange: state.change }));
vi.mock('@/app/m/[mapId]/actions', () => ({ mapLinkChange: vi.fn(), leaveMap: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: state.replace, refresh: state.refresh }) }));

const { PlanInViewPage } = await import('./plan-in-view');

const MAP = 'map_lit0000001';
const partnerPerson = SAMPLE_PLAN.people.find((p) => p.side === 'partner')!;
const theirs = SAMPLE_PLAN.activities.find((a) => a.side === 'partner' && a.status === 'not_started')!;
const rowOf = (title: string) => screen.getAllByText(title).map((el) => el.closest('li')).find((li) => li?.querySelector('[aria-label^="Status: "]'))!;

function renderPlan() {
  render(
    <PlanInViewPage mapId={MAP} initial={mapSnapshot()} today={MAP_TODAY} ownerName="Anna Berg" ourName="Contoso" readOnly={false}
      actor={{ kind: 'link', personId: partnerPerson.id, side: 'partner', name: partnerPerson.name }} presentHref={`/p/plan/${MAP}/present`} />,
  );
  return userEvent.setup();
}

beforeEach(() => {
  state.change.mockReset();
  state.replace.mockReset();
  state.refresh.mockReset();
});

describe('PlanInViewPage', () => {
  it('saves through the view’s server function and presents at the view’s address', async () => {
    state.change.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.LINK_MAP_UNAVAILABLE });
    const user = renderPlan();
    expect(screen.getByRole('link', { name: 'Present' })).toHaveAttribute('href', `/p/plan/${MAP}/present`);
    await user.click(within(rowOf(theirs.title)).getByRole('button', { name: /^Status: .*\. Change to/ }));
    expect(state.change).toHaveBeenCalledWith({ mapId: MAP, change: expect.objectContaining({ kind: 'update', id: theirs.id }) });
  });

  it('a save answered with the access off goes to /p?access=off, and the plan does not stay', async () => {
    state.change.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    const user = renderPlan();
    await user.click(within(rowOf(theirs.title)).getByRole('button', { name: /^Status: .*\. Change to/ }));
    await waitFor(() => expect(state.replace).toHaveBeenCalledWith('/p?access=off'));
    expect(state.replace).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no longer shared', { ok: false, error: 'auth', message: COPY.PARTNER_PLAN_GONE }],
    ['the session ended', { ok: false, error: 'auth', message: COPY.PARTNER_SESSION_ENDED }],
    ['unavailable', { ok: false, error: 'unavailable', message: COPY.LINK_MAP_UNAVAILABLE }],
  ])('%s: the person stays on the plan', async (_, answer) => {
    state.change.mockResolvedValue(answer);
    const user = renderPlan();
    await user.click(within(rowOf(theirs.title)).getByRole('button', { name: /^Status: .*\. Change to/ }));
    await waitFor(() => expect(state.change).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(state.replace).not.toHaveBeenCalled();
  });
});
