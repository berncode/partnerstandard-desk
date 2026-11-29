// @vitest-environment jsdom
// The Deals page of the one view: Register deals, See all shared deals, or both on one page with the company's list
// rendered once. It reads only what the ticks open, and a failure never ends the session unless it is `forbidden`.
import type { ViewRead } from './view';
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageOf, registration, sharedDeal, sharedOf, viewOf } from './fixtures';

const state = vi.hoisted(() => ({
  mine: vi.fn(),
  shared: vi.fn(),
  ended: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
}));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: vi.fn(), partnerAccessDeps: () => ({ marker: 'access' }) }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()), readMyRegistrations: state.mine, readSharedDeals: state.shared, endPartnerSession: state.ended,
}));
vi.mock('next/navigation', () => ({ redirect: state.redirect, notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn(), registerDeal: vi.fn() }));

const { DealsBody } = await import('./deals-body');

const readOf = (access: string[]): Extract<ViewRead, { kind: 'ready' }> => ({
  kind: 'ready', companyName: 'Contoso', view: viewOf({ access: access as never }),
  person: { kind: 'active', actor: { kind: 'partnerPerson', access, userId: 'u_anna' }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna Berg', sessionToken: 'tok' } as never,
});
const show = async (access: string[]) => render(await DealsBody({ read: readOf(access) }));

beforeEach(() => {
  state.mine.mockReset().mockResolvedValue({ ok: true, value: pageOf({ registrations: [registration()] }) });
  state.shared.mockReset().mockResolvedValue({ ok: true, value: sharedOf() });
  state.ended.mockReset();
  state.redirect.mockClear();
});

describe('DealsBody', () => {
  it('with both ticks: the form, and the company’s list exactly once, read for the session’s person', async () => {
    await show(['registerDeals', 'sharedDeals']);
    expect(state.mine).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(state.shared).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(screen.getByRole('heading', { level: 1, name: 'Register a deal with Contoso' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Deals we work on together' })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Registrations from Litware Group' })).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Your registrations' })).toBeNull();
  });

  it('with See all shared deals only: no form, and the list once under its heading', async () => {
    await show(['sharedDeals']);
    expect(state.mine).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Deals we work on together' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Deals we work on together' })).toHaveLength(1);
    expect(screen.getByText('Northwind')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('with Register deals only: part 1’s page, and the shared deals are never read', async () => {
    await show(['registerDeals']);
    expect(state.shared).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Register a deal with Contoso' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Your registrations' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Deals we work on together' })).toBeNull();
  });

  it.each([
    [['registerDeals'], 'mine'],
    [['sharedDeals'], 'shared'],
    [['registerDeals', 'sharedDeals'], 'shared'],
  ] as const)('forbidden (%j, from %s): the session ends and the page goes to /p?access=off', async (access, from) => {
    state[from].mockResolvedValue({ ok: false, error: 'forbidden', message: 'No.' });
    await expect(DealsBody({ read: readOf([...access]) })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });

  it('shared deals that cannot be read: the plain note, never the store’s words, and the session stays', async () => {
    state.shared.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing for anna@owner.example' });
    await show(['sharedDeals']);
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).toBeNull();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('a store that throws reads as unavailable, and the session stays', async () => {
    const { StoreFailure } = await import('@partner-desk/storage');
    state.shared.mockRejectedValue(new StoreFailure('unavailable', 'Google kept failing.'));
    await show(['sharedDeals']);
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('registrations that cannot be read: part 1’s note for the register part', async () => {
    state.mine.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE });
    await show(['registerDeals']);
    expect(screen.getByText(COPY.REGISTER_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('with both ticks and the registrations unreadable: part 1’s note for the register part, and the company’s list still shows', async () => {
    state.mine.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE });
    await show(['registerDeals', 'sharedDeals']);
    expect(screen.getByText(COPY.REGISTER_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(screen.getAllByRole('heading', { name: 'Deals we work on together' })).toHaveLength(1);
    expect(screen.getByText('Northwind')).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('with both ticks and the shared list unreadable: the form stays, with the plain note where the list goes', async () => {
    state.shared.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.PARTNER_VIEW_UNAVAILABLE });
    await show(['registerDeals', 'sharedDeals']);
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Deals we work on together' })).toHaveLength(1);
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  describe('the headings nest, without a jump', () => {
    const levels = () => screen.getAllByRole('heading').map((h) => `${h.tagName} ${h.textContent}`);
    const twoTypes = () => sharedOf({ deals: [sharedDeal(), sharedDeal({ id: 'd_bbbbbb', partnerId: 'p_ref001', customer: 'Contoso Retail' })] });

    it('with both ticks: the page’s h1, the section’s h2, and the company’s registrations an h3 inside it', async () => {
      await show(['registerDeals', 'sharedDeals']);
      expect(screen.getByRole('heading', { level: 2, name: 'Deals we work on together' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 3, name: 'Registrations from Litware Group' })).toBeInTheDocument();
    });

    it('with both ticks and two partner types: the types are h3 under the section’s h2', async () => {
      state.shared.mockResolvedValue({ ok: true, value: twoTypes() });
      await show(['registerDeals', 'sharedDeals']);
      expect(levels()).toEqual([
        'H1 Register a deal with Contoso', 'H2 Deals we work on together', 'H3 Reseller', 'H3 Referral Partner', 'H3 Registrations from Litware Group',
      ]);
    });

    it('with See all shared deals alone and two partner types: h1, then the types and the registrations as h2', async () => {
      state.shared.mockResolvedValue({ ok: true, value: twoTypes() });
      await show(['sharedDeals']);
      expect(levels()).toEqual(['H1 Deals we work on together', 'H2 Reseller', 'H2 Referral Partner', 'H2 Registrations from Litware Group']);
    });

    it('with both ticks and the registrations unreadable: the section’s h2, then the company’s registrations as h3', async () => {
      state.mine.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.REGISTER_UNAVAILABLE });
      await show(['registerDeals', 'sharedDeals']);
      expect(levels()).toEqual(['H1 Register a deal with Contoso', 'H2 Deals we work on together', 'H3 Registrations from Litware Group']);
    });
  });
});
