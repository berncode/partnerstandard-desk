// @vitest-environment jsdom
// A deal's next step on the page of a person at the partner (plan decision 12): a line for everyone, and Change for the
// deal's partner's owner. After a save the line shows the stored text the answer carries; a refusal says why and reads
// the page again, after which the focus is on the deal's row, or on the list's heading once the deal is gone; a field's
// own error stays at the field.
import type { RegistrationDeal, SharedDeal } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeNextStepResult } from './actions';
import { pageOf, registration, registrationDeal, sharedDeal, sharedOf } from './fixtures';

type Change = (input: unknown) => Promise<ChangeNextStepResult>;
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), toastError: vi.fn(), serverChange: vi.fn<Change>() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: mocks.toastError, success: vi.fn() }) }));
vi.mock('./actions', () => ({ changeNextStep: mocks.serverChange }));

const { NextStepLine } = await import('./next-step');
const { MyRegistrations } = await import('./my-registrations');
const { SharedDealsList, SharedDealsSection } = await import('./shared-deals');

// The line saves through the view's server function, mocked here: the line takes no function of its own.
const change = mocks.serverChange;
beforeEach(() => {
  for (const mock of [mocks.refresh, mocks.replace, mocks.toastError, mocks.serverChange]) mock.mockReset();
  change.mockImplementation(async () => ({ ok: true, nextStep: 'Call on Monday' }));
});

const show = (over: { nextStep?: string; mayChange?: boolean } = {}) =>
  render(<NextStepLine dealId="d_aaaaaa" nextStep={over.nextStep ?? 'Demo on Friday'} mayChange={over.mayChange ?? true} listHeadingId="my-registrations-title" />);
const changeButton = () => screen.getByRole('button', { name: 'Change' });
const box = () => screen.getByRole('textbox', { name: 'Next step' });
/** Opens the editor and puts `text` in place of what it holds. */
async function edit(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(changeButton());
  await user.clear(box());
  if (text) await user.type(box(), text);
}

describe('NextStepLine', () => {
  it('without Change: the line alone, and nothing for no next step', () => {
    const { container, rerender } = show({ mayChange: false });
    expect(screen.getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="" mayChange={false} listHeadingId="my-registrations-title" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('with Change: the line and a Change button, and “No next step yet.” with Change for an empty one', () => {
    const { rerender } = show();
    expect(screen.getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(changeButton()).toBeInTheDocument();
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="" mayChange listHeadingId="my-registrations-title" />);
    expect(screen.getByText(COPY.PARTNER_NEXT_STEP_NONE)).toBeInTheDocument();
    expect(screen.getByText('No next step yet.')).toBeInTheDocument();
    expect(changeButton()).toBeInTheDocument();
  });

  it('Change opens a textbox Next step holding the text, with Save and Cancel', async () => {
    const user = userEvent.setup();
    show();
    await user.click(changeButton());
    expect(box()).toHaveValue('Demo on Friday');
    expect(box()).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
  });

  it('Save sends the deal, the typed text and the text it replaces, once for two quick presses', async () => {
    const user = userEvent.setup();
    let answer: (r: ChangeNextStepResult) => void = () => {};
    change.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    show();
    await edit(user, 'Call on Monday');
    const save = screen.getByRole('button', { name: 'Save' });
    await user.click(save);
    await user.click(save);
    await user.keyboard('{Enter}');
    expect(change).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith({ dealId: 'd_aaaaaa', nextStep: 'Call on Monday', expectedNextStep: 'Demo on Friday' });
    await act(async () => answer({ ok: true, nextStep: 'Call on Monday' }));
    expect(screen.getByText('Next step: Call on Monday')).toBeInTheDocument();
  });

  it('after a save the line shows the stored text the answer carries, and the next change starts from it', async () => {
    const user = userEvent.setup();
    show();
    await edit(user, '  Call on Monday  ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenCalledWith({ dealId: 'd_aaaaaa', nextStep: '  Call on Monday  ', expectedNextStep: 'Demo on Friday' });
    expect(await screen.findByText('Next step: Call on Monday')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(changeButton()).toHaveFocus();
    change.mockResolvedValue({ ok: true, nextStep: 'Send the terms' });
    await edit(user, 'Send the terms');
    expect(change).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(change).toHaveBeenLastCalledWith({ dealId: 'd_aaaaaa', nextStep: 'Send the terms', expectedNextStep: 'Call on Monday' });
    expect(await screen.findByText('Next step: Send the terms')).toBeInTheDocument();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('follows fresh props: a new read shows its own next step', async () => {
    const user = userEvent.setup();
    const { rerender } = show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Next step: Call on Monday');
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="Demo moved to Tuesday" mayChange listHeadingId="my-registrations-title" />);
    expect(screen.getByText('Next step: Demo moved to Tuesday')).toBeInTheDocument();
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="Demo moved to Tuesday" mayChange={false} listHeadingId="my-registrations-title" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a field error stays at the field, still editing, with what was typed', async () => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { nextStep: COPY.DEAL_TOO_LONG(300) } });
    show();
    await edit(user, 'Too long');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(COPY.DEAL_TOO_LONG(300))).toBeInTheDocument();
    expect(box()).toHaveValue('Too long');
    expect(box()).toHaveAttribute('aria-invalid', 'true');
    expect(box()).toHaveAccessibleDescription(COPY.DEAL_TOO_LONG(300));
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
    // Typing again clears it.
    await user.type(box(), '!');
    expect(screen.queryByText(COPY.DEAL_TOO_LONG(300))).toBeNull();
  });

  it.each([
    ['conflict', COPY.PARTNER_NEXT_STEP_CHANGED],
    ['invalid', COPY.PARTNER_NEXT_STEP_NOT_YOURS],
    ['invalid', COPY.PARTNER_NEXT_STEP_CLOSED],
    ['invalid', COPY.PARTNER_NEXT_STEP_NOT_RUNNING],
    ['not_found', COPY.PARTNER_DEAL_GONE],
    ['nothing_shared', COPY.PARTNER_NOTHING_SHARED],
    ['session_ended', COPY.PARTNER_SESSION_ENDED],
  ])('a %s says why and reads the page again: %s', async (error, message) => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error, message });
    show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.toastError).toHaveBeenCalledWith(message);
    // The line shows what the page last read until the fresh read replaces it, never the refused text.
    expect(screen.getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(screen.queryByText(/Call on Monday/)).toBeNull();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it.each([
    ['too many changes at once', COPY.PARTNER_NEXT_STEP_LIMITED],
    ['a body the server can’t use', COPY.FIX_FIELDS],
  ])('an invalid that is not about the deal (%s) says why and keeps the editor and what was typed', async (_, message) => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error: 'invalid', message });
    show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(message));
    expect(box()).toHaveValue('Call on Monday');
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('forbidden takes the person to /p?access=off', async () => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/p?access=off'));
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('a file that can’t be used says so and keeps what was typed; so does a save that never answered', async () => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.PARTNER_NEXT_STEP_UNAVAILABLE });
    show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.PARTNER_NEXT_STEP_UNAVAILABLE));
    expect(box()).toHaveValue('Call on Monday');
    change.mockRejectedValue(new Error('network'));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenLastCalledWith(COPY.SOMETHING_WRONG));
    expect(box()).toHaveValue('Call on Monday');
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('Cancel, Escape, or Save of the text unchanged sends nothing, and focus goes back to Change', async () => {
    const user = userEvent.setup();
    show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(changeButton()).toHaveFocus();
    expect(screen.getByText('Next step: Demo on Friday')).toBeInTheDocument();

    await edit(user, 'Call on Monday');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(changeButton()).toHaveFocus();

    await user.click(changeButton());
    await user.type(box(), '  ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(changeButton()).toHaveFocus();
    expect(change).not.toHaveBeenCalled();
  });

  it('never shows the deal’s id in the line’s markup', async () => {
    const user = userEvent.setup();
    const { container } = show();
    expect(container.innerHTML).not.toContain('d_aaaaaa');
    await user.click(changeButton());
    expect(container.innerHTML).not.toContain('d_aaaaaa');
  });
});

describe('the focus after a refusal that reads the page again', () => {
  /**
   * The fresh read, as the page does it: every /p list is keyed by its read's clock, so the whole list mounts anew (the
   * line that was refused with it), and then whatever waited for that commit runs.
   */
  async function freshRead(rerender: (ui: ReactElement) => void, ui: ReactElement) {
    rerender(ui);
    await act(async () => {});
  }
  /** Lena opens Fourth Coffee's next step, types, and saves; the server refuses with `error` and `message`. */
  async function refused(user: ReturnType<typeof userEvent.setup>, error: string, message: string) {
    change.mockResolvedValue({ ok: false, error, message });
    await user.click(screen.getByRole('button', { name: 'Change', description: /^Next step: Call on Monday$/ }));
    await user.clear(box());
    await user.type(box(), 'Call on Tuesday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.toastError).toHaveBeenCalledWith(message);
  }
  const rowOf = (customer: string) => screen.getByText(customer).closest('li')!;

  /** Lena's own registrations, as one read answers them: Fourth Coffee, accepted, with `deal`; Wingtip Toys waiting. */
  function own(read: string, deal: RegistrationDeal | null) {
    const page = pageOf({
      registrations: [
        registration({ id: 'dr_fourth', customer: 'Fourth Coffee', state: 'accepted', protectedUntil: deal?.status === 'open' ? '2027-02-25' : null, deal }),
        registration({ id: 'dr_wingtip', customer: 'Wingtip Toys' }),
      ],
    });
    return <div key={read}><MyRegistrations page={page} registrations={page.registrations} today="2026-11-27" /></div>;
  }
  const hers = (over: Partial<RegistrationDeal> = {}) => registrationDeal({ id: 'd_fourth', nextStep: 'Call on Monday', mayChangeNextStep: true, ...over });

  it.each([
    ['conflict', COPY.PARTNER_NEXT_STEP_CHANGED, 'its new next step, with Change', 'the deal’s row', hers({ nextStep: 'Send the terms' })],
    ['invalid', COPY.PARTNER_NEXT_STEP_NOT_YOURS, 'no next step and no Change', 'the deal’s row', hers({ nextStep: '', mayChangeNextStep: false })],
    ['invalid', COPY.PARTNER_NEXT_STEP_CLOSED, '“Lost on” alone', 'the deal’s row',
      hers({ status: 'lost', stage: null, closedOn: '2026-11-27', nextStep: null, mayChangeNextStep: false })],
    ['invalid', COPY.PARTNER_NEXT_STEP_NOT_RUNNING, 'its next step without Change', 'the deal’s row', hers({ mayChangeNextStep: false })],
    ['not_found', COPY.PARTNER_DEAL_GONE, '“Accepted” alone, its deal gone', 'the list’s heading', null],
  ])('your registrations, a %s (%s): the fresh read shows %s, and the focus is on %s', async (error, message, _, where, deal) => {
    const user = userEvent.setup();
    const { rerender } = render(own('read-1', hers()));
    await refused(user, error, message);
    await freshRead(rerender, own('read-2', deal));
    if (where === 'the deal’s row') expect(rowOf('Fourth Coffee')).toHaveFocus();
    else expect(screen.getByRole('heading', { name: COPY.MY_REGISTRATIONS })).toHaveFocus();
    // Once: the read after that takes the focus nowhere, the deal's row back or not.
    act(() => (document.activeElement as HTMLElement).blur());
    await freshRead(rerender, own('read-3', hers()));
    expect(document.body).toHaveFocus();
  });

  it.each([
    ['nothing_shared', COPY.PARTNER_NOTHING_SHARED],
    ['session_ended', COPY.PARTNER_SESSION_ENDED],
  ])('a %s: the fresh read is another page with no list, and nothing waits for a later read of the list', async (error, message) => {
    const user = userEvent.setup();
    const { rerender } = render(own('read-1', hers()));
    await refused(user, error, message);
    await freshRead(rerender, <div key="read-2"><p>{message}</p></div>);
    expect(document.body).toHaveFocus();
    await freshRead(rerender, own('read-3', hers()));
    expect(document.body).toHaveFocus();
  });

  it('all shared deals: a closed deal keeps its row, which takes the focus, and no other deal’s does; a deal gone leaves it to the list’s heading', async () => {
    const user = userEvent.setup();
    const fourth = (over: Partial<SharedDeal> = {}) => sharedDeal({ id: 'd_fourth', customer: 'Fourth Coffee', name: '', nextStep: 'Call on Monday', mayChangeNextStep: true, ...over });
    const northwind = sharedDeal({ id: 'd_north', customer: 'Northwind', nextStep: 'Send the terms' });
    const list = (read: string, deals: SharedDeal[]) => (
      <div key={read}><SharedDealsSection><SharedDealsList shared={sharedOf({ deals, registrations: [] })} companyName="Contoso" level={3} /></SharedDealsSection></div>
    );
    const { rerender } = render(list('read-1', [northwind, fourth()]));
    await refused(user, 'invalid', COPY.PARTNER_NEXT_STEP_CLOSED);
    await freshRead(rerender, list('read-2', [northwind, fourth({ status: 'won', stage: null, closedOn: '2026-11-27', mayChangeNextStep: false })]));
    expect(rowOf('Fourth Coffee')).toHaveFocus();
    expect(rowOf('Northwind')).not.toHaveFocus();

    mocks.refresh.mockClear();
    await freshRead(rerender, list('read-3', [northwind, fourth()]));
    await refused(user, 'not_found', COPY.PARTNER_DEAL_GONE);
    await freshRead(rerender, list('read-4', [northwind]));
    expect(screen.getByRole('heading', { name: COPY.DEALS_AREA_TITLE })).toHaveFocus();
  });

  it('a fresh read takes no focus from where the person moved it meanwhile, and nothing waits after it', async () => {
    const user = userEvent.setup();
    const page = (read: string, deal: RegistrationDeal | null) => <div><input aria-label="Customer" />{own(read, deal)}</div>;
    const { rerender } = render(page('read-1', hers()));
    await refused(user, 'conflict', COPY.PARTNER_NEXT_STEP_CHANGED);
    await user.click(screen.getByRole('textbox', { name: 'Customer' }));
    await freshRead(rerender, page('read-2', hers({ nextStep: 'Send the terms' })));
    expect(screen.getByRole('textbox', { name: 'Customer' })).toHaveFocus();
    act(() => (document.activeElement as HTMLElement).blur());
    await freshRead(rerender, page('read-3', hers()));
    expect(document.body).toHaveFocus();
  });
});
