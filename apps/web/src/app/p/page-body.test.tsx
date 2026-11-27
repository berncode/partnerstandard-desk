// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ person: { kind: 'none' } as { kind: string } }));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: async () => state.person }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn() }));

const { PartnerPageBody } = await import('./page-body');
const show = async (search: Record<string, string> = {}) => render(await PartnerPageBody({ searchParams: Promise.resolve(search) }));

beforeEach(() => { state.person = { kind: 'none' }; });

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

  it('an active session shows the placeholder page and Sign out, no form', async () => {
    state.person = { kind: 'active' };
    await show();
    expect(screen.getByRole('heading', { name: COPY.PARTNER_PAGE_TITLE })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Work email')).toBeNull();
  });
});
