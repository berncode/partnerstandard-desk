// @vitest-environment jsdom
// The business cases in the one view (partner access, part 2): the list of the cases shared with the person's company,
// and one case, shown exactly as its `/s` link shows it, read by its id and never by a token. Read only.
import { COPY } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OnePageCase } from '@/cases/one-page-case';
import { caseRow, caseView, viewOf } from './fixtures';
import type { ViewRead } from './view';

const state = vi.hoisted(() => ({
  list: vi.fn(),
  one: vi.fn(),
  ended: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
}));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: vi.fn(), partnerAccessDeps: () => ({ marker: 'access' }), shareDeps: () => ({ marker: 'share' }) }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()), listSharedCases: state.list, readSharedCase: state.one, endPartnerSession: state.ended,
}));
vi.mock('next/navigation', () => ({ redirect: state.redirect, notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn(), registerDeal: vi.fn() }));

const { CasesBody, CaseOfId } = await import('./cases-body');

const READ: Extract<ViewRead, { kind: 'ready' }> = {
  kind: 'ready', companyName: 'Contoso',
  view: viewOf({ kinds: ['deals', 'cases'], access: ['registerDeals', 'businessCase'], partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller' }, { partnerId: 'p_ref001', partnerType: 'referral' }] }),
  person: { kind: 'active', actor: { kind: 'partnerPerson', access: ['businessCase'], userId: 'u_anna' }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna Berg', sessionToken: 'tok' } as never,
};
const NOW = '2026-11-27T09:30:00.000Z';
const listOf = (cases = [caseRow()], now = NOW) => ({ ok: true, value: { cases, timeZone: 'Europe/Berlin', now } });

beforeEach(() => {
  state.list.mockReset().mockResolvedValue(listOf());
  state.one.mockReset().mockResolvedValue({ ok: true, value: caseView() });
  state.ended.mockReset();
  state.redirect.mockClear();
});

describe('CasesBody: the list', () => {
  it('the heading, and one row per case naming its partner type and the day it was shared, linking to the case', async () => {
    render(await CasesBody({ read: READ }));
    expect(state.list).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(screen.getByRole('heading', { level: 1, name: COPY.PARTNER_CASES_TITLE })).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]!).getByRole('link', { name: 'Reseller, shared 12 Nov 2026' })).toHaveAttribute('href', '/p/cases/bc_lit0000001');
    expect(state.one).not.toHaveBeenCalled();
  });

  it('the day is the owner’s time zone’s', async () => {
    state.list.mockResolvedValue(listOf([caseRow({ sharedAt: '2026-11-12T23:30:00.000Z' })]));
    render(await CasesBody({ read: READ }));
    expect(screen.getByRole('link', { name: 'Reseller, shared 13 Nov 2026' })).toBeInTheDocument();
  });

  it('no case shared yet: says so, and no list', async () => {
    state.list.mockResolvedValue(listOf([]));
    render(await CasesBody({ read: READ }));
    expect(screen.getByText(COPY.PARTNER_CASES_EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('rows of two partner types: a heading per type, in the order of Partners; rows of one type: none', async () => {
    state.list.mockResolvedValue(listOf([
      caseRow({ caseId: 'bc_lit0000002', partnerId: 'p_ref001', partnerType: 'referral', sharedAt: '2026-11-20T08:00:00.000Z' }),
      caseRow(),
    ]));
    const { unmount } = render(await CasesBody({ read: READ }));
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Reseller', 'Referral Partner']);
    expect(within(screen.getByRole('group', { name: 'Referral Partner' })).getByRole('link')).toHaveAttribute('href', '/p/cases/bc_lit0000002');
    unmount();
    state.list.mockResolvedValue(listOf([caseRow(), caseRow({ caseId: 'bc_lit0000003', sharedAt: '2026-11-01T08:00:00.000Z' })]));
    render(await CasesBody({ read: READ }));
    expect(screen.queryAllByRole('heading', { level: 2 })).toEqual([]);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('a row of a partner type the menu doesn’t name yet still shows, under its own heading', async () => {
    state.list.mockResolvedValue(listOf([caseRow(), caseRow({ caseId: 'bc_lit0000004', partnerId: 'p_oem001', partnerType: 'oem' })]));
    render(await CasesBody({ read: READ }));
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Reseller', 'OEM Partner']);
    expect(within(screen.getByRole('group', { name: 'OEM Partner' })).getByRole('link')).toHaveAttribute('href', '/p/cases/bc_lit0000004');
  });

  it('is keyed by the list’s own time, so a fresh read replaces what a page kept', async () => {
    const first = await CasesBody({ read: READ });
    state.list.mockResolvedValue(listOf([caseRow()], '2026-11-27T09:31:00.000Z'));
    const second = await CasesBody({ read: READ });
    expect((first as { key: string }).key).toBe(NOW);
    expect((second as { key: string }).key).toBe('2026-11-27T09:31:00.000Z');
  });

  it('forbidden: the session ends and the page goes to /p?access=off', async () => {
    state.list.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.FORBIDDEN });
    await expect(CasesBody({ read: READ })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });

  it('unavailable, or a store that throws: the plain note, never the store’s words, and the session stays', async () => {
    state.list.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing for anna@owner.example' });
    const { unmount } = render(await CasesBody({ read: READ }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).toBeNull();
    unmount();
    const { StoreFailure } = await import('@partner-desk/storage');
    state.list.mockRejectedValue(new StoreFailure('unavailable', 'Google kept failing.'));
    render(await CasesBody({ read: READ }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });
});

describe('CaseOfId: one case', () => {
  it('the one-pager of exactly the command’s view, read by its id with the share deps, Download PDF and the way back', async () => {
    const view = caseView();
    state.one.mockResolvedValue({ ok: true, value: view });
    const body = await CaseOfId({ read: READ, caseId: 'bc_lit0000001' });
    expect(state.one).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), { caseId: 'bc_lit0000001' }, { marker: 'share' });
    expect(renderToString(body)).toContain(renderToString(<OnePageCase view={view} />));
    render(body);
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.PARTNER_BACK_CASES })).toHaveAttribute('href', '/p/cases');
  });

  it('is read only, and its page holds no share link’s address and no token', async () => {
    const body = await CaseOfId({ read: READ, caseId: 'bc_lit0000001' });
    const html = renderToString(body);
    expect(html).not.toMatch(/\/s\//);
    render(body);
    expect(screen.queryAllByRole('textbox')).toEqual([]);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Download PDF']);
  });

  it.each([
    ['not_found', COPY.PARTNER_CASE_GONE],
    ['invalid', COPY.FIX_FIELDS],
  ])('%s: the same “no longer shared” note, with the way back, and the session stays', async (error, message) => {
    state.one.mockResolvedValue({ ok: false, error, message });
    render(await CaseOfId({ read: READ, caseId: 'bc_fab0000001' }));
    expect(screen.getByText(COPY.PARTNER_CASE_GONE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.PARTNER_BACK_CASES })).toHaveAttribute('href', '/p/cases');
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('unavailable, or a store that throws: the plain note, and the session stays', async () => {
    state.one.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing for anna@owner.example' });
    const { unmount } = render(await CaseOfId({ read: READ, caseId: 'bc_lit0000001' }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).toBeNull();
    unmount();
    const { ReconnectRequired } = await import('@partner-desk/storage');
    state.one.mockRejectedValue(new ReconnectRequired());
    render(await CaseOfId({ read: READ, caseId: 'bc_lit0000001' }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('forbidden: the session ends and the page goes to /p?access=off', async () => {
    state.one.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.FORBIDDEN });
    await expect(CaseOfId({ read: READ, caseId: 'bc_lit0000001' })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });
});
