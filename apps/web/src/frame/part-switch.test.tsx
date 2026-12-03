// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ pathname: '/partners', push: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname, useRouter: () => ({ push: mocks.push }) }));

import { noteAnswered } from '@/proposals/waiting-store';
import { PreviewProvider } from '@/ui/preview';
import { NavLinks, ProposalsWaiting } from './nav-items';
import { resetPartForTests } from './part-store';

const parts = () => screen.getByRole('group', { name: 'Part of the app' });
const part = (name: 'Operations' | 'Strategy') => within(parts()).getByRole('button', { name });

beforeEach(() => {
  resetPartForTests();
  mocks.push.mockClear();
  mocks.pathname = '/partners';
});

describe('the switch between Operations and Strategy', () => {
  it('shows the page’s part as pressed and goes to the other part’s first page', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<NavLinks />);
    expect(part('Operations')).toHaveAttribute('aria-pressed', 'true');
    expect(part('Strategy')).toHaveAttribute('aria-pressed', 'false');
    await user.click(part('Strategy'));
    expect(mocks.push).toHaveBeenCalledWith('/overview');
    unmount();

    mocks.push.mockClear();
    mocks.pathname = '/markets';
    render(<NavLinks />);
    expect(part('Strategy')).toHaveAttribute('aria-pressed', 'true');
    await user.click(part('Operations'));
    expect(mocks.push).toHaveBeenCalledWith('/this-week');
  });

  it('does nothing on a click of the part shown', async () => {
    const user = userEvent.setup();
    render(<NavLinks />);
    await user.click(part('Operations'));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(part('Operations')).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the part on a page in both parts', () => {
    mocks.pathname = '/markets';
    const { rerender } = render(<NavLinks />);
    expect(part('Strategy')).toHaveAttribute('aria-pressed', 'true');
    for (const path of ['/guide', '/integrations', '/settings']) {
      mocks.pathname = path;
      rerender(<NavLinks />);
      expect(part('Strategy'), path).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('link', { name: 'Markets' }), path).toBeInTheDocument();
    }
  });

  it('starts as Operations on a fresh load', () => {
    mocks.pathname = '/settings';
    render(<NavLinks />);
    expect(part('Operations')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: 'Partners' })).toBeInTheDocument();
  });

  it('on a page in both parts, a click shows the other part’s links at once and goes to its first page', async () => {
    const user = userEvent.setup();
    mocks.pathname = '/guide';
    render(<NavLinks />);
    await user.click(part('Strategy'));
    expect(part('Strategy')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: 'Overview' })).toBeInTheDocument();
    expect(mocks.push).toHaveBeenCalledWith('/overview');
  });

  it('in Strategy, describes Operations by the count only while one shows, and hides the empty place', async () => {
    mocks.pathname = '/programs';
    const { unmount } = render(<NavLinks proposalsWaiting={<ProposalsWaiting count={0} />} />);
    expect(part('Operations')).not.toHaveAttribute('aria-describedby');
    // jsdom draws nothing: the empty place carries the class that hides it, so the word stays centered.
    expect(part('Operations').querySelector('span:empty')).toHaveClass('empty:hidden');
    unmount();

    render(<NavLinks proposalsWaiting={<ProposalsWaiting count={1} readAt="2026-11-28T09:00:00.000Z" />} />);
    await waitFor(() => expect(part('Operations')).toHaveAccessibleDescription('1 waits for your answer'));
    // Answered on this visit: the count goes, and the description with it.
    act(() => noteAnswered('prp_one'));
    await waitFor(() => expect(part('Operations')).not.toHaveAttribute('aria-describedby'));
  });

  it('is inert in a preview', async () => {
    const user = userEvent.setup();
    mocks.pathname = '/';
    render(<PreviewProvider pathname="/this-week"><NavLinks /></PreviewProvider>);
    // The landing page's picture shows Operations chosen, as its page (This week) is in Operations.
    expect(part('Operations')).toHaveAttribute('aria-pressed', 'true');
    expect(part('Operations')).toBeDisabled();
    expect(part('Strategy')).toBeDisabled();
    await user.click(part('Strategy'));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(part('Operations')).toHaveAttribute('aria-pressed', 'true');
  });
});
