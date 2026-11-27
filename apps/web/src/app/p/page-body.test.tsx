// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { pageOf, registration } from './fixtures';

const state = vi.hoisted(() => ({
  person: { kind: 'none' } as { kind: string; [key: string]: unknown },
  read: vi.fn(),
  ended: vi.fn(),
}));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: async () => state.person, partnerAccessDeps: () => ({ marker: 'access' }) }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()), readMyRegistrations: state.read, endPartnerSession: state.ended,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn(), registerDeal: vi.fn() }));

const active = (access: string[] = ['registerDeals'], over: Record<string, unknown> = {}) => ({
  kind: 'active', actor: { kind: 'partnerPerson', access, userId: 'u_anna' }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna Berg', sessionToken: 'tok', ...over,
});

const { PartnerPageBody } = await import('./page-body');
const show = async (search: Record<string, string> = {}) => render(await PartnerPageBody({ searchParams: Promise.resolve(search) }));

beforeEach(() => {
  state.person = { kind: 'none' };
  state.read.mockReset();
  state.ended.mockReset();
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
  ])('shows the note for %j above the form', async (search, note) => {
    await show(search);
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.getByLabelText('Work email')).toBeInTheDocument();
  });

  it('ignores any other value in the address', async () => {
    await show({ link: '<b>x</b>', signed: 'yes' });
    expect(screen.queryByText(/work any more|stopped working|signed out/)).toBeNull();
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

  it('an active session with the tick reads the page with the session’s deps and actor, and shows Register a deal', async () => {
    state.person = active();
    state.read.mockResolvedValue({ ok: true, value: pageOf({ registrations: [registration()] }) });
    await show();
    expect(state.read).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(screen.getByRole('heading', { level: 1, name: 'Register a deal with Contoso' })).toBeInTheDocument();
    expect(screen.getByText('Signed in as Lena Ortiz, Litware Group.')).toBeInTheDocument();
    expect(screen.getByText('Northwind')).toBeInTheDocument();
    expect(screen.queryByLabelText('Work email')).toBeNull();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('names the owner when the company has no name yet', async () => {
    state.person = active(['registerDeals'], { ourName: '' });
    state.read.mockResolvedValue({ ok: true, value: pageOf() });
    await show();
    expect(screen.getByRole('heading', { level: 1, name: 'Register a deal with Anna Berg' })).toBeInTheDocument();
  });

  it('a person with no tick sees that nothing is shared and Sign out; nothing is read and the session stays', async () => {
    state.person = active([]);
    await show();
    expect(screen.getByText('Nothing is shared with you right now.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(state.read).not.toHaveBeenCalled();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('forbidden with the tick means the access is gone: says so, ends the session, shows the sign-in form', async () => {
    state.person = active();
    state.read.mockResolvedValue({ ok: false, error: 'forbidden', message: 'No.' });
    await show();
    expect(screen.getByText(COPY.PARTNER_ACCESS_OFF)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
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
