// @vitest-environment jsdom
import { changePartner, readPartners, startMap, type Actor, type ReviewRead } from '@partner-desk/commands';
import { makeTestDeps } from '@partner-desk/commands/testing';
import { liveDealLines } from '@partner-desk/core';
import { makeMapPlan, makePerson, makeRecord, makeReview, makeReviewItem, makeReviewNumber } from '@partner-desk/core/test-builders';
import { COPY } from '@partner-desk/copy';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { localRemote } from '@/test/map-workspace';
import { REVIEW_TODAY, reviewRead, reviewSnapshot } from '@/test/review-fixtures';
import type { ChangeDeal } from '@/partner/deals-area';
import type { ReviewActions } from './review-model';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/app/sign-in/actions', () => ({ continueWithGoogle: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), toast) }));

const { ReviewPage } = await import('./review-page');
const { loadReview } = await import('./review-loader');
const { ReviewPresent } = await import('./review-present');
const { StorageProvider } = await import('@/storage-context');

const AREAS = [
  'Last quarter’s results', 'Is the partner hypothesis still valid?', 'Next quarter', 'Enablement and blockers', 'The relationship',
];

const PREP = makeReview({ id: 'rv_1', horizon: 1, state: 'prep', updatedAt: '2026-10-16T09:00:00.000Z' });

function renderPage(
  plan = makeMapPlan(), over: Parameters<typeof reviewRead>[2] = {}, change?: ReviewActions['change'], storage: 'google' | 'memory' | 'database' = 'google',
  viewer = false,
) {
  const record = makeRecord();
  const initial = reviewSnapshot(plan, record);
  const read = reviewRead(plan, record, over);
  const remote = localRemote(initial, 'Anna Keller');
  const actions: ReviewActions = {
    change: vi.fn(change ?? (async ({ change: c }) => remote(c))),
    open: vi.fn(async () => ({ ok: true as const })),
    close: vi.fn(async () => ({ ok: true as const, suggestion: null, dealLines: 'kept' as const })),
    sendSummary: vi.fn(async () => ({ ok: true as const, message: 'Summary sent to 1 person.' })),
    revokeSummary: vi.fn(async () => ({ ok: true as const, message: COPY.REVIEW_SUMMARY_TURNED_OFF })),
    changeDeal: vi.fn<ChangeDeal>(async () => ({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED })),
  };
  const notify = { undo: vi.fn(), dismissUndo: vi.fn(), error: vi.fn(), info: vi.fn() };
  const user = userEvent.setup();
  render(
    <StorageProvider storage={storage} viewer={viewer}>
      <ReviewPage mapId="map_test" read={read} initial={initial} today={REVIEW_TODAY} actorName="Anna Keller" ourName="Halden"
        ownerName="Anna Keller" partnerHref="/partners/acc_1?type=reseller" back={null} actions={actions} notify={notify} storage={storage} />
    </StorageProvider>,
  );
  return { actions, user, notify };
}

beforeEach(() => {
  router.refresh.mockReset();
  router.push.mockReset();
  toast.success.mockReset();
  toast.info.mockReset();
});

const DEAL = {
  id: 'd_north1', partnerId: 'p_abc123', customer: 'Northwind', customerWebsite: '', name: 'Core rollout', value: null, status: 'open' as const,
  stage: 'demo' as const, stageSince: '2026-12-03', closedOn: null, broughtBy: 'partner' as const, ourOwner: '', partnerOwnerId: null,
  nextStep: '', lead: null, crmId: null, updatedAt: '2026-12-03T09:00:00.000Z', updatedBy: 'Anna Keller',
};
const liveDeals = (): ReviewRead['deals'] => {
  const input = { deals: [DEAL], partnerId: 'p_abc123', from: '2026-09-01', partnerOwners: {}, previous: [] };
  return { kind: 'live', lines: liveDealLines(input), crmOff: false, crmKind: 'twenty', ...input };
};

describe('the section Deals on the page', () => {
  it('sits right before Next quarter, after the hypothesis', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), { deals: liveDeals() });
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual([
      'Last quarter’s results', 'Is the partner hypothesis still valid?', 'Deals', 'Next quarter', 'Enablement and blockers', 'The relationship', 'Decisions',
    ]);
  });

  it('the close dialog lists that the deal lines are kept', async () => {
    const { user } = renderPage(makeMapPlan({ reviews: [PREP] }), { deals: liveDeals() });
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    expect(screen.getByRole('dialog', { name: 'Close the review' })).toHaveTextContent('The deal lines are kept as they stand now.');
  });

  it('while the section says the deals can’t be shown, the close dialog doesn’t say they are kept', async () => {
    const { user } = renderPage(makeMapPlan({ reviews: [PREP] }), { deals: { kind: 'unavailable' } });
    expect(screen.getByRole('region', { name: COPY.REVIEW_AREA_DEALS })).toHaveTextContent(COPY.REVIEW_DEALS_UNAVAILABLE);
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'The review is marked held on the date below.',
      'Horizon 2 starts that day and runs 90 days.',
      'Each commitment becomes an activity in the MAP, not started.',
      'The next review is set to the last day of the new horizon.',
      'The scorecard, the targets and everything typed are kept as they are.',
    ]);
    expect(dialog).not.toHaveTextContent('deal lines');
  });

  it('a close whose Deals file couldn’t be read says so, after the closed toast', async () => {
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }), { deals: liveDeals() });
    vi.mocked(actions.close).mockResolvedValueOnce({ ok: true, suggestion: null, dealLines: 'unread' });
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Close the review' })).getByRole('button', { name: 'Close the review' }));
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith(COPY.REVIEW_CLOSED_NO_DEALS));
    expect(toast.success).toHaveBeenCalledWith(COPY.REVIEW_CLOSED(2), undefined);
    expect(toast.success.mock.invocationCallOrder[0]!).toBeLessThan(toast.info.mock.invocationCallOrder[0]!);
  });

  it('a close with its deal lines kept adds no second toast', async () => {
    const { user } = renderPage(makeMapPlan({ reviews: [PREP] }), { deals: liveDeals() });
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Close the review' })).getByRole('button', { name: 'Close the review' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.info).not.toHaveBeenCalled();
  });

  it('Close waits for a deal line’s save that is still running', async () => {
    let answer: (value: Awaited<ReturnType<ChangeDeal>>) => void = () => {};
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }), { deals: liveDeals() });
    vi.mocked(actions.changeDeal).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Stage' }), 'negotiation');
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    expect(within(dialog).getByRole('button', { name: 'Closing…' })).toBeDisabled();
    expect(actions.close).not.toHaveBeenCalled();
    await act(async () => answer({ ok: true, snapshot: { value: { companyId: 'co_aaaaaaaaaa', deals: [{ ...DEAL, stage: 'negotiation' }], registrations: [] }, issues: [] } as never }));
    await waitFor(() => expect(actions.close).toHaveBeenCalledTimes(1));
  });

  it('a viewer sees the lines and cannot pick a stage', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), { deals: liveDeals() }, undefined, 'database', true);
    expect(screen.getByRole('combobox', { name: 'Stage' })).toBeDisabled();
  });
});

describe('the scorecard by category', () => {
  /** The scorecard's lines by name: each row's first span. */
  const scorecardNames = () => {
    const table = screen.getByRole('heading', { name: COPY.REVIEW_SCORECARD }).parentElement!.querySelector('table')!;
    return within(table).getAllByRole('rowheader').map((th) => th.querySelector('span')?.textContent ?? th.textContent);
  };
  const SHARE = { label: 'Active seller rate', hint: 'Active sellers out of sellers at the partner.' };

  it('a channel review lists its three lines first, then deals and money', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }));
    expect(scorecardNames()).toEqual([
      'Active sellers', 'Sellers at the partner', SHARE.label, 'Deals won', 'We bill', 'The partner earns', 'Open deals', 'Open deals value',
      'Would recommend us (0 to 10)', COPY.REVIEW_MAP_DONE,
    ]);
    expect(screen.getByText(SHARE.hint)).toBeInTheDocument();
  });

  it('the rate shows once both actuals are typed and is never saved', async () => {
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }));
    const rate = () => screen.getByRole('row', { name: new RegExp(`^${SHARE.label}`) });
    expect(rate()).not.toHaveTextContent('%');
    await user.type(screen.getByRole('textbox', { name: COPY.REVIEW_ACTUAL_OF('Active sellers') }), '2{Enter}');
    expect(rate()).not.toHaveTextContent('%');
    await user.type(screen.getByRole('textbox', { name: COPY.REVIEW_ACTUAL_OF('Sellers at the partner') }), '4{Enter}');
    await waitFor(() => expect(rate()).toHaveTextContent('50%'));
    expect(within(rate()).queryByRole('textbox')).not.toBeInTheDocument();
    const keys = vi.mocked(actions.change).mock.calls.map(([input]) => (input.change as unknown as { values: { key: string } }).values.key);
    expect(keys).toEqual(['categoryNumber', 'sellersAtPartner']);
  });

  it('a product review asks Shared customers and Integration uptime (%)', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), { category: 'product' });
    expect(scorecardNames().slice(0, 5)).toEqual([
      'Customers using the integration', 'Shared customers', 'Shared customers using it (%)', 'Integration uptime (%)', 'Deals won',
    ]);
    expect(screen.getByRole('textbox', { name: COPY.REVIEW_ACTUAL_OF('Integration uptime (%)') })).toBeInTheDocument();
  });

  it('Next quarter’s targets list the numbers, no share', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }));
    expect(screen.queryAllByRole('textbox', { name: /: next target$/ }).map((f) => f.getAttribute('aria-label'))).toContain(COPY.REVIEW_NEXT_TARGET_OF('Sellers at the partner'));
    expect(screen.queryByRole('textbox', { name: COPY.REVIEW_NEXT_TARGET_OF(SHARE.label) })).not.toBeInTheDocument();
    const next = screen.getByRole('heading', { name: COPY.REVIEW_TARGETS_NEXT }).parentElement!;
    expect(within(next).queryByText(SHARE.label)).not.toBeInTheDocument();
  });

  it('the present view shows the shares read only', () => {
    const plan = makeMapPlan({
      reviews: [PREP],
      reviewNumbers: [
        makeReviewNumber({ id: 'rn_1', reviewId: 'rv_1', key: 'categoryNumber', actual: 3, target: 4 }),
        makeReviewNumber({ id: 'rn_2', reviewId: 'rv_1', key: 'sellersAtPartner', actual: 4, target: 5 }),
      ],
    });
    render(<ReviewPresent read={reviewRead(plan)} today={REVIEW_TODAY} ourName="Halden" ownerName="Anna Keller" />);
    const rate = screen.getByRole('row', { name: new RegExp(`^${SHARE.label}`) });
    expect(rate).toHaveTextContent('75%');
    expect(rate).toHaveTextContent('80%');
    expect(within(rate).getByText(SHARE.hint)).toBeInTheDocument();
    expect(within(rate).queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('the category’s question in each area', () => {
  const CHANNEL = {
    results: 'Which sellers sold for us in this period, by name, and who did not?',
    blockers: 'What holds the other sellers back: knowing the product, a reason to sell it, or quick help from us?',
    next: 'Which accounts does each active seller work next?',
  };
  const areaOf = (title: string) => screen.getByRole('heading', { level: 2, name: title }).closest('section')!;
  const questionIn = (title: string) => within(areaOf(title)).queryByRole('note', { name: COPY.REVIEW_QUESTION_LABEL });

  it('each area shows its question right under its title, in prep and held', () => {
    for (const review of [PREP, makeReview({ id: 'rv_1', horizon: 1, state: 'held', heldOn: '2026-10-20', updatedAt: '2026-10-16T09:00:00.000Z' })]) {
      renderPage(makeMapPlan({ reviews: [review] }));
      for (const [title, text] of [[COPY.REVIEW_AREA_RESULTS, CHANNEL.results], [COPY.REVIEW_AREA_BLOCKERS, CHANNEL.blockers], [COPY.REVIEW_AREA_NEXT, CHANNEL.next]] as const) {
        const question = questionIn(title);
        expect(question, title).toHaveTextContent(text);
        // Before the area's first sub-heading, and the area's first child.
        const firstH3 = areaOf(title).querySelector('h3');
        if (firstH3) expect(question!.compareDocumentPosition(firstH3) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      }
      expect(areaOf(COPY.REVIEW_AREA_RESULTS).querySelector('h3')).not.toBeNull();
      cleanup();
    }
  });

  it('a service review asks the service questions', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), { category: 'service' });
    expect(questionIn(COPY.REVIEW_AREA_BLOCKERS)).toHaveTextContent('Who needs certifying or recertifying? Which escalations came to us?');
  });

  it('an Other review shows none', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), { category: null });
    expect(screen.getAllByRole('heading', { level: 2 }).length).toBeGreaterThan(4);
    expect(screen.queryByRole('note', { name: COPY.REVIEW_QUESTION_LABEL })).not.toBeInTheDocument();
  });

  it('the present view shows the three', () => {
    render(<ReviewPresent read={reviewRead(makeMapPlan({ reviews: [PREP] }))} today={REVIEW_TODAY} ourName="Halden" ownerName="Anna Keller" />);
    for (const [title, text] of [[COPY.REVIEW_AREA_RESULTS, CHANNEL.results], [COPY.REVIEW_AREA_BLOCKERS, CHANNEL.blockers], [COPY.REVIEW_AREA_NEXT, CHANNEL.next]] as const) {
      const h2 = screen.getByRole('heading', { level: 2, name: title });
      const question = within(h2.closest('section')!).getByRole('note', { name: COPY.REVIEW_QUESTION_LABEL });
      expect(question).toHaveTextContent(text);
      expect(h2.nextElementSibling).toBe(question);
    }
  });

  it('the present view of an Other review shows none', () => {
    render(<ReviewPresent read={reviewRead(makeMapPlan({ reviews: [PREP] }), undefined, { category: null })} today={REVIEW_TODAY} ourName="Halden" ownerName="Anna Keller" />);
    expect(screen.getByRole('heading', { level: 2, name: COPY.REVIEW_AREA_RESULTS })).toBeInTheDocument();
    expect(screen.queryByRole('note', { name: COPY.REVIEW_QUESTION_LABEL })).not.toBeInTheDocument();
  });
});

describe('the sellers on the page', () => {
  const sellers: ReviewRead['sellers'] = { kind: 'live', company: 'Litware Group', lines: [
    { personId: 'e_lena01', name: 'Lena Ortiz', activeSeller: true, registered: 1, open: [], won: [], lost: [] },
  ] };

  it('sit under the scorecard, above the case against actual, and Change on People opens the partner’s page', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), { sellers });
    const scorecard = screen.getByRole('heading', { level: 3, name: COPY.REVIEW_SCORECARD });
    const list = screen.getByRole('heading', { level: 3, name: 'Sellers at Litware Group · 1 named' });
    expect(scorecard.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Change on People' })).toHaveAttribute('href', '/partners/acc_1?type=reseller');
    expect(screen.getByText('Lena Ortiz')).toBeInTheDocument();
  });

  it('a viewer reads them, with the link', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), { sellers }, undefined, 'database', true);
    expect(screen.getByText(/registered 1 deal/)).toBeInTheDocument();
  });

  it('none without sellers in the read (a held review, another category)', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }));
    expect(screen.queryByRole('heading', { name: /named$/ })).toBeNull();
  });
});

describe('the review page', () => {
  it('before prep it shows the review date and Start the prep only', async () => {
    const { actions, user } = renderPage();
    const main = screen.getByTestId('review-page');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Review · Acme as reseller · horizon 1');
    expect(within(main).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent))
      .toEqual(['Review date: 7 Jan 2027', COPY.REVIEW_START_PREP]);
    for (const area of AREAS) expect(screen.queryByRole('heading', { name: area })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start the prep' }));
    expect(actions.open).toHaveBeenCalledWith({ mapId: 'map_test' });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it('a company server’s viewer sees the date before prep, with no way to change it and no Start the prep (owner, 2026-11-14)', () => {
    renderPage(makeMapPlan(), {}, undefined, 'database', true);
    const main = screen.getByTestId('review-page');
    expect(main).toHaveTextContent('Review date: 7 Jan 2027');
    expect(within(main).queryAllByRole('button')).toEqual([]);
  });

  it('a company server’s viewer reads a review with every field off, the viewer line, and no Close or Send summary (owner, 2026-11-14)', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }), {}, undefined, 'database', true);
    expect(screen.getByText(COPY.VIEWER_LINE)).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('button', { name: 'Close the review' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Decisions:/ })).toBeDisabled();
    cleanup();
    renderPage(makeMapPlan({ reviews: [makeReview({ id: 'rv_1', horizon: 1, state: 'held', heldOn: '2026-10-14' })] }), {}, undefined, 'database', true);
    expect(screen.queryByRole('button', { name: COPY.REVIEW_SUMMARY_SEND })).toBeNull();
    expect(screen.getByRole('link', { name: COPY.MAP_PRESENT })).toBeInTheDocument();
  });

  it('the five area headings in order', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }));
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(headings.filter((h) => AREAS.includes(h ?? ''))).toEqual(AREAS);
    // Decisions and the next horizon's length come after the five areas.
    expect(headings.indexOf('Decisions')).toBeGreaterThan(headings.indexOf('The relationship'));
    expect(screen.getByText('Next horizon: 90 days')).toBeInTheDocument();
    // The first review leads with activation (spec 5.1).
    expect(screen.getByText(COPY.REVIEW_FIRST_ACTIVATION)).toBeInTheDocument();
  });

  it('a channel partner’s scorecard and next targets start with its numbers; Other’s have neither', () => {
    const actuals = () => screen.getAllByRole('textbox', { name: /: actual$/ }).map((f) => f.getAttribute('aria-label'));
    const nextTargets = () => screen.getAllByRole('textbox', { name: /: next target$/ }).map((f) => f.getAttribute('aria-label'));
    const channel = [
      'Active sellers', 'Sellers at the partner', 'Deals won', 'We bill', 'The partner earns', 'Open deals', 'Open deals value', 'Would recommend us (0 to 10)',
    ];
    renderPage(makeMapPlan({ reviews: [PREP] }));
    expect(actuals()).toEqual(channel.map(COPY.REVIEW_ACTUAL_OF));
    expect(nextTargets()).toEqual(channel.map(COPY.REVIEW_NEXT_TARGET_OF));
    cleanup();
    renderPage(makeMapPlan({ reviews: [PREP] }), { category: null });
    expect(actuals()).toEqual(channel.slice(2).map(COPY.REVIEW_ACTUAL_OF));
    expect(nextTargets()).toEqual(channel.slice(2).map(COPY.REVIEW_NEXT_TARGET_OF));
  });

  it('the date field writes the MAP’s next review date', async () => {
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }));
    await user.click(screen.getByRole('button', { name: 'Review date: 7 Jan 2027' }));
    const field = screen.getByLabelText('Review date');
    fireEvent.change(field, { target: { value: '2026-12-15' } });
    fireEvent.blur(field);
    await waitFor(() => expect(actions.change).toHaveBeenCalledWith({ mapId: 'map_test', change: { kind: 'updateInfo', patch: { nextReviewDate: '2026-12-15' } } }));
    expect(screen.getByRole('button', { name: 'Review date: 15 Dec' })).toBeInTheDocument();
  });

  it('before prep, the date field writes the MAP’s next review date without starting the prep, and the page reads again', async () => {
    const { actions, user } = renderPage();
    await user.click(screen.getByRole('button', { name: 'Review date: 7 Jan 2027' }));
    const field = screen.getByLabelText('Review date');
    fireEvent.change(field, { target: { value: '2026-12-15' } });
    fireEvent.blur(field);
    await waitFor(() => expect(actions.change).toHaveBeenCalledWith({ mapId: 'map_test', change: { kind: 'updateInfo', patch: { nextReviewDate: '2026-12-15' } } }));
    expect(actions.open).not.toHaveBeenCalled();
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Review date: 15 Dec' })).toBeInTheDocument();
  });

  it('before prep, a date that can’t be saved says why and keeps the date shown', async () => {
    const { user } = renderPage(makeMapPlan(), {}, async () => ({ ok: false, error: 'unavailable', message: 'Google isn’t answering' }));
    await user.click(screen.getByRole('button', { name: 'Review date: 7 Jan 2027' }));
    const field = screen.getByLabelText('Review date');
    fireEvent.change(field, { target: { value: '2026-12-15' } });
    fireEvent.blur(field);
    expect(await screen.findByRole('alert')).toHaveTextContent('Google isn’t answering');
    expect(screen.getByRole('button', { name: 'Review date: 7 Jan 2027' })).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('the case against actual shows whole deals and money in the case’s currency', () => {
    const held = makeReview({ id: 'rv_1', state: 'held', heldOn: '2026-10-10' });
    renderPage(makeMapPlan({ reviews: [held] }), {
      caseCurrency: 'EUR',
      caseAgainstActual: {
        toDate: { actual: { deals: 1, weBill: 3550.7, partnerEarns: 120 }, forecast: { deals: 0.74, weBill: 11835.6, partnerEarns: 3550.7 } },
        rows: [{ reviewId: 'rv_1', heldOn: '2026-10-10', actual: { deals: 1, weBill: 3550.7, partnerEarns: 120 }, target: { deals: 0.74, weBill: 11835.6, partnerEarns: 3550.7 } }],
      },
    });
    const since = screen.getByRole('row', { name: /^Since signing/ });
    expect(since).toHaveTextContent('1 / 1');
    expect(since).toHaveTextContent('€3,551 / €11,836');
    expect(since).toHaveTextContent('€120 / €3,551');
    expect(screen.getByRole('row', { name: /^Held on/ })).toHaveTextContent('1 / 1');
  });

  it('the case against actual shows money whole without a sign when the case’s currency is unknown', () => {
    const held = makeReview({ id: 'rv_1', state: 'held', heldOn: '2026-10-10' });
    const totals = { deals: 1, weBill: 3550.7, partnerEarns: 120 };
    renderPage(makeMapPlan({ reviews: [held] }), {
      caseCurrency: null, caseAgainstActual: { toDate: { actual: totals, forecast: { ...totals, weBill: 11835.6 } }, rows: [] },
    });
    const since = screen.getByRole('row', { name: /^Since signing/ });
    expect(since).toHaveTextContent('3,551 / 11,836');
    expect(since).not.toHaveTextContent('€');
  });

  it('a commitment without a due date blocks Close with the field message', async () => {
    const commitment = makeReviewItem({ id: 'ri_c1', reviewId: 'rv_1', kind: 'commitment', title: 'Train five sellers', side: 'partner' });
    const plan = makeMapPlan({ reviews: [PREP], reviewItems: [commitment], people: [makePerson({ id: 'p_1', side: 'partner', name: 'Lena Ortiz' })] });
    const { actions, user } = renderPage(plan);
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    expect(dialog).toHaveTextContent('Each commitment becomes an activity in the MAP, not started.');
    expect(within(dialog).getByLabelText('Held on')).toHaveValue(REVIEW_TODAY);
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    const row = screen.getByTestId('commitment-ri_c1');
    expect(within(row).getByRole('alert')).toHaveTextContent('Add a due date.');
    expect(actions.close).not.toHaveBeenCalled();
  });

  it('offers the deals list’s numbers with Use value, and says what the list holds for the deals won', async () => {
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }), {
      prefill: { weBill: null, partnerEarns: null, categoryNumber: null, dealsWon: 2, openDeals: 1, openValue: 5000 },
      dealsHint: { won: 2, wonByPartner: 1 }, caseCurrency: 'EUR',
    });
    const row = (label: string) => screen.getByRole('row', { name: new RegExp(`^${label}(?!\\s*value)`) });
    const valueRow = screen.getByRole('row', { name: /^Open deals value/ });
    expect(within(row('Deals won')).getByText('2 on the deals list, 1 brought by the partner')).toBeInTheDocument();
    expect(within(row('Deals won')).getByRole('button', { name: 'Use 2' })).toBeInTheDocument();
    expect(within(row('Open deals')).getByRole('button', { name: 'Use 1' })).toBeInTheDocument();
    await user.click(within(valueRow).getByRole('button', { name: /^Use .*5,000$/ }));
    expect(vi.mocked(actions.change).mock.calls.at(-1)![0].change).toMatchObject({ kind: 'add', entity: 'reviewNumber', values: { key: 'openValue', actual: 5000 } });
  });

  it('closes once everything typed is saved, then shows the held review; the targets are kept by closeReview itself', async () => {
    const commitment = makeReviewItem({ id: 'ri_c1', reviewId: 'rv_1', kind: 'commitment', title: 'Train five sellers', side: 'partner', dueDate: '2026-12-01' });
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP], reviewItems: [commitment] }), {
      targets: { dealsWon: 2.4, weBill: 24000, partnerEarns: 4800, openDeals: null, openValue: null, categoryNumber: null, recommend: 8 },
    });
    // Typed just before closing: the close waits for this save.
    await user.click(screen.getByRole('button', { name: /^Decisions:/ }));
    await user.type(screen.getByRole('textbox', { name: 'Decisions' }), 'Joint webinar in March');
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    expect(dialog).toHaveTextContent('Horizon 2 starts that day and runs 90 days.');
    expect(dialog).toHaveTextContent('The partnership’s stage doesn’t change.');
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    await waitFor(() => expect(actions.close).toHaveBeenCalledWith({ mapId: 'map_test', reviewId: 'rv_1', heldOn: REVIEW_TODAY }));
    const saved = vi.mocked(actions.change).mock.calls.map(([input]) => input.change);
    expect(saved).toEqual([{ kind: 'update', entity: 'review', id: 'rv_1', patch: { decisions: 'Joint webinar in March' }, expectedUpdatedAt: PREP.updatedAt }]);
    expect(vi.mocked(actions.change).mock.invocationCallOrder.at(-1)!).toBeLessThan(vi.mocked(actions.close).mock.invocationCallOrder[0]!);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/plans/map_test/review/rv_1'));
  });

  it('a save that fails while Close waits stops the close: nothing is closed, and the dialog says so', async () => {
    let fail: (value: Awaited<ReturnType<ReviewActions['change']>>) => void = () => {};
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }), {}, () => new Promise((resolve) => { fail = resolve; }));
    await user.click(screen.getByRole('button', { name: /^Decisions:/ }));
    await user.type(screen.getByRole('textbox', { name: 'Decisions' }), 'Joint webinar in March');
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    expect(within(dialog).getByRole('button', { name: 'Closing…' })).toBeDisabled();
    await act(async () => fail({ ok: false, error: 'unavailable', message: 'Google isn’t answering' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(COPY.REVIEW_UNSAVED);
    expect(within(dialog).getByRole('button', { name: 'Close the review' })).toBeEnabled();
    expect(actions.close).not.toHaveBeenCalled();
  });

  it('a held-on date after today stays in the dialog, and nothing is closed', async () => {
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }));
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    const field = within(dialog).getByLabelText('Held on');
    await user.clear(field);
    await user.type(field, '2026-12-24');
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(COPY.REVIEW_ERR_HELD_FUTURE);
    expect(actions.close).not.toHaveBeenCalled();
  });

  it('a refusal of a commitment from closeReview goes to its line, and the dialog closes', async () => {
    const commitment = makeReviewItem({ id: 'ri_c1', reviewId: 'rv_1', kind: 'commitment', title: 'Train five sellers', side: 'partner', dueDate: '2026-12-01' });
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP], reviewItems: [commitment] }));
    vi.mocked(actions.close).mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { ri_c1: 'Too long' } });
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(within(screen.getByTestId('commitment-ri_c1')).getByRole('alert')).toHaveTextContent('Too long');
  });

  it('a refusal from closeReview that names nothing on the page stays in the dialog with its message', async () => {
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP] }));
    vi.mocked(actions.close)
      .mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { name: 'Another milestone is already called “Day 30”.' } })
      .mockResolvedValueOnce({ ok: false, error: 'conflict', message: 'Changed since you opened it' });
    await user.click(screen.getByRole('button', { name: 'Close the review' }));
    const dialog = screen.getByRole('dialog', { name: 'Close the review' });
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Another milestone is already called “Day 30”.');
    // Nothing on the page is marked, so the page doesn't ask to fix fields.
    expect(screen.queryByText(COPY.FIX_FIELDS)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close the review' }));
    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('Changed since you opened it'));
  });

  it('turns a blocker into a commitment with its title and side', async () => {
    const blocker = makeReviewItem({ id: 'ri_b1', reviewId: 'rv_1', kind: 'blocker', title: 'No demo account', side: 'partner' });
    const { actions, user } = renderPage(makeMapPlan({ reviews: [PREP], reviewItems: [blocker] }));
    await user.click(within(screen.getByTestId('blocker-ri_b1')).getByRole('button', { name: 'Make it a commitment' }));
    await waitFor(() => expect(actions.change).toHaveBeenCalledWith({
      mapId: 'map_test', change: { kind: 'add', entity: 'reviewItem', values: { reviewId: 'rv_1', kind: 'commitment', title: 'No demo account', side: 'partner' } },
    }));
    expect(screen.getAllByTestId(/^commitment-/)).toHaveLength(1);
  });

  it('keeps a due date being typed when the new commitment gets its saved id', async () => {
    const blocker = makeReviewItem({ id: 'ri_b1', reviewId: 'rv_1', kind: 'blocker', title: 'No demo account', side: 'partner' });
    const plan = makeMapPlan({ reviews: [PREP], reviewItems: [blocker] });
    const remote = localRemote(reviewSnapshot(plan, makeRecord()), 'Anna Keller');
    let confirm!: () => void;
    const pending = new Promise<void>((resolve) => { confirm = resolve; });
    const { actions, user } = renderPage(plan, {}, async ({ change }) => {
      await pending;
      return remote(change);
    });
    await user.click(screen.getByRole('button', { name: 'Make it a commitment' }));
    const row = screen.getByTestId(/^commitment-/);
    const local = row.dataset.testid;
    await user.click(within(row).getByRole('button', { name: /^Due date:/ }));
    const input = within(row).getByLabelText('Due date');
    fireEvent.change(input, { target: { value: '2026-12-01' } });
    await act(async () => confirm());
    const saved = screen.getByTestId(/^commitment-/);
    expect(saved.dataset.testid).not.toBe(local);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('2026-12-01');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(actions.change).toHaveBeenLastCalledWith(expect.objectContaining({
      change: expect.objectContaining({ kind: 'update', id: saved.dataset.testid!.slice('commitment-'.length), patch: { dueDate: '2026-12-01' } }),
    })));
  });

  it('answers a hypothesis; Changed links to it on its market, and the review never edits it', async () => {
    const question = makeReviewItem({ id: 'ri_h1', reviewId: 'rv_1', kind: 'hypothesis', refId: 'h_1', title: 'Agencies that build shops' });
    const { user } = renderPage(makeMapPlan({ reviews: [PREP], reviewItems: [question] }), {
      hypotheses: [{ id: 'h_1', marketId: 'mk_1', marketName: 'Austria', text: 'Agencies that build shops' }], hypothesesIncomplete: true,
    });
    expect(screen.getByText(COPY.REVIEW_HYPOTHESES_INCOMPLETE)).toBeInTheDocument();
    const answers = screen.getByRole('group', { name: 'Answer for Agencies that build shops' });
    expect(screen.queryByRole('link', { name: 'Change it on its market' })).not.toBeInTheDocument();
    await user.click(within(answers).getByRole('button', { name: 'Changed' }));
    expect(within(answers).getByRole('button', { name: 'Changed' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: 'Change it on its market' })).toHaveAttribute('href', '/markets/mk_1?tab=hypotheses');
  });

  it('a held review: commitments show Now in the MAP, no Close, notes still editable, and the stage suggestion', () => {
    const held = makeReview({ id: 'rv_1', horizon: 1, state: 'held', heldOn: '2026-10-14' });
    const moved = makeReviewItem({ id: 'ri_c1', reviewId: 'rv_1', kind: 'commitment', title: 'Train five sellers', side: 'partner', dueDate: '2026-12-01', moved: true });
    const plan = makeMapPlan({ reviews: [held], reviewItems: [moved], info: { ...makeMapPlan().info, laterHorizons: [{ startDate: '2026-10-14', horizonDays: 90 }] } });
    renderPage(plan);
    expect(screen.getByText('Held on 14 Oct')).toBeInTheDocument();
    expect(within(screen.getByTestId('commitment-ri_c1')).getByText('Now in the MAP')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close the review' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add commitment' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Decisions:/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Onboarding is done. Move Acme to Growth?' })).toHaveAttribute('href', '/partners/acc_1?type=reseller');
  });

  it('shows the Reconnect Google banner after a save needs Google, with the button for a Google account and none for a test account, and refuses edits (question 16)', async () => {
    for (const storage of ['google', 'memory'] as const) {
      const { actions, user, notify } = renderPage(
        makeMapPlan({ reviews: [PREP] }), {}, async () => ({ ok: false, error: 'auth', message: COPY.AUTH_MESSAGE }), storage,
      );
      expect(screen.queryByRole('alert')).toBeNull();
      await user.click(screen.getByRole('button', { name: /^Decisions:/ }));
      await user.type(screen.getByRole('textbox', { name: 'Decisions' }), 'Joint webinar in March');
      await user.tab();
      await waitFor(() => expect(actions.change).toHaveBeenCalledTimes(1));

      const banner = await screen.findByRole('alert');
      expect(banner).toHaveTextContent(COPY.RECONNECT_TITLE);
      expect(banner).toHaveTextContent(COPY.RECONNECT_TEXT);
      const button = within(banner).queryByRole('button', { name: COPY.RECONNECT_BUTTON });
      if (storage === 'google') {
        expect(button).toBeInTheDocument();
        expect(button).toHaveFocus();
        expect(banner.querySelector('input[type="hidden"][name="next"]')).toHaveValue('/plans/map_test/review');
      } else {
        expect(button).toBeNull();
      }
      expect(notify.error).not.toHaveBeenCalled();
      // The change went back, and nothing on the review can be changed now.
      const decisions = screen.getByRole('button', { name: /^Decisions:/ });
      expect(decisions).not.toHaveTextContent('Joint webinar in March');
      expect(decisions).toBeDisabled();
      expect(screen.getByRole('combobox', { name: COPY.REVIEW_NEXT_HORIZON_LENGTH })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Close the review' })).toBeDisabled();
      expect(actions.change).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('a link holder session never reaches this route', async () => {
    const deps = makeTestDeps({ companies: { u1: 'co_aaaaaaaaaa' } });
    const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
    const companyId = 'co_aaaaaaaaaa';
    await readPartners(deps, owner, { companyId });
    const send = async (change: unknown) => {
      const out = await changePartner(deps, owner, { companyId, change });
      if (!out.ok) throw new Error(out.message);
      return out.value.entityId!;
    };
    const accountId = await send({ kind: 'add', entity: 'account', values: { company: 'Acme' } });
    const partnerId = await send({ kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } });
    const started = await startMap(deps, owner, { companyId, partnerId });
    if (!started.ok) throw new Error(started.message);
    const { mapId } = started.value;
    const link: Actor = { kind: 'link', userId: 'u1', linkId: 'ml_1', mapId, personId: 'p_1', side: 'partner', name: 'Lena' };
    const reads = vi.spyOn(deps.maps, 'read');
    expect(await loadReview(deps, link, { mapId, companyId })).toEqual({ kind: 'not_found' });
    expect(reads).not.toHaveBeenCalled();
    // The owner reaches it.
    expect(await loadReview(deps, owner, { mapId, companyId })).toMatchObject({ kind: 'ok' });
  });

  it('a held review offers Send summary: the partner-side people with an email, all ticked, and the scorecard off by default', async () => {
    const held = makeReview({ id: 'rv_1', horizon: 1, state: 'held', heldOn: '2026-10-20', includeScorecard: false, summarySentAt: null });
    const people = [
      makePerson({ id: 'pe_us', side: 'us', name: 'Ben Ito', email: 'ben@example.com' }),
      makePerson({ id: 'pe_lena', side: 'partner', name: 'Lena Ortiz', email: 'lena@example.com' }),
      makePerson({ id: 'pe_kim', side: 'partner', name: 'Kim Park', email: null }),
      makePerson({ id: 'pe_omar', side: 'partner', name: 'Omar Haddad', email: 'omar@example.com' }),
    ];
    const { actions, user } = renderPage(makeMapPlan({ reviews: [held], people }));
    expect(screen.queryByText(/Summary sent on/)).toBeNull();
    await user.click(screen.getByRole('button', { name: COPY.REVIEW_SUMMARY_SEND }));
    const dialog = screen.getByRole('dialog', { name: COPY.REVIEW_SUMMARY_SEND });
    const boxes = within(dialog).getAllByRole('checkbox');
    expect(boxes.map((b) => b.closest('label')?.textContent)).toEqual([
      'Lena Ortizlena@example.com', 'Omar Haddadomar@example.com', COPY.REVIEW_SUMMARY_INCLUDE_SCORECARD,
    ]);
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([true, true, false]);
    expect(within(dialog).queryByRole('button', { name: COPY.REVIEW_SUMMARY_TURN_OFF })).toBeNull();
    await user.click(boxes[1]!);
    await user.click(boxes[2]!);
    await user.click(within(dialog).getByRole('button', { name: COPY.REVIEW_SUMMARY_SEND }));
    await waitFor(() => expect(actions.sendSummary).toHaveBeenCalledWith({ mapId: 'map_test', reviewId: 'rv_1', personIds: ['pe_lena'], includeScorecard: true }));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  });

  it('a sent summary says when and to whom, and its link can be turned off', async () => {
    const held = makeReview({
      id: 'rv_1', horizon: 1, state: 'held', heldOn: '2026-10-20', summarySentAt: '2026-10-21T09:00:00.000Z', summarySentTo: 'Anna Keller, Tom Berger',
    });
    const { actions, user } = renderPage(makeMapPlan({ reviews: [held] }));
    expect(screen.getByText('Summary sent on 21 Oct')).toBeInTheDocument();
    // Next to it: the names the MAP sheet keeps on the review's row (owner, 2026-11-01).
    expect(screen.getByText('Sent to Anna Keller, Tom Berger')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: COPY.REVIEW_SUMMARY_SEND }));
    await user.click(screen.getByRole('button', { name: COPY.REVIEW_SUMMARY_TURN_OFF }));
    await waitFor(() => expect(actions.revokeSummary).toHaveBeenCalledWith({ mapId: 'map_test', reviewId: 'rv_1' }));
  });

  it('says the day the summary was sent in the owner’s timezone, not in UTC', () => {
    const held = makeReview({ id: 'rv_1', horizon: 1, state: 'held', heldOn: '2026-10-20', summarySentAt: '2026-10-21T23:30:00.000Z' });
    renderPage(makeMapPlan({ reviews: [held] }));
    // 23:30 UTC is already the next day in Berlin, the owner's default timezone.
    expect(screen.getByText('Summary sent on 22 Oct')).toBeInTheDocument();
    // A review whose row has no names (sent before they were kept, or typed out of the sheet) says only when.
    expect(screen.queryByText(/^Sent to/)).toBeNull();
  });

  it('a review in prep offers no Send summary', () => {
    renderPage(makeMapPlan({ reviews: [PREP] }));
    expect(screen.queryByRole('button', { name: COPY.REVIEW_SUMMARY_SEND })).toBeNull();
  });
});
