// @vitest-environment jsdom
import { COPY, copyFor } from '@partner-desk/copy';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageProvider } from '@/storage-context';

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), toastError: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock('sonner', () => ({ toast: { error: mocks.toastError } }));

const { DealsFileGone } = await import('./deals-file-gone');
const START = { name: COPY.START_NEW_DEALS_FILE };
const started = { ok: true as const, value: { companyId: 'co_abcdefghij', deals: [], registrations: [] }, issues: [] };

beforeEach(() => vi.clearAllMocks());

describe('DealsFileGone', () => {
  it('says the deals file is missing, what to do, and offers a new one', () => {
    render(<DealsFileGone recreate={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(COPY.DEALS_PROBLEM_GONE);
    expect(screen.getByText(COPY.DEALS_PROBLEM_GONE_TEXT)).toBeVisible();
    expect(screen.getByRole('button', START)).toBeEnabled();
  });

  it('uses a company server’s words, without Google Drive', () => {
    render(<StorageProvider storage="database"><DealsFileGone recreate={vi.fn()} /></StorageProvider>);
    expect(screen.getByText(copyFor('database').DEALS_PROBLEM_GONE_TEXT)).toBeVisible();
    expect(copyFor('database').DEALS_PROBLEM_GONE_TEXT).not.toContain('Drive');
  });

  it('shows the text but no button to a viewer, to someone who can’t change, and in a read-only page', () => {
    const { rerender } = render(<StorageProvider storage="database" viewer><DealsFileGone recreate={vi.fn()} /></StorageProvider>);
    expect(screen.getByText(copyFor('database').DEALS_PROBLEM_GONE_TEXT)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<DealsFileGone recreate={vi.fn()} canStart={false} />);
    expect(screen.getByText(COPY.DEALS_PROBLEM_GONE_TEXT)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('calls the action once, is disabled meanwhile, then runs onStarted', async () => {
    let finish: (value: typeof started) => void = () => {};
    const recreate = vi.fn(() => new Promise<typeof started>((resolve) => { finish = resolve; }));
    const onStarted = vi.fn();
    const user = userEvent.setup();
    render(<DealsFileGone recreate={recreate} onStarted={onStarted} />);
    await user.click(screen.getByRole('button', START));
    const pending = await screen.findByRole('button', { name: COPY.STARTING_NEW_DEALS_FILE });
    expect(pending).toBeDisabled();
    await user.click(pending);
    expect(recreate).toHaveBeenCalledTimes(1);
    expect(onStarted).not.toHaveBeenCalled();
    finish(started);
    await waitFor(() => expect(onStarted).toHaveBeenCalledTimes(1));
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it('stays busy until what onStarted starts has landed, not only until the action answers', async () => {
    let landed: () => void = () => {};
    const reading = new Promise<void>((resolve) => { landed = resolve; });
    const user = userEvent.setup();
    render(<DealsFileGone recreate={vi.fn(async () => started)} onStarted={() => reading} />);
    await user.click(screen.getByRole('button', START));
    await waitFor(() => expect(screen.getByRole('button', { name: COPY.STARTING_NEW_DEALS_FILE })).toBeDisabled());
    // The action has answered and the list is still being read: still busy.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByRole('button', { name: COPY.STARTING_NEW_DEALS_FILE })).toBeDisabled();
    landed();
    await waitFor(() => expect(screen.getByRole('button', START)).toBeEnabled());
  });

  it('refreshes the page when nothing else is to run', async () => {
    const user = userEvent.setup();
    render(<DealsFileGone recreate={vi.fn(async () => started)} />);
    await user.click(screen.getByRole('button', START));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
  });

  it('says why in a toast and gives the button back when it fails', async () => {
    const onStarted = vi.fn();
    const user = userEvent.setup();
    render(<DealsFileGone recreate={vi.fn(async () => ({ ok: false as const, error: 'unavailable' as const, message: 'Not now.' }))} onStarted={onStarted} />);
    await user.click(screen.getByRole('button', START));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith('Not now.'));
    expect(screen.getByRole('button', START)).toBeEnabled();
    expect(onStarted).not.toHaveBeenCalled();
  });

  it('says so and gives the button back when the server can’t be reached', async () => {
    const user = userEvent.setup();
    render(<DealsFileGone recreate={vi.fn(async () => { throw new Error('offline'); })} onStarted={vi.fn()} />);
    await user.click(screen.getByRole('button', START));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.ACTION_FAILED));
    expect(screen.getByRole('button', START)).toBeEnabled();
  });
});
