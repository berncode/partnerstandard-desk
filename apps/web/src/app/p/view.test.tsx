// @vitest-environment jsdom
// The one view's frame and menu at /p (partner access, part 2): only what is ticked shows, the current entry is marked
// for assistive technology, a page kept alive follows fresh props, and an address of a kind not held says so in the frame.
import { COPY } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { viewOf } from './fixtures';

const state = vi.hoisted(() => ({
  person: { kind: 'none' } as { kind: string; [key: string]: unknown },
  view: vi.fn(),
  ended: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
}));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: async () => state.person, partnerAccessDeps: () => ({ marker: 'access' }) }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()), readPartnerView: state.view, endPartnerSession: state.ended,
}));
vi.mock('next/navigation', () => ({ redirect: state.redirect, notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn(), registerDeal: vi.fn() }));

const { ViewFrame } = await import('./view');
const { ViewMenu } = await import('./menu');
const { KindPage } = await import('./kinds');

const active = () => ({
  kind: 'active', actor: { kind: 'partnerPerson', access: ['registerDeals'], userId: 'u_anna' }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna Berg', sessionToken: 'tok',
});

beforeEach(() => {
  state.person = { kind: 'none' };
  state.view.mockReset();
  state.ended.mockReset();
  state.redirect.mockClear();
});

describe('ViewFrame', () => {
  it('with one kind: who is signed in and Sign out, and no menu row', () => {
    render(<ViewFrame view={viewOf()} current="deals"><h1>Inside</h1></ViewFrame>);
    expect(screen.getByText('Signed in as Lena Ortiz, Litware Group.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Your page' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Inside' })).toBeInTheDocument();
  });

  it('with two kinds: a navigation "Your page" with a link per kind in the menu’s order, the current one marked', () => {
    render(<ViewFrame view={viewOf({ kinds: ['deals', 'plan'] })} current="plan"><p>Inside</p></ViewFrame>);
    const nav = screen.getByRole('navigation', { name: 'Your page' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Deals', 'Mutual Action Plan']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/p/deals', '/p/plan']);
    expect(links[1]).toHaveAttribute('aria-current', 'page');
    expect(links[0]).not.toHaveAttribute('aria-current');
  });

  it('on the landing (no current entry) the frame draws no menu row: the landing lists the kinds itself', () => {
    render(<ViewFrame view={viewOf({ kinds: ['deals', 'cases'] })} current={null}><p>Inside</p></ViewFrame>);
    expect(screen.queryByRole('navigation', { name: 'Your page' })).toBeNull();
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  it('follows fresh props: a kind no longer held leaves the menu', () => {
    const { rerender } = render(<ViewFrame view={viewOf({ kinds: ['deals', 'cases'] })} current="deals"><p>Inside</p></ViewFrame>);
    expect(screen.getByRole('link', { name: 'Business case' })).toHaveAttribute('href', '/p/cases');
    rerender(<ViewFrame view={viewOf({ kinds: ['deals'] })} current="deals"><p>Inside</p></ViewFrame>);
    expect(screen.queryByRole('link', { name: 'Business case' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Your page' })).toBeNull();
  });
});

describe('ViewMenu', () => {
  it('the landing: the heading names the company, then one row per kind with its line below', () => {
    render(<ViewMenu view={viewOf({ kinds: ['deals', 'cases', 'reviews'], access: ['registerDeals', 'businessCase', 'reviewSummaries'] })} companyName="Contoso" />);
    expect(screen.getByRole('heading', { level: 1, name: 'What Contoso shares with you' })).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByRole('link', { name: 'Deals' })).toHaveAttribute('href', '/p/deals');
    expect(within(rows[0]!).getByText('Register a deal and see the answers.')).toBeInTheDocument();
    expect(within(rows[1]!).getByRole('link', { name: 'Business case' })).toHaveAttribute('href', '/p/cases');
    expect(within(rows[1]!).getByText('The business cases shared with you.')).toBeInTheDocument();
    expect(within(rows[2]!).getByRole('link', { name: 'Reviews' })).toHaveAttribute('href', '/p/reviews');
    expect(within(rows[2]!).getByText('The summaries of your reviews.')).toBeInTheDocument();
  });

  it('the Deals line follows the ticks, and the plan has its own', () => {
    const { rerender } = render(<ViewMenu view={viewOf({ kinds: ['deals', 'plan'], access: ['sharedDeals'] })} companyName="Contoso" />);
    expect(screen.getByText('Every deal you work on together.')).toBeInTheDocument();
    expect(screen.getByText('The plan you work on together.')).toBeInTheDocument();
    rerender(<ViewMenu view={viewOf({ kinds: ['deals', 'plan'], access: ['registerDeals', 'sharedDeals'] })} companyName="Contoso" />);
    expect(screen.getByText('Register a deal, and see every deal you work on together.')).toBeInTheDocument();
  });

  it('each row’s line describes its link, so a screen reader hears it with the link', () => {
    render(<ViewMenu view={viewOf({ kinds: ['deals', 'plan', 'cases'], access: ['registerDeals', 'businessCase'] })} companyName="Contoso" />);
    expect(screen.getByRole('link', { name: 'Deals' })).toHaveAccessibleDescription('Register a deal and see the answers.');
    expect(screen.getByRole('link', { name: 'Mutual Action Plan' })).toHaveAccessibleDescription('The plan you work on together.');
    expect(screen.getByRole('link', { name: 'Business case' })).toHaveAccessibleDescription('The business cases shared with you.');
  });
});

describe('KindPage', () => {
  it('a kind the person does not hold: the frame and the not-shared note, and the body is never called', async () => {
    state.person = active();
    state.view.mockResolvedValue({ ok: true, value: viewOf({ kinds: ['plan', 'cases'], access: ['businessCase'] }) });
    const body = vi.fn(async () => <p>Deals here</p>);
    render(await KindPage({ kind: 'deals', body }));
    expect(screen.getByText(COPY.PARTNER_VIEW_NOT_SHARED)).toBeInTheDocument();
    // As every note of the view (`ViewNote`): the kind's name as the heading, and the sentence announced.
    expect(screen.getByRole('heading', { level: 1, name: 'Deals' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(COPY.PARTNER_VIEW_NOT_SHARED);
    expect(screen.getByText('Signed in as Lena Ortiz, Litware Group.')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Your page' })).toBeInTheDocument();
    expect(body).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('a kind held: the frame, the current entry marked, and the body read for the session’s person', async () => {
    state.person = active();
    state.view.mockResolvedValue({ ok: true, value: viewOf({ kinds: ['deals', 'cases'] }) });
    const body = vi.fn(async () => <p>Deals here</p>);
    render(await KindPage({ kind: 'deals', body }));
    expect(state.view).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(screen.getByText('Deals here')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Deals' })).toHaveAttribute('aria-current', 'page');
    expect(body).toHaveBeenCalledWith({ read: expect.objectContaining({ kind: 'ready', companyName: 'Contoso', person: expect.objectContaining({ sessionToken: 'tok' }) }) });
  });

  it('names the owner when the company has no name yet', async () => {
    state.person = { ...active(), ourName: '' };
    state.view.mockResolvedValue({ ok: true, value: viewOf() });
    const body = vi.fn(async () => <p>Deals here</p>);
    await KindPage({ kind: 'deals', body });
    expect(body).toHaveBeenCalledWith({ read: expect.objectContaining({ companyName: 'Anna Berg' }) });
  });

  it('a menu that cannot be read: the plain note, and the session stays', async () => {
    state.person = active();
    state.view.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE });
    const body = vi.fn();
    render(await KindPage({ kind: 'deals', body }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(body).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('a store that throws reads as unavailable too, never an error page, and the session stays', async () => {
    const { ReconnectRequired } = await import('@partner-desk/storage');
    state.person = active();
    state.view.mockRejectedValue(new ReconnectRequired());
    render(await KindPage({ kind: 'deals', body: vi.fn() }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('forbidden: the session ends and the page goes to /p?access=off', async () => {
    state.person = active();
    state.view.mockResolvedValue({ ok: false, error: 'forbidden', message: 'No.' });
    await expect(KindPage({ kind: 'deals', body: vi.fn() })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });

  it.each([
    [{ kind: 'off' }, '/p?access=off'],
    [{ kind: 'expired' }, '/p?session=ended'],
    [{ kind: 'none' }, '/p'],
  ])('signed out (%j) goes to %s, and reads nothing', async (person, to) => {
    state.person = person;
    await expect(KindPage({ kind: 'deals', body: vi.fn() })).rejects.toThrow(`redirect ${to}`);
    expect(state.view).not.toHaveBeenCalled();
  });
});
