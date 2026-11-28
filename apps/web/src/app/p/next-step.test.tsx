// @vitest-environment jsdom
// A deal's next step on the page of a person at the partner (plan decision 12): a line for everyone, and Change for the
// deal's partner's owner. After a save the line shows the stored text the answer carries; a refusal says why and reads
// the page again; a field's own error stays at the field.
import { COPY } from '@partner-desk/copy';
import { act, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeNextStepResult } from './actions';

type Change = (input: unknown) => Promise<ChangeNextStepResult>;
const mocks = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), toastError: vi.fn(), serverChange: vi.fn<Change>() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: mocks.toastError, success: vi.fn() }) }));
vi.mock('./actions', () => ({ changeNextStep: mocks.serverChange }));

const { NextStepLine } = await import('./next-step');

// The line saves through the view's server function, mocked here: the line takes no function of its own.
const change = mocks.serverChange;
beforeEach(() => {
  for (const mock of [mocks.refresh, mocks.replace, mocks.toastError, mocks.serverChange]) mock.mockReset();
  change.mockImplementation(async () => ({ ok: true, nextStep: 'Call on Monday' }));
});

const show = (over: { nextStep?: string; mayChange?: boolean } = {}) =>
  render(<NextStepLine dealId="d_aaaaaa" nextStep={over.nextStep ?? 'Demo on Friday'} mayChange={over.mayChange ?? true} />);
const changeButton = () => screen.getByRole('button', { name: 'Change' });
/**
 * The page read again: the /p lists are keyed by the read's clock, so every line of the fresh read mounts anew, the
 * line that had the focus with them. `lines` are the fresh read's lines, in the list's order.
 */
const freshRead = (rerender: (ui: ReactElement) => void, read: string, lines: ReactElement[]) => rerender(<ul key={read}>{lines}</ul>);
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
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="" mayChange={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('with Change: the line and a Change button, and “No next step yet.” with Change for an empty one', () => {
    const { rerender } = show();
    expect(screen.getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(changeButton()).toBeInTheDocument();
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="" mayChange />);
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
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="Demo moved to Tuesday" mayChange />);
    expect(screen.getByText('Next step: Demo moved to Tuesday')).toBeInTheDocument();
    rerender(<NextStepLine dealId="d_aaaaaa" nextStep="Demo moved to Tuesday" mayChange={false} />);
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
  ])('a %s says why and reads the page again, and the fresh read gives the focus back to the deal: %s', async (error, message) => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error, message });
    const { rerender } = show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    expect(mocks.toastError).toHaveBeenCalledWith(message);
    // The line shows what the page last read until the fresh read replaces it, never the refused text.
    expect(screen.getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(screen.queryByText(/Call on Monday/)).toBeNull();
    expect(mocks.replace).not.toHaveBeenCalled();
    // Once it does, the focus is on the deal's Change again, not on the page's body.
    freshRead(rerender, 'read-2', [<NextStepLine key="d_aaaaaa" dealId="d_aaaaaa" nextStep="Demo moved to Tuesday" mayChange />]);
    expect(changeButton()).toHaveFocus();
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

  it('the fresh read after a refusal gives the focus to the deal’s line once it has no Change, and to no other deal’s', async () => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_YOURS });
    const { rerender } = render(<ul key="read-1"><NextStepLine dealId="d_aaaaaa" nextStep="Demo on Friday" mayChange /></ul>);
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    freshRead(rerender, 'read-2', [
      <NextStepLine key="d_bbbbbb" dealId="d_bbbbbb" nextStep="Send the terms" mayChange />,
      <NextStepLine key="d_aaaaaa" dealId="d_aaaaaa" nextStep="Demo on Friday" mayChange={false} />,
    ]);
    expect(screen.getByText('Next step: Demo on Friday')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Change', description: 'Next step: Send the terms' })).not.toHaveFocus();
    // Only once: the read after that takes the focus nowhere.
    freshRead(rerender, 'read-3', [<NextStepLine key="d_aaaaaa" dealId="d_aaaaaa" nextStep="Demo on Friday" mayChange={false} />]);
    expect(document.body).toHaveFocus();
  });

  it('a fresh read takes no focus from where the person has moved it meanwhile', async () => {
    const user = userEvent.setup();
    change.mockResolvedValue({ ok: false, error: 'conflict', message: COPY.PARTNER_NEXT_STEP_CHANGED });
    const { rerender } = render(<div><input aria-label="Customer" /><ul key="read-1"><NextStepLine dealId="d_aaaaaa" nextStep="Demo on Friday" mayChange /></ul></div>);
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole('textbox', { name: 'Customer' }));
    rerender(<div><input aria-label="Customer" /><ul key="read-2"><NextStepLine dealId="d_aaaaaa" nextStep="Demo moved to Tuesday" mayChange /></ul></div>);
    expect(screen.getByRole('textbox', { name: 'Customer' })).toHaveFocus();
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
    change.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE });
    show();
    await edit(user, 'Call on Monday');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.PARTNER_VIEW_UNAVAILABLE));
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

  it('never writes the deal’s id into the page', async () => {
    const user = userEvent.setup();
    const { container } = show();
    expect(container.innerHTML).not.toContain('d_aaaaaa');
    await user.click(changeButton());
    expect(container.innerHTML).not.toContain('d_aaaaaa');
  });
});
