// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ pathname: '/partners' }));
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname, useRouter: () => ({ push: vi.fn() }) }));

import { noteAnswered } from '@/proposals/waiting-store';
import { isCurrent, NavLinks, partOfPath, ProposalsWaiting } from './nav-items';
import { resetPartForTests } from './part-store';

beforeEach(() => resetPartForTests());

describe('isCurrent', () => {
  it('matches a page and the pages under it, not a lookalike', () => {
    expect(isCurrent('/markets', '/markets')).toBe(true);
    expect(isCurrent('/markets/abc', '/markets')).toBe(true);
    expect(isCurrent('/marketsplace', '/markets')).toBe(false);
  });
});

describe('partOfPath', () => {
  it('finds the part of a page and of the pages under it, and none for a page in both', () => {
    for (const path of ['/overview', '/markets/m_1/pipeline', '/programs/new', '/operating-models/channel']) expect(partOfPath(path), path).toBe('strategy');
    for (const path of ['/this-week', '/partners/a_1', '/plans/map_1/review', '/deals']) expect(partOfPath(path), path).toBe('operations');
    for (const path of ['/guide', '/settings', '/integrations', '/company-facts', '/call-guide']) expect(partOfPath(path), path).toBeNull();
  });
});

describe('NavLinks', () => {
  it('lists Operations’ pages, then the guides, Company facts, Integrations and Settings, on a page of Operations', () => {
    mocks.pathname = '/partners';
    render(<NavLinks />);
    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(Array.from(nav.querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual([
      '/this-week', '/partners', '/business-cases', '/plans', '/deals', '/reviews', '/guide', '/call-guide', '/company-facts', '/integrations', '/settings',
    ]);
    expect(nav).not.toHaveTextContent('Ecosystem');
    expect(nav).toHaveTextContent('Guides');
  });

  it('lists Strategy’s pages on a page of Strategy', () => {
    mocks.pathname = '/markets/m_aaaaaaaaaa';
    render(<NavLinks />);
    expect(Array.from(screen.getByRole('navigation', { name: 'Main menu' }).querySelectorAll('a')).map((a) => a.getAttribute('href'))).toEqual([
      '/overview', '/markets', '/programs', '/operating-models', '/guide', '/call-guide', '/company-facts', '/integrations', '/settings',
    ]);
  });

  it('marks the page you are on', () => {
    mocks.pathname = '/markets/abc';
    render(<NavLinks />);
    expect(screen.getByRole('link', { name: 'Markets' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Programs' })).not.toHaveAttribute('aria-current');
  });

  it('marks Programs on the overview, on Add a program and on any program’s page', () => {
    for (const path of ['/programs', '/programs/new', '/programs/pg_bbbbbbbbbb/money']) {
      mocks.pathname = path;
      const { unmount } = render(<NavLinks />);
      expect(screen.getByRole('link', { name: 'Programs' })).toHaveAttribute('aria-current', 'page');
      unmount();
    }
  });

  it('marks Operating models on the list and on a model’s page, and not Programs', () => {
    for (const path of ['/operating-models', '/operating-models/channel']) {
      mocks.pathname = path;
      const { unmount } = render(<NavLinks />);
      expect(screen.getByRole('link', { name: 'Operating models' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('link', { name: 'Programs' })).not.toHaveAttribute('aria-current');
      unmount();
    }
  });

  it('marks Business cases on the page, on New case and on any case', () => {
    for (const path of ['/business-cases', '/business-cases/new', '/business-cases/case_aaaaaaaaaaaa/offer']) {
      mocks.pathname = path;
      const { unmount } = render(<NavLinks />);
      expect(screen.getByRole('link', { name: 'Business cases' })).toHaveAttribute('aria-current', 'page');
      unmount();
    }
  });

  it('marks Mutual Action Plans on the page, on a MAP and on its guided steps', () => {
    for (const path of ['/plans', '/plans/map_aaaaaaaaaa', '/plans/map_aaaaaaaaaa/start']) {
      mocks.pathname = path;
      const { unmount } = render(<NavLinks />);
      expect(screen.getByRole('link', { name: 'Mutual Action Plans' })).toHaveAttribute('aria-current', 'page');
      unmount();
    }
  });

  it('the sidebar shows 3 beside This week, and nothing at 0', () => {
    mocks.pathname = '/partners';
    const { unmount } = render(<NavLinks proposalsWaiting={<ProposalsWaiting count={3} />} />);
    const week = screen.getByRole('link', { name: 'This week' });
    expect(within(week).getByText('3')).toBeVisible();
    expect(week).toHaveAccessibleDescription('3 wait for your answer');
    // Only beside This week: not on the switch's Operations as well.
    expect(screen.getByRole('link', { name: 'Partners' })).toHaveTextContent(/^Partners$/);
    expect(screen.getByRole('button', { name: 'Operations' })).toHaveTextContent(/^Operations$/);
    unmount();

    render(<NavLinks proposalsWaiting={<ProposalsWaiting count={0} />} />);
    expect(screen.getByRole('link', { name: 'This week' })).toHaveTextContent(/^This week$/);
    expect(screen.getByRole('link', { name: 'This week' })).not.toHaveAccessibleDescription(/wait/);
  });

  it('says 1 waits for your answer for one', () => {
    render(<NavLinks proposalsWaiting={<ProposalsWaiting count={1} />} />);
    expect(screen.getByRole('link', { name: 'This week' })).toHaveAccessibleDescription('1 waits for your answer');
  });

  it('in Strategy, reads the count out on the Operations button', () => {
    mocks.pathname = '/programs';
    render(<NavLinks proposalsWaiting={<ProposalsWaiting count={3} />} />);
    expect(screen.getByRole('button', { name: 'Operations' })).toHaveAccessibleDescription('3 wait for your answer');
    expect(screen.getByRole('button', { name: 'Strategy' })).not.toHaveAccessibleDescription(/wait/);
  });

  it('an answer keeps the count down when the phone menu mounts the count again, until a new count is read', () => {
    const first = render(<ProposalsWaiting count={3} readAt="2026-11-04T09:00:00.000Z" />);
    act(() => noteAnswered('prp_one'));
    expect(first.container).toHaveTextContent(/^22 wait for your answer$/);
    // The phone menu's panel mounts its own count each time it opens: the answer still counts.
    const again = render(<ProposalsWaiting count={3} readAt="2026-11-04T09:00:00.000Z" />);
    expect(again.container).toHaveTextContent(/^22 wait for your answer$/);
    first.unmount();
    again.unmount();
    // A new read from the server holds the answer already.
    const fresh = render(<ProposalsWaiting count={2} readAt="2026-11-04T09:05:00.000Z" />);
    expect(fresh.container).toHaveTextContent(/^22 wait for your answer$/);
  });
});
