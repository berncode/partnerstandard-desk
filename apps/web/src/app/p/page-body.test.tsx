// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { pageOf, registration, viewOf } from './fixtures';

const state = vi.hoisted(() => ({
  person: { kind: 'none' } as { kind: string; [key: string]: unknown },
  read: vi.fn(),
  view: vi.fn(),
  shared: vi.fn(),
  ended: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
}));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: async () => state.person, partnerAccessDeps: () => ({ marker: 'access' }) }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()),
  readMyRegistrations: state.read, readPartnerView: state.view, readSharedDeals: state.shared, endPartnerSession: state.ended,
}));
vi.mock('next/navigation', () => ({ redirect: state.redirect, notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn(), registerDeal: vi.fn() }));

const active = (access: string[] = ['registerDeals'], over: Record<string, unknown> = {}) => ({
  kind: 'active', actor: { kind: 'partnerPerson', access, userId: 'u_anna' }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna Berg', sessionToken: 'tok', ...over,
});

const { PartnerPageBody } = await import('./page-body');
const show = async (search: Record<string, string> = {}) => render(await PartnerPageBody({ searchParams: Promise.resolve(search) }));

beforeEach(() => {
  state.person = { kind: 'none' };
  state.read.mockReset();
  state.view.mockReset().mockResolvedValue({ ok: true, value: viewOf() });
  state.shared.mockReset();
  state.ended.mockReset();
  state.redirect.mockClear();
});

describe('the /p page', () => {
  it('without a session: the heading, the field and the button', async () => {
    await show();
    expect(screen.getByRole('heading', { name: 'Sign in with your link' })).toBeInTheDocument();
    expect(screen.getByText(COPY.PARTNER_SIGN_IN_TEXT)).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send me a link' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it.each([
    [{ link: 'invalid' }, 'That link doesn’t work any more. Ask for a new one below.'],
    [{ link: 'expired' }, 'Your link wasn’t used for 90 days, so it stopped working. Ask for a new one below.'],
    [{ signed: 'out' }, 'You’re signed out.'],
    [{ access: 'off' }, 'Your access was turned off. Ask your contact if you think this is a mistake.'],
    [{ session: 'ended' }, 'You were signed out. Open the link in your email again, or ask for a new one below.'],
  ])('shows the note for %j above the form', async (search, note) => {
    await show(search);
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toBeInTheDocument();
  });

  it('ignores any other value in the address', async () => {
    await show({ link: '<b>x</b>', signed: 'yes', session: 'over' });
    expect(screen.queryByText(/work any more|stopped working|signed out/i)).toBeNull();
  });

  it('a session that is off shows the access-off note, and the form to ask again', async () => {
    state.person = { kind: 'off' };
    await show();
    expect(screen.getByText('Your access was turned off. Ask your contact if you think this is a mistake.')).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toBeInTheDocument();
  });

  it('an ended session says so and makes no claim about the link, with the form', async () => {
    state.person = { kind: 'expired' };
    await show();
    expect(screen.getByText('You were signed out. Open the link in your email again, or ask for a new one below.')).toBeInTheDocument();
    expect(screen.queryByText(/90 days|stopped working/)).toBeNull();
    expect(screen.getByLabelText('Work email')).toBeInTheDocument();
  });

  it('one kind, Deals with Register deals: the register page in place at /p, read with the session’s deps and actor', async () => {
    state.person = active();
    state.read.mockResolvedValue({ ok: true, value: pageOf({ registrations: [registration()] }) });
    await show();
    expect(state.view).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(state.read).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(screen.getByRole('heading', { level: 1, name: 'Register a deal with Contoso' })).toBeInTheDocument();
    expect(screen.getByText('Signed in as Lena Ortiz, Litware Group.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.getByText('Northwind')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Your page' })).toBeNull();
    expect(screen.queryByLabelText('Work email')).toBeNull();
    expect(state.shared).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('names the owner when the company has no name yet', async () => {
    state.person = active(['registerDeals'], { ourName: '' });
    state.read.mockResolvedValue({ ok: true, value: pageOf() });
    await show();
    expect(screen.getByRole('heading', { level: 1, name: 'Register a deal with Anna Berg' })).toBeInTheDocument();
  });

  it('two kinds: the menu once, with no menu row above it, and no register form; nothing of a kind is read', async () => {
    state.person = active();
    state.view.mockResolvedValue({ ok: true, value: viewOf({ kinds: ['deals', 'plan'] }) });
    await show();
    expect(screen.getByRole('heading', { level: 1, name: 'What Contoso shares with you' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Your page' })).toBeNull();
    expect(screen.getAllByRole('link').map((l) => l.textContent)).toEqual(['Deals', 'Mutual Action Plan']);
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(state.read).not.toHaveBeenCalled();
    expect(state.shared).not.toHaveBeenCalled();
  });

  it('one kind whose page is not built yet: the menu', async () => {
    state.person = active([]);
    state.view.mockResolvedValue({ ok: true, value: viewOf({ kinds: ['cases'], access: ['businessCase'] }) });
    await show();
    expect(screen.getByRole('heading', { level: 1, name: 'What Contoso shares with you' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Business case' })).toHaveAttribute('href', '/p/cases');
  });

  it('a person with nothing ticked sees that nothing is shared and Sign out; nothing else is read and the session stays', async () => {
    state.person = active([]);
    state.view.mockResolvedValue({ ok: true, value: viewOf({ kinds: [], access: [] }) });
    await show();
    expect(screen.getByText('Nothing is shared with you right now.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(state.read).not.toHaveBeenCalled();
    expect(state.shared).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('forbidden from the menu means the access is gone: says so, ends the session, shows the sign-in form', async () => {
    state.person = active();
    state.view.mockResolvedValue({ ok: false, error: 'forbidden', message: 'No.' });
    await show();
    expect(screen.getByText(COPY.PARTNER_ACCESS_OFF)).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
    expect(state.read).not.toHaveBeenCalled();
  });

  it('forbidden from the registrations ends the session too, and goes to /p?access=off', async () => {
    state.person = active();
    state.read.mockResolvedValue({ ok: false, error: 'forbidden', message: 'No.' });
    await expect(show()).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });

  it('a menu that cannot be read says so with Sign out, keeps the session, and never the owner’s words', async () => {
    state.person = active();
    state.view.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google says the token for anna@owner.example is revoked' });
    await show();
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/revoked/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('a Deals file that cannot be used says registering does not work, keeps the session, and never the owner’s words', async () => {
    state.person = active();
    state.read.mockResolvedValue({ ok: false, error: 'auth_expired', message: 'Google says the token for anna@owner.example is revoked' });
    await show();
    expect(screen.getByText(COPY.REGISTER_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/revoked/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });
});
