// @vitest-environment jsdom
// The review summaries in the one view (partner access, part 2): the list of the summaries the company sent, newest
// held first, and one summary, shown exactly as its `/r` link shows it, read by its MAP and review ids and never by a
// token, with the review's deal lines below it for a person with See all shared deals (the joint pipeline, part 2). Read
// only.
import { COPY, DEAL_STAGE_CHOICE_LABELS, DEAL_STATUS_LABELS } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SummaryPage } from '@/app/r/[token]/summary-view';
import { reviewDealsOf, summaryRow, summaryView, viewOf } from './fixtures';
import type { ViewRead } from './view';

const state = vi.hoisted(() => ({
  list: vi.fn(),
  one: vi.fn(),
  lines: vi.fn(),
  ended: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`redirect ${to}`); }),
}));
vi.mock('@/server/runtime', () => ({ currentPartnerPerson: vi.fn(), partnerAccessDeps: () => ({ marker: 'access' }), shareDeps: () => ({ marker: 'share' }) }));
vi.mock('@partner-desk/commands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@partner-desk/commands')>()), listSentSummaries: state.list, readSentSummary: state.one,
  readReviewDealsInView: state.lines, endPartnerSession: state.ended,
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
  state.lines.mockReset().mockResolvedValue({ ok: true, value: reviewDealsOf() });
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

describe('SummaryOfReview: the review’s deal lines below the summary (the joint pipeline, part 2)', () => {
  const linesRegion = () => screen.getByRole('region', { name: COPY.PARTNER_REVIEW_DEALS_TITLE });

  it('read after the summary, with the session’s actor and the summary’s ids; not at all when the summary can’t show', async () => {
    await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW });
    expect(state.lines).toHaveBeenCalledWith({ marker: 'deps' }, READ.person.actor, { mapId: MAP, reviewId: REVIEW });
    expect(state.one.mock.invocationCallOrder[0]).toBeLessThan(state.lines.mock.invocationCallOrder[0]!);
    state.lines.mockClear();
    state.one.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.PARTNER_SUMMARY_GONE });
    await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW });
    expect(state.lines).not.toHaveBeenCalled();
  });

  it('below the summary, the lines: heading, open then won or lost, stage and since, next step, owners by company, the mark; no value', async () => {
    render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    const region = linesRegion();
    // Below the summary's own page.
    const article = screen.getByRole('article');
    expect(article.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(region).getByRole('heading', { level: 2 })).toHaveTextContent(COPY.PARTNER_REVIEW_DEALS_TITLE);
    expect(region).toHaveTextContent(COPY.PARTNER_REVIEW_DEALS_TEXT);
    expect(within(region).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([COPY.REVIEW_DEALS_OPEN, COPY.REVIEW_DEALS_CLOSED]);
    const [open, closed] = within(region).getAllByRole('list');
    const openRows = within(open!).getAllByRole('listitem');
    expect(openRows).toHaveLength(2);
    expect(openRows[0]).toHaveTextContent(/^Northwind/);
    expect(openRows[1]).toHaveTextContent(/^Wingtip/);
    const northwind = openRows[0]!;
    for (const text of [
      'Support plan', DEAL_STAGE_CHOICE_LABELS.demo, COPY.DEAL_STAGE_SINCE('20 Nov 2026'), COPY.SHARED_NEXT_STEP('Demo on Friday'),
      COPY.SHARED_OWNER_LINE('Contoso', 'Anna'), COPY.SHARED_OWNER_LINE('Litware Group', 'Lena Ortiz'), COPY.REVIEW_DEALS_MOVED_FROM(DEAL_STAGE_CHOICE_LABELS.first_call),
    ]) expect(northwind, text).toHaveTextContent(text);
    // A line with nothing to say leaves it out: no owner, no next step.
    const wingtip = openRows[1]!;
    expect(wingtip).toHaveTextContent(COPY.REVIEW_DEALS_NEW);
    expect(wingtip).toHaveTextContent(DEAL_STAGE_CHOICE_LABELS.registered);
    expect(wingtip).toHaveTextContent(COPY.DEAL_STAGE_SINCE('19 Nov 2026'));
    expect(wingtip.textContent).not.toMatch(/Owner at|Next step/);
    const closedRows = within(closed!).getAllByRole('listitem');
    expect(closedRows).toHaveLength(1);
    expect(closedRows[0]).toHaveTextContent('Fourth Coffee');
    expect(closedRows[0]).toHaveTextContent(COPY.REVIEW_DEAL_WON_ON('18 Nov 2026'));
    expect(closedRows[0]).toHaveTextContent(COPY.SHARED_OWNER_LINE('Contoso', 'Anna'));
    expect(closedRows[0]!.textContent).not.toMatch(/New|Moved from/);
    // No value, no id on screen, nothing to type or press.
    expect(region.textContent).not.toMatch(/12[.,]?000|€|d_aaaaaa/);
    expect(within(region).queryAllByRole('textbox')).toEqual([]);
    expect(within(region).queryAllByRole('button')).toEqual([]);
  });

  it('an empty list says so, as the company’s page does', async () => {
    state.lines.mockResolvedValue({ ok: true, value: reviewDealsOf({ open: [], closed: [] }) });
    render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    expect(linesRegion()).toHaveTextContent(COPY.DEALS_FILTER_EMPTY(DEAL_STATUS_LABELS.open));
    expect(linesRegion()).toHaveTextContent(COPY.REVIEW_DEALS_NONE_CLOSED);
  });

  it('nothing for null: no See all shared deals, or no line kept', async () => {
    state.lines.mockResolvedValue({ ok: true, value: null });
    render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Litware Group');
    expect(screen.queryByRole('region', { name: COPY.PARTNER_REVIEW_DEALS_TITLE })).toBeNull();
    expect(screen.queryByText(COPY.PARTNER_REVIEW_DEALS_TITLE)).toBeNull();
  });

  it('unavailable, or a store that throws: the summary stays, the lines’ place says it can’t be shown, and the session stays', async () => {
    state.lines.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Google kept failing for anna@owner.example' });
    const { unmount } = render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Litware Group');
    expect(linesRegion()).toHaveTextContent(COPY.PARTNER_VIEW_UNAVAILABLE);
    expect(within(linesRegion()).getByRole('alert')).toHaveTextContent(COPY.PARTNER_VIEW_UNAVAILABLE);
    expect(screen.queryByText(/Google/)).toBeNull();
    unmount();
    const { StoreFailure } = await import('@partner-desk/storage');
    state.lines.mockRejectedValue(new StoreFailure('unavailable', 'Google kept failing.'));
    render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Litware Group');
    expect(linesRegion()).toHaveTextContent(COPY.PARTNER_VIEW_UNAVAILABLE);
    expect(state.ended).not.toHaveBeenCalled();
  });

  it('forbidden ends the session and the page goes to /p?access=off', async () => {
    state.lines.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.FORBIDDEN });
    await expect(SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW })).rejects.toThrow('redirect /p?access=off');
    expect(state.ended).toHaveBeenCalledWith({ marker: 'access' }, 'tok');
  });

  it('not on paper: a summary printed from the page is the page its link prints', async () => {
    render(await SummaryOfReview({ read: READ, mapId: MAP, reviewId: REVIEW }));
    expect(linesRegion()).toHaveClass('print:hidden');
    // The summary itself still prints.
    expect(screen.getByRole('article')).not.toHaveClass('print:hidden');
  });
});
