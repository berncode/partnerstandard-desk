// @vitest-environment jsdom
import type { QuietLine, ThisWeek } from '@partner-desk/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/app/(signed-in)/actions/maps', () => ({ mapChange: vi.fn() }));
vi.mock('@/app/(signed-in)/actions/partners', () => ({ partnerChange: vi.fn() }));
vi.mock('@/app/(signed-in)/actions/proposals', () => ({ proposalAccept: vi.fn(), proposalReject: vi.fn() }));
vi.mock('@/app/sign-in/actions', () => ({ continueWithGoogle: vi.fn() }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
const toasts = vi.hoisted(() => ({ undo: vi.fn(), info: vi.fn(), error: vi.fn(), dismissUndo: vi.fn() }));
const viewer = vi.hoisted(() => ({ value: false }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/maps/notify', () => ({ sonnerNotify: toasts }));
vi.mock('@/storage-context', async (original) => ({ ...(await original<typeof import('@/storage-context')>()), useViewer: () => viewer.value }));

const { ThisWeekView } = await import('./this-week-view');

const TODAY = '2026-12-01';
const IN_14 = '2026-12-15';
const line = (over: Partial<QuietLine> = {}): QuietLine => ({
  partnerId: 'p_q1', accountId: 'acc_q1', name: 'Northwind', partnerType: 'reseller', mapId: 'map_q1', signedDate: '2026-08-03',
  mapChangedOn: '2026-09-02', lastDealOn: null, lastReviewOn: null, stage: 'growth', nextReviewDate: '2026-11-20', ...over,
});
const weekWith = (...quiet: QuietLine[]): ThisWeek => ({ reviews: [], needYou: [], due: [], waiting: [], quiet });
const saved = (entityId: string | null = null, undoToken: string | null = 'T') => ({ ok: true as const, snapshot: { value: {}, issues: [] }, entityId, undoToken });

const change = vi.fn();
const partner = vi.fn();
const show = (quiet: QuietLine[] = [line()]) =>
  render(<ThisWeekView week={weekWith(...quiet)} today={TODAY} change={change} partner={partner} />);
const section = () => screen.getByRole('region', { name: 'No activity for 90 days' });

beforeEach(() => {
  for (const fn of [change, partner, router.refresh, ...Object.values(toasts)]) fn.mockReset();
  viewer.value = false;
});
afterEach(cleanup);

describe('the quiet partners section', () => {
  it('shows the heading, the company and type linked to Plan, and the last-seen facts', () => {
    show();
    const link = within(section()).getByRole('link', { name: /Northwind/ });
    expect(link).toHaveAttribute('href', '/partners/acc_q1?type=reseller&tab=plan');
    expect(within(section()).getByText('Reseller')).toBeInTheDocument();
    expect(within(section()).getByText('Signed 3 Aug. MAP last changed 2 Sep. No deals. No review yet.')).toBeInTheDocument();
  });

  it('shows the dates it has, and says there is no MAP', () => {
    show([line({ mapId: null, mapChangedOn: null, lastDealOn: '2026-08-20', lastReviewOn: '2026-07-01' })]);
    expect(screen.getByText('Signed 3 Aug. No MAP yet. Last deal 20 Aug. Last review 1 Jul.')).toBeInTheDocument();
  });

  it('no quiet line, no heading', () => {
    show([]);
    expect(screen.queryByRole('heading', { name: 'No activity for 90 days' })).not.toBeInTheDocument();
  });

  describe('Add a step to the plan', () => {
    it('opens the form with the hint and a due date 14 days ahead; saving sends the add, drops the line and offers Undo', async () => {
      change.mockResolvedValue(saved('a_new001'));
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Add a step to the plan for Northwind' }));
      expect(screen.getByText('People at the partner who can open the MAP see this step.')).toBeInTheDocument();
      expect(screen.getByLabelText('Due date')).toHaveValue(IN_14);
      await user.type(screen.getByLabelText('Activity'), 'Joint webinar');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(change).toHaveBeenCalledWith({
        mapId: 'map_q1', change: { kind: 'add', entity: 'activity', values: { title: 'Joint webinar', side: 'us', dueDate: IN_14 } },
      });
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'No activity for 90 days' })).not.toBeInTheDocument());
      expect(toasts.undo).toHaveBeenCalledWith('Activity added', expect.any(Function));
    });

    it('Undo deletes the new activity by the id the save answered, sends the save’s token, and the line comes back', async () => {
      change.mockResolvedValue(saved('a_new001'));
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Add a step to the plan for Northwind' }));
      await user.type(screen.getByLabelText('Activity'), 'Joint webinar');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(toasts.undo).toHaveBeenCalled());
      toasts.undo.mock.calls[0]![1]();
      await waitFor(() => expect(change).toHaveBeenLastCalledWith({ mapId: 'map_q1', change: { kind: 'delete', entity: 'activity', id: 'a_new001' }, undo: { token: 'T' } }));
      await waitFor(() => expect(router.refresh).toHaveBeenCalled());
      expect(await screen.findByRole('link', { name: /Northwind/ })).toBeInTheDocument();
    });

    it('an empty step is not sent', async () => {
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Add a step to the plan for Northwind' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(change).not.toHaveBeenCalled();
    });

    it('Cancel closes the form and sends nothing', async () => {
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Add a step to the plan for Northwind' }));
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.queryByLabelText('Activity')).not.toBeInTheDocument();
      expect(change).not.toHaveBeenCalled();
    });

    it('a refused save brings the line back, shows the message and reads the page again', async () => {
      change.mockResolvedValue({ ok: false, error: 'forbidden', message: 'You can’t change this MAP.' });
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Add a step to the plan for Northwind' }));
      await user.type(screen.getByLabelText('Activity'), 'Joint webinar');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('You can’t change this MAP.'));
      expect(router.refresh).toHaveBeenCalled();
      expect(screen.getByRole('link', { name: /Northwind/ })).toBeInTheDocument();
      expect(toasts.undo).not.toHaveBeenCalled();
    });

    it('a conflict says so and reads the page again', async () => {
      change.mockResolvedValue({ ok: false, error: 'conflict', message: 'Updated elsewhere since you opened it' });
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Add a step to the plan for Northwind' }));
      await user.type(screen.getByLabelText('Activity'), 'Joint webinar');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(toasts.info).toHaveBeenCalledWith('Updated elsewhere since you opened it'));
      expect(router.refresh).toHaveBeenCalled();
    });
  });

  describe('Schedule a business review', () => {
    it('sends the date, drops the line, and Undo puts the old date back with the save’s token, and the line comes back', async () => {
      change.mockResolvedValue(saved());
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Schedule a business review for Northwind' }));
      expect(screen.getByLabelText('Review date')).toHaveValue(IN_14);
      fireEvent.change(screen.getByLabelText('Review date'), { target: { value: '2026-12-20' } });
      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(change).toHaveBeenCalledWith({ mapId: 'map_q1', change: { kind: 'updateInfo', patch: { nextReviewDate: '2026-12-20' } } });
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'No activity for 90 days' })).not.toBeInTheDocument());
      expect(toasts.undo).toHaveBeenCalledWith('Review date changed', expect.any(Function));
      toasts.undo.mock.calls[0]![1]();
      await waitFor(() => expect(change).toHaveBeenLastCalledWith({ mapId: 'map_q1', change: { kind: 'updateInfo', patch: { nextReviewDate: '2026-11-20' } }, undo: { token: 'T' } }));
      await waitFor(() => expect(router.refresh).toHaveBeenCalled());
      expect(await screen.findByRole('link', { name: /Northwind/ })).toBeInTheDocument();
    });

    it('Undo with no date before sends null', async () => {
      change.mockResolvedValue(saved());
      const user = userEvent.setup();
      show([line({ nextReviewDate: null })]);
      await user.click(screen.getByRole('button', { name: 'Schedule a business review for Northwind' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(toasts.undo).toHaveBeenCalled());
      toasts.undo.mock.calls[0]![1]();
      await waitFor(() => expect(change).toHaveBeenLastCalledWith({ mapId: 'map_q1', change: { kind: 'updateInfo', patch: { nextReviewDate: null } }, undo: { token: 'T' } }));
    });

    it('Undo of a save that answered no token sends no undo', async () => {
      change.mockResolvedValue(saved(null, null));
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Schedule a business review for Northwind' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(toasts.undo).toHaveBeenCalled());
      toasts.undo.mock.calls[0]![1]();
      await waitFor(() => expect(change).toHaveBeenCalledTimes(2));
      expect(change.mock.calls[1]![0]).not.toHaveProperty('undo');
    });

    it('a refused save brings the line back, shows the message and reads the page again', async () => {
      change.mockResolvedValue({ ok: false, error: 'invalid', message: 'Pick a real date.' });
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Schedule a business review for Northwind' }));
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('Pick a real date.'));
      expect(router.refresh).toHaveBeenCalled();
      expect(screen.getByRole('link', { name: /Northwind/ })).toBeInTheDocument();
    });
  });

  describe('Start the exit', () => {
    const open = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(screen.getByRole('button', { name: 'Start the exit for Northwind' }));
      return screen.getByRole('dialog');
    };
    const QUESTION = 'Move Reseller at Northwind to Exit?';
    const TEXT = 'People at the partner can then only read the MAP, and can no longer register deals. You mark it exited on the partner once the exit is done.';

    it('asks the question; Cancel sends nothing', async () => {
      const user = userEvent.setup();
      show();
      const dialog = await open(user);
      expect(within(dialog).getByRole('heading', { name: QUESTION })).toBeInTheDocument();
      expect(within(dialog).getByText(TEXT)).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(partner).not.toHaveBeenCalled();
      expect(screen.getByRole('link', { name: /Northwind/ })).toBeInTheDocument();
    });

    it('Confirm sends setStage to exit, drops the line and offers Undo, which sends the stage back', async () => {
      partner.mockResolvedValue(saved());
      const user = userEvent.setup();
      show();
      const dialog = await open(user);
      await user.click(within(dialog).getByRole('button', { name: 'Start the exit' }));
      expect(partner).toHaveBeenCalledWith({ kind: 'setStage', partnerId: 'p_q1', to: 'exit' });
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'No activity for 90 days' })).not.toBeInTheDocument());
      expect(toasts.undo).toHaveBeenCalledWith('Moved to Exit', expect.any(Function));
      toasts.undo.mock.calls[0]![1]();
      await waitFor(() => expect(partner).toHaveBeenLastCalledWith({ kind: 'setStage', partnerId: 'p_q1', to: 'growth' }));
      expect(await screen.findByRole('link', { name: /Northwind/ })).toBeInTheDocument();
      expect(change).not.toHaveBeenCalled();
    });

    it('a refusal brings the line back, shows the message and reads the page again', async () => {
      partner.mockResolvedValue({ ok: false, error: 'invalid', message: 'This partner can’t move to Exit.' });
      const user = userEvent.setup();
      show();
      const dialog = await open(user);
      await user.click(within(dialog).getByRole('button', { name: 'Start the exit' }));
      await waitFor(() => expect(toasts.error).toHaveBeenCalledWith('This partner can’t move to Exit.'));
      expect(router.refresh).toHaveBeenCalled();
      expect(screen.getByRole('link', { name: /Northwind/ })).toBeInTheDocument();
      expect(toasts.undo).not.toHaveBeenCalled();
    });
  });

  describe('with no MAP', () => {
    it('shows Start the MAP as a link and only the exit button', () => {
      show([line({ mapId: null, mapChangedOn: null, nextReviewDate: null })]);
      expect(within(section()).getByRole('link', { name: 'Start the MAP for Northwind' })).toHaveAttribute('href', '/partners/acc_q1?type=reseller&tab=plan');
      expect(within(section()).getByText('Start the MAP')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Add a step/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Schedule a business review/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Start the exit for Northwind' })).toBeInTheDocument();
    });
  });

  describe('read-only', () => {
    it('a viewer sees the line and no button', () => {
      viewer.value = true;
      show([line(), line({ partnerId: 'p_q2', mapId: null })]);
      expect(within(section()).getAllByRole('listitem')).toHaveLength(2);
      expect(within(section()).queryByRole('button')).not.toBeInTheDocument();
      expect(within(section()).queryByText('Start the MAP')).not.toBeInTheDocument();
    });

    it('Reconnect Google showing hides the buttons', async () => {
      change.mockResolvedValue({ ok: false, error: 'auth', message: 'Sign in again.' });
      const user = userEvent.setup();
      show();
      await user.click(screen.getByRole('button', { name: 'Add a step to the plan for Northwind' }));
      await user.type(screen.getByLabelText('Activity'), 'Joint webinar');
      await user.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(within(section()).queryByRole('button')).not.toBeInTheDocument());
      expect(screen.getByRole('link', { name: /Northwind/ })).toBeInTheDocument();
    });
  });
});
