// @vitest-environment jsdom
// The review summaries in the one view (partner access, part 2): the list of the summaries the company sent, newest
// held first, and one summary, shown exactly as its `/r` link shows it, read by its MAP and review ids and never by a
// token. Read only.
import { COPY } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SummaryPage } from '@/app/r/[token]/summary-view';
import { summaryRow, summaryView, viewOf } from './fixtures';
import type { ViewRead } from './view';

const state = vi.hoisted(() => ({
  list: vi.fn(),
  one: vi.fn(),
  ended: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
}));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: vi.fn(), partnerAccessDeps: () => ({ marker: 'access' }), shareDeps: () => ({ marker: 'share' }) }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()), listSentSummaries: state.list, readSentSummary: state.one, endPartnerSession: state.ended,
}));
vi.mock('next/navigation', () => ({ redirect: state.redirect, notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('./actions', () => ({ requestPartnerLink: vi.fn(), leavePartnerPage: vi.fn(), registerDeal: vi.fn() }));

const { ReviewsBody, SummaryOfReview } = await import('./reviews-body');

const READ: Extract<ViewRead, { kind: 'ready' }> = {
  kind: 'ready', companyName: 'Contoso',
  view: viewOf({ kinds: ['deals', 'reviews'], access: ['registerDeals', 'reviewSummaries'], partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller' }, { partnerId: 'p_ref001', partnerType: 'referral' }] }),
  person: { kind: 'active', actor: { kind: 'partnerPerson', access: ['reviewSummaries'], userId: 'u_anna' }, deps: { marker: 'deps' }, ourName: 'Contoso', ownerName: 'Anna Berg', sessionToken: 'tok' } as never,
};
const NOW = '2026-11-27T09:30:00.000Z';
const listOf = (summaries = [summaryRow()], now = NOW) => ({ ok: true, value: { summaries, timeZone: 'Europe/Berlin', now } });
const MAP = 'map_lit0000001';
const REVIEW = 'rv_lit0000001';

beforeEach(() => {
  state.list.mockReset().mockResolvedValue(listOf());
  state.one.mockReset().mockResolvedValue({ ok: true, value: summaryView() });
  state.ended.mockReset();
  state.redirect.mockClear();
});

describe('ReviewsBody: the list', () => {
  it('the heading, and one row per summary: when the review was held, linking to it, and when the summary was sent', async () => {
    render(await ReviewsBody({ read: READ }));
    expect(state.list).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), {});
    expect(screen.getByRole('heading', { level: 1, name: COPY.PARTNER_REVIEWS_TITLE })).toBeInTheDocument();
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    const link = within(rows[0]!).getByRole('link', { name: 'Review held on 20 Nov 2026' });
    expect(link).toHaveAttribute('href', `/p/reviews/${MAP}/${REVIEW}`);
    expect(link).toHaveAccessibleDescription('Summary sent 21 Nov 2026');
    expect(state.one).not.toHaveBeenCalled();
  });

  it('newest held first, as the command answers, and the day sent is the owner’s time zone’s', async () => {
    state.list.mockResolvedValue(listOf([
      summaryRow({ reviewId: 'rv_lit0000002', heldOn: '2026-11-20', sentAt: '2026-11-20T23:30:00.000Z' }),
      summaryRow({ reviewId: 'rv_lit0000001', heldOn: '2026-08-14', sentAt: '2026-08-15T09:00:00.000Z' }),
    ]));
    render(await ReviewsBody({ read: READ }));
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual(['Review held on 20 Nov 2026', 'Review held on 14 Aug 2026']);
    expect(links[0]).toHaveAccessibleDescription('Summary sent 21 Nov 2026');
    expect(links[1]).toHaveAccessibleDescription('Summary sent 15 Aug 2026');
  });

  it('no summary sent yet: says so, and no list', async () => {
    state.list.mockResolvedValue(listOf([]));
    render(await ReviewsBody({ read: READ }));
    expect(screen.getByText(COPY.PARTNER_REVIEWS_EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('rows of two partner types: a heading per type, in the order of Partners; rows of one type: none', async () => {
    state.list.mockResolvedValue(listOf([
      summaryRow({ mapId: 'map_lit0000002', reviewId: 'rv_lit0000009', partnerId: 'p_ref001', partnerType: 'referral', heldOn: '2026-11-25' }),
      summaryRow(),
    ]));
    const { unmount } = render(await ReviewsBody({ read: READ }));
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Reseller', 'Referral Partner']);
    expect(within(screen.getByRole('group', { name: 'Referral Partner' })).getByRole('link')).toHaveAttribute('href', '/p/reviews/map_lit0000002/rv_lit0000009');
    unmount();
    state.list.mockResolvedValue(listOf([summaryRow(), summaryRow({ reviewId: 'rv_lit0000002', heldOn: '2026-08-14' })]));
    render(await ReviewsBody({ read: READ }));
    expect(screen.queryAllByRole('heading', { level: 2 })).toEqual([]);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('a row of a partner type the menu doesn’t name yet still shows, under its own heading', async () => {
    state.list.mockResolvedValue(listOf([summaryRow(), summaryRow({ mapId: 'map_oem0000001', reviewId: 'rv_oem0000001', partnerId: 'p_oem001', partnerType: 'oem' })]));
    render(await ReviewsBody({ read: READ }));
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Reseller', 'OEM Partner']);
    expect(within(screen.getByRole('group', { name: 'OEM Partner' })).getByRole('link')).toHaveAttribute('href', '/p/reviews/map_oem0000001/rv_oem0000001');
  });

  it('is keyed by the list’s own time, so a fresh read replaces what a page kept', async () => {
    const first = await ReviewsBody({ read: READ });
    state.list.mockResolvedValue(listOf([summaryRow()], '2026-11-27T09:31:00.000Z'));
    const second = await ReviewsBody({ read: READ });
    expect((first as { key: string }).key).toBe(NOW);
    expect((second as { key: string }).key).toBe('2026-11-27T09:31:00.000Z');
  });

  it('forbidden: the session ends and the page goes to /p?access=off', async () => {
    state.list.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.FORBIDDEN });
    await expect(ReviewsBody({ read: READ })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });

  it('unavailable, or a store that throws: the plain note, never the store’s words, and the session stays', async () => {
    state.list.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing for anna@owner.example' });
    const { unmount } = render(await ReviewsBody({ read: READ }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).toBeNull();
    unmount();
    const { StoreFailure } = await import('@partner-desk/storage');
    state.list.mockRejectedValue(new StoreFailure('unavailable', 'Google kept failing.'));
    render(await ReviewsBody({ read: READ }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });
});

describe('SummaryOfReview: one summary', () => {
  it('the summary page of exactly the command’s view, read by its ids with the share deps, and the way back', async () => {
    const view = summaryView({ scorecard: null });
    state.one.mockResolvedValue({ ok: true, value: view });
    const body = await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW });
    expect(state.one).toHaveBeenCalledWith({ marker: 'deps' }, expect.objectContaining({ kind: 'partnerPerson' }), { mapId: MAP, reviewId: REVIEW }, { marker: 'share' });
    expect(renderToString(body)).toContain(renderToString(<SummaryPage view={view} />));
    render(body);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Litware Group');
    expect(screen.queryByRole('region', { name: COPY.REVIEW_SCORECARD })).toBeNull();
    expect(screen.getByRole('link', { name: COPY.PARTNER_BACK_REVIEWS })).toHaveAttribute('href', '/p/reviews');
  });

  it('is read only, and its page holds no summary link’s address and no token', async () => {
    const body = await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW });
    expect(renderToString(body)).not.toMatch(/\/r\//);
    render(body);
    expect(screen.queryAllByRole('textbox')).toEqual([]);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([COPY.MAP_PRINT]);
  });

  it.each([
    ['not_found', COPY.PARTNER_SUMMARY_GONE],
    ['invalid', COPY.FIX_FIELDS],
  ])('%s: the same “no longer shared” note, with the way back, and the session stays', async (error, message) => {
    state.one.mockResolvedValue({ ok: false, error, message });
    render(await SummaryOfReview({ read: READ, mapId: 'map_fab0000001', reviewId: REVIEW }));
    expect(screen.getByText(COPY.PARTNER_SUMMARY_GONE)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.PARTNER_BACK_REVIEWS })).toHaveAttribute('href', '/p/reviews');
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('unavailable, or a store that throws: the plain note, and the session stays', async () => {
    state.one.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing for anna@owner.example' });
    const { unmount } = render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(screen.queryByText(/Google/)).toBeNull();
    unmount();
    const { StoreFailure } = await import('@partner-desk/storage');
    state.one.mockRejectedValue(new StoreFailure('unavailable', 'Google kept failing.'));
    render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    expect(screen.getByText(COPY.PARTNER_VIEW_UNAVAILABLE)).toBeInTheDocument();
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('forbidden: the session ends and the page goes to /p?access=off', async () => {
    state.one.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.FORBIDDEN });
    await expect(SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });
});
