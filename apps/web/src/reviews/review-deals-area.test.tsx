// @vitest-environment jsdom
import type { ReviewDeals, ReviewRead } from '@partner-desk/commands';
import { DEAL_NEXT_STEP_MAX, liveDealLines, keptDealLines, type Deal, type ReviewDeal } from '@partner-desk/core';
import { makeMapPlan, makeReview, makeReviewItem } from '@partner-desk/core/test-builders';
import { COPY } from '@partner-desk/copy';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reviewRead, REVIEW_TODAY } from '@/test/review-fixtures';
import type { ChangeDeal } from '@/partner/deals-area';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { ReviewDealsArea } = await import('./review-deals-area');
const { ReviewContext } = await import('./review-context');
const { ReviewPresent } = await import('./review-present');

const PARTNER = 'p_abc123';
const deal = (over: Partial<Deal>): Deal => ({
  id: 'd_aaaaaa', partnerId: PARTNER, customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: 'registered',
  stageSince: '2026-12-01', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
  lead: null, crmId: null, updatedAt: '2026-12-01T09:00:00.000Z', updatedBy: 'Anna Keller', ...over,
});
const TAILSPIN = deal({ id: 'd_tail01', customer: 'Tailspin', stageSince: '2026-12-02' });
const NORTHWIND = deal({
  id: 'd_north1', customer: 'Northwind', name: 'Core rollout', stage: 'demo', stageSince: '2026-12-03', nextStep: 'Demo on Friday',
  ourOwner: 'Anna Keller', partnerOwnerId: 'e_lena01', value: 12000, updatedAt: '2026-12-03T09:00:00.000Z',
});
const FOURTH = deal({ id: 'd_four01', customer: 'Fourth Coffee', status: 'won', stage: null, stageSince: null, closedOn: '2026-10-01' });
const KEPT_BEFORE: ReviewDeal = {
  id: 'rd_000001', reviewId: 'rv_0', dealId: 'd_north1', customer: 'Northwind', name: 'Core rollout', stage: 'first_call', since: '2026-09-20',
  nextStep: '', ourOwner: '', partnerOwner: '',
};

function liveOf(deals: Deal[], crmOff = false, crmKind: 'twenty' | 'hubspot' = 'twenty'): ReviewDeals {
  const input = { deals, partnerId: PARTNER, from: '2026-09-01', partnerOwners: { e_lena01: 'Lena Ortiz' }, previous: [KEPT_BEFORE] };
  return { kind: 'live', lines: liveDealLines(input), crmOff, crmKind: crmOff ? null : crmKind, ...input };
}
const readOf = (deals: ReviewDeals): ReviewRead => reviewRead(makeMapPlan({ reviews: [makeReview({ id: 'rv_1', horizon: 2, state: 'prep' })] }), undefined, { deals });

function answerOf(deals: Deal[]) {
  return { ok: true as const, snapshot: { value: { companyId: 'co_aaaaaaaaaa', deals, registrations: [] }, issues: [] } as never };
}

function setup(over: { deals?: ReviewDeals; change?: ChangeDeal } = {}) {
  const change = vi.fn<ChangeDeal>(over.change ?? (async () => answerOf([TAILSPIN, NORTHWIND, FOURTH])));
  const trackDealSave = vi.fn();
  const read = readOf(over.deals ?? liveOf([TAILSPIN, NORTHWIND, FOURTH]));
  const value = (r: ReviewRead) => ({ read: r, trackDealSave, dealSaving: false }) as never;
  const view = render(<ReviewContext value={value(read)}><ReviewDealsArea change={change} /></ReviewContext>);
  const next = (r: ReviewRead) => view.rerender(<ReviewContext value={value(r)}><ReviewDealsArea change={change} /></ReviewContext>);
  return { change, trackDealSave, user: userEvent.setup(), next };
}
const line = (customer: string) => screen.getByText(customer).closest('li') as HTMLElement;
/**
 * Focus goes to the page's body, where a browser puts it once the control that has it is disabled. jsdom keeps it on the
 * disabled control, and its blur() skips one, so a scratch button takes it and is removed.
 */
function loseFocus() {
  act(() => {
    const scratch = document.createElement('button');
    document.body.append(scratch);
    scratch.focus();
    scratch.remove();
  });
}
const region = () => screen.getByRole('region', { name: COPY.REVIEW_AREA_DEALS });

beforeEach(() => {
  router.refresh.mockReset();
  toast.error.mockReset();
});

describe('the region Deals', () => {
  it('open deals by stage with stage, since, next step, owners and marks, then those won or lost', () => {
    setup();
    expect(screen.getByRole('heading', { level: 2, name: 'Deals' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Open deals', 'Won or lost since the last review']);
    const north = line('Northwind');
    expect(within(north).getByRole('combobox', { name: 'Stage' })).toHaveValue('demo');
    expect(north).toHaveTextContent('since 3 Dec 2026');
    expect(north).toHaveTextContent('Moved from First call');
    expect(north).toHaveTextContent('Demo on Friday');
    expect(north).toHaveTextContent('Anna Keller');
    expect(north).toHaveTextContent('Lena Ortiz');
    expect(line('Tailspin')).toHaveTextContent('New');
    expect(line('Fourth Coffee')).toHaveTextContent('Won on 1 Oct 2026');
    expect(within(line('Fourth Coffee')).queryByRole('combobox')).toBeNull();
    // No value, no money.
    expect(region()).not.toHaveTextContent('12,000');
    expect(region()).not.toHaveTextContent('€');
    // Stage order: Demo comes after Registered, so Tailspin is listed first.
    expect(screen.getAllByRole('combobox', { name: 'Stage' }).map((s) => (s as HTMLSelectElement).value)).toEqual(['registered', 'demo']);
  });

  it('a deal from Twenty shows its stage as text and says it changes there; its next step stays a control', async () => {
    const fromCrm = { ...NORTHWIND, crmId: 'opp-1' };
    const { change, user } = setup({ deals: liveOf([TAILSPIN, fromCrm, FOURTH]), change: async () => answerOf([TAILSPIN, { ...fromCrm, nextStep: 'Call' }, FOURTH]) });
    const north = line('Northwind');
    expect(within(north).queryByRole('combobox', { name: 'Stage' })).toBeNull();
    expect(north).toHaveTextContent('Demo');
    expect(north).toHaveTextContent('since 3 Dec 2026');
    expect(within(north).getByText(COPY.CRM_HELD('Twenty'))).toBeInTheDocument();
    // A deal Desk holds keeps its Stage control, with no such line.
    expect(within(line('Tailspin')).getByRole('combobox', { name: 'Stage' })).toBeEnabled();
    expect(within(line('Tailspin')).queryByText(COPY.CRM_HELD('Twenty'))).toBeNull();
    await user.click(within(north).getByRole('button', { name: 'Next step: Demo on Friday' }));
    const box = within(line('Northwind')).getByRole('textbox', { name: 'Next step' });
    await user.clear(box);
    await user.type(box, 'Call{Enter}');
    expect(change).toHaveBeenCalledWith({ id: 'd_north1', patch: { nextStep: 'Call' }, expectedUpdatedAt: NORTHWIND.updatedAt });
  });

  it('a deal from HubSpot says it changes in HubSpot', () => {
    setup({ deals: liveOf([TAILSPIN, { ...NORTHWIND, crmId: '4711' }, FOURTH], false, 'hubspot') });
    const north = line('Northwind');
    expect(within(north).getByText(COPY.CRM_HELD('HubSpot'))).toBeInTheDocument();
    expect(within(north).queryByRole('combobox', { name: 'Stage' })).toBeNull();
    expect(screen.queryByText(/Twenty/)).toBeNull();
  });

  it('with no CRM connected, a deal that came from Twenty has its Stage control again, and a stage picked is sent', async () => {
    const fromCrm = { ...NORTHWIND, crmId: 'opp-1' };
    const { change, user } = setup({ deals: liveOf([TAILSPIN, fromCrm, FOURTH], true), change: async () => answerOf([TAILSPIN, { ...fromCrm, stage: 'negotiation' }, FOURTH]) });
    const north = line('Northwind');
    expect(within(north).queryByText(COPY.CRM_HELD('Twenty'))).toBeNull();
    await user.selectOptions(within(north).getByRole('combobox', { name: 'Stage' }), 'negotiation');
    expect(change).toHaveBeenCalledWith({ id: 'd_north1', patch: { status: 'open', stage: 'negotiation' }, expectedUpdatedAt: NORTHWIND.updatedAt });
  });

  it('a stage picked saves through changeDeal with the deal’s updatedAt; the line waits, then shows the saved deal, and focus comes back to its Stage', async () => {
    let answer: (value: Awaited<ReturnType<ChangeDeal>>) => void = () => {};
    const { change, trackDealSave, user } = setup({ change: () => new Promise((resolve) => { answer = resolve; }) });
    await user.selectOptions(within(line('Northwind')).getByRole('combobox', { name: 'Stage' }), 'negotiation');
    expect(change).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenCalledWith({ id: 'd_north1', patch: { status: 'open', stage: 'negotiation' }, expectedUpdatedAt: NORTHWIND.updatedAt });
    // The line waits for its answer, and the close is told a save is running.
    expect(within(line('Northwind')).getByRole('combobox', { name: 'Stage' })).toBeDisabled();
    expect(within(line('Tailspin')).getByRole('combobox', { name: 'Stage' })).toBeEnabled();
    expect(trackDealSave).toHaveBeenLastCalledWith(1);
    // A browser takes focus from the control that has it once it is disabled, to the page's body; jsdom keeps it there.
    // So focus is on the body when the answer comes, as the person's place is lost.
    loseFocus();
    expect(document.body).toHaveFocus();
    answer(answerOf([TAILSPIN, { ...NORTHWIND, stage: 'negotiation', stageSince: '2026-12-05', updatedAt: '2026-12-05T10:00:00.000Z' }, FOURTH]));
    await waitFor(() => expect(line('Northwind')).toHaveTextContent('since 5 Dec 2026'));
    const stage = within(line('Northwind')).getByRole('combobox', { name: 'Stage' });
    expect(stage).toHaveValue('negotiation');
    expect(stage).toBeEnabled();
    expect(stage).toHaveFocus();
    expect(trackDealSave).toHaveBeenLastCalledWith(-1);
    // A move between open stages does not read the page again.
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('Won moves the line to the won or lost list, focus lands on it, and the page reads again so the scorecard follows', async () => {
    const won = { ...NORTHWIND, status: 'won' as const, stage: null, stageSince: null, closedOn: '2026-12-05', updatedAt: '2026-12-05T10:00:00.000Z' };
    let answer: (value: Awaited<ReturnType<ChangeDeal>>) => void = () => {};
    const { change, user } = setup({ change: () => new Promise((resolve) => { answer = resolve; }) });
    await user.selectOptions(within(line('Northwind')).getByRole('combobox', { name: 'Stage' }), 'won');
    // Focus is lost to the page's body while the line waits (see the test above), then the answer comes.
    loseFocus();
    answer(answerOf([TAILSPIN, won, FOURTH]));
    expect(change).toHaveBeenCalledWith({ id: 'd_north1', patch: { status: 'won' }, expectedUpdatedAt: NORTHWIND.updatedAt });
    await waitFor(() => expect(line('Northwind')).toHaveTextContent('Won on 5 Dec 2026'));
    expect(within(line('Northwind')).queryByRole('combobox')).toBeNull();
    expect(screen.getAllByRole('combobox', { name: 'Stage' })).toHaveLength(1);
    expect(line('Northwind')).toHaveFocus();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('a next step saves; a refusal at its field shows there and the line shows what is stored; a conflict says so and reads the page again', async () => {
    const { change, user } = setup();
    const open = (name: string) => user.click(within(line('Northwind')).getByRole('button', { name }));
    await open('Next step: Demo on Friday');
    const box = within(line('Northwind')).getByRole('textbox', { name: 'Next step' });
    await user.clear(box);
    await user.type(box, 'Send the offer{Enter}');
    expect(change).toHaveBeenLastCalledWith({ id: 'd_north1', patch: { nextStep: 'Send the offer' }, expectedUpdatedAt: NORTHWIND.updatedAt });
    await waitFor(() => expect(within(line('Northwind')).getByRole('combobox', { name: 'Stage' })).toBeEnabled());

    change.mockResolvedValueOnce({ ok: false, error: 'invalid', message: 'Check the fields.', fieldErrors: { nextStep: 'Too long' } });
    await open('Next step: Demo on Friday');
    await user.type(within(line('Northwind')).getByRole('textbox', { name: 'Next step' }), ' and more{Enter}');
    expect(await within(line('Northwind')).findByText('Too long')).toBeInTheDocument();
    expect(within(line('Northwind')).getByRole('button', { name: 'Next step: Demo on Friday' })).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();

    change.mockResolvedValueOnce({ ok: false, error: 'conflict', message: 'The deal changed since you read it.' });
    await open('Next step: Demo on Friday');
    await user.type(within(line('Northwind')).getByRole('textbox', { name: 'Next step' }), ' again{Enter}');
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(toast.error).toHaveBeenCalledWith('The deal changed since you read it.');
    expect(within(line('Northwind')).getByRole('button', { name: 'Next step: Demo on Friday' })).toBeInTheDocument();
    expect(within(line('Northwind')).getByRole('combobox', { name: 'Stage' })).toBeEnabled();
  });

  it('a failure of the call says so in a toast and the line shows what is stored', async () => {
    const { user } = setup({ change: async () => { throw new Error('offline'); } });
    await user.selectOptions(within(line('Northwind')).getByRole('combobox', { name: 'Stage' }), 'negotiation');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.ACTION_FAILED));
    expect(within(line('Northwind')).getByRole('combobox', { name: 'Stage' })).toHaveValue('demo');
    expect(within(line('Northwind')).getByRole('combobox', { name: 'Stage' })).toBeEnabled();
  });

  it('a fresh read replaces the section’s deals', async () => {
    const { next, user } = setup();
    await user.selectOptions(within(line('Northwind')).getByRole('combobox', { name: 'Stage' }), 'negotiation');
    await waitFor(() => expect(line('Northwind')).toHaveTextContent('since 3 Dec 2026'));
    // The save answered with the same book as before; a new read then brings another deal.
    next(readOf(liveOf([TAILSPIN, { ...NORTHWIND, stageSince: '2026-12-09' }])));
    expect(line('Northwind')).toHaveTextContent('since 9 Dec 2026');
    expect(screen.queryByText('Fourth Coffee')).toBeNull();
  });

  it('a held review shows the lines as text with no control, and says they are as they stood', () => {
    const kept: ReviewDeal[] = [{ ...KEPT_BEFORE, id: 'rd_2', reviewId: 'rv_1', stage: 'demo', since: '2026-12-03', nextStep: 'Demo on Friday' }];
    setup({ deals: { kind: 'kept', lines: keptDealLines(kept, [KEPT_BEFORE]) } });
    expect(region()).toHaveTextContent(COPY.REVIEW_DEALS_KEPT_TEXT);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(line('Northwind')).toHaveTextContent('Demo on Friday');
  });

  it('a held review that kept no lines says so; a prep that could not read the deals says so', () => {
    setup({ deals: { kind: 'noLines' } });
    expect(region()).toHaveTextContent(COPY.REVIEW_DEALS_NOT_KEPT);
    cleanup();
    setup({ deals: { kind: 'unavailable' } });
    expect(region()).toHaveTextContent(COPY.REVIEW_DEALS_UNAVAILABLE);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('says there is no open deal, and that none was won or lost', () => {
    setup({ deals: liveOf([]) });
    expect(region()).toHaveTextContent('No open deals.');
    expect(region()).toHaveTextContent(COPY.REVIEW_DEALS_NONE_CLOSED);
  });

  it('shows nothing when there is no review to read (kind none)', () => {
    setup({ deals: { kind: 'none' } });
    expect(screen.queryByRole('region')).toBeNull();
  });
});

describe('after an answer, where focus lands, and a save that never answers', () => {
  const stage = () => within(line('Northwind')).getByRole('combobox', { name: 'Stage' });
  const nextStepButton = () => within(line('Northwind')).getByRole('button', { name: /^Next step:/ });
  /** Focus is on the page's body while the line waits, where a browser puts it once the control is disabled. */
  const lose = () => {
    loseFocus();
    expect(document.body).toHaveFocus();
  };
  const deferred = () => {
    const box: { answer: (value: Awaited<ReturnType<ChangeDeal>>) => void } = { answer: () => {} };
    return { box, change: () => new Promise<Awaited<ReturnType<ChangeDeal>>>((resolve) => { box.answer = resolve; }) };
  };

  it('a next step saved: focus returns to the line’s next step control', async () => {
    const d = deferred();
    const { user } = setup({ change: d.change });
    await user.click(nextStepButton());
    await user.type(within(line('Northwind')).getByRole('textbox', { name: 'Next step' }), ' now{Enter}');
    lose();
    d.box.answer(answerOf([TAILSPIN, { ...NORTHWIND, nextStep: 'Demo on Friday now', updatedAt: '2026-12-05T10:00:00.000Z' }, FOURTH]));
    await waitFor(() => expect(nextStepButton()).toHaveAccessibleName('Next step: Demo on Friday now'));
    expect(nextStepButton()).toHaveFocus();
  });

  it('focus the person put in another line stays when this line’s answer comes, and nothing they typed there is saved', async () => {
    const d = deferred();
    const { change, user } = setup({ change: d.change });
    // In the meeting: Northwind's next step edited, then Tailspin's next step clicked, which leaves Northwind's and saves it.
    await user.click(nextStepButton());
    await user.type(within(line('Northwind')).getByRole('textbox', { name: 'Next step' }), ' now');
    await user.click(within(line('Tailspin')).getByRole('button', { name: /^Next step:/ }));
    expect(change).toHaveBeenCalledTimes(1);
    expect(change).toHaveBeenLastCalledWith({ id: 'd_north1', patch: { nextStep: 'Demo on Friday now' }, expectedUpdatedAt: NORTHWIND.updatedAt });
    // Tailspin's next step half typed when Northwind's answer comes.
    const box = within(line('Tailspin')).getByRole('textbox', { name: 'Next step' });
    await user.type(box, 'Send the pri');
    d.box.answer(answerOf([TAILSPIN, { ...NORTHWIND, nextStep: 'Demo on Friday now', updatedAt: '2026-12-05T10:00:00.000Z' }, FOURTH]));
    await waitFor(() => expect(within(line('Northwind')).getByRole('combobox', { name: 'Stage' })).toBeEnabled());
    expect(nextStepButton()).toHaveAccessibleName('Next step: Demo on Friday now');
    expect(box).toHaveFocus();
    expect(box).toHaveValue('Send the pri');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('a next step core refuses is not sent: the text stays in its box, and the field says why', async () => {
    const { change, user } = setup();
    await user.click(nextStepButton());
    const box = within(line('Northwind')).getByRole('textbox', { name: 'Next step' });
    const long = 'x'.repeat(DEAL_NEXT_STEP_MAX + 1);
    await user.clear(box);
    await user.paste(long);
    await user.keyboard('{Enter}');
    expect(change).not.toHaveBeenCalled();
    expect(within(line('Northwind')).getByRole('textbox', { name: 'Next step' })).toHaveValue(long);
    expect(within(line('Northwind')).getByText(COPY.DEAL_TOO_LONG(DEAL_NEXT_STEP_MAX))).toBeInTheDocument();
    expect(stage()).toBeEnabled();
  });

  it('a refusal at the Stage pair: the text is there, the value is back, focus is on the select', async () => {
    const d = deferred();
    const { user } = setup({ change: d.change });
    await user.selectOptions(stage(), 'negotiation');
    lose();
    d.box.answer({ ok: false, error: 'invalid', message: 'Check the fields.', fieldErrors: { stage: 'Pick a stage for an open deal.' } });
    expect(await within(line('Northwind')).findByText('Pick a stage for an open deal.')).toBeInTheDocument();
    expect(stage()).toHaveValue('demo');
    expect(stage()).toBeEnabled();
    expect(stage()).toHaveFocus();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('core’s refusal of an empty stage (a status refusal) shows at the Stage pair too', async () => {
    const d = deferred();
    const { user } = setup({ change: d.change });
    await user.selectOptions(stage(), 'registered');
    lose();
    d.box.answer({ ok: false, error: 'invalid', message: 'Check the fields.', fieldErrors: { status: 'An open deal needs a stage.' } });
    expect(await within(line('Northwind')).findByText('An open deal needs a stage.')).toBeInTheDocument();
    expect(stage()).toHaveValue('demo');
    expect(stage()).toHaveFocus();
  });

  it('a conflict says so, reads the page again, and focus is on the select', async () => {
    const d = deferred();
    const { user } = setup({ change: d.change });
    await user.selectOptions(stage(), 'negotiation');
    lose();
    d.box.answer({ ok: false, error: 'conflict', message: 'The deal changed since you read it.' });
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));
    expect(toast.error).toHaveBeenCalledWith('The deal changed since you read it.');
    await waitFor(() => expect(stage()).toBeEnabled());
    expect(stage()).toHaveValue('demo');
    expect(stage()).toHaveFocus();
  });

  it('a call that throws asynchronously: a toast, the value is back, focus is on the select', async () => {
    let fail: (error: Error) => void = () => {};
    const { user } = setup({ change: () => new Promise((_resolve, reject) => { fail = reject; }) });
    await user.selectOptions(stage(), 'negotiation');
    lose();
    await act(async () => fail(new Error('offline')));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.ACTION_FAILED));
    expect(stage()).toHaveValue('demo');
    expect(stage()).toHaveFocus();
  });

  it('a call that throws at once still undoes the running count, so Close can never wait forever', async () => {
    const { user, trackDealSave } = setup({ change: () => { throw new Error('no network'); } });
    await user.selectOptions(stage(), 'negotiation');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.ACTION_FAILED));
    expect(trackDealSave.mock.calls).toEqual([[1], [-1]]);
    expect(stage()).toBeEnabled();
    expect(stage()).toHaveValue('demo');
  });
});

describe('the present view', () => {
  it('shows the section read only, right before Next quarter', () => {
    const plan = makeMapPlan({ reviews: [makeReview({ id: 'rv_1', horizon: 2, state: 'prep' })], reviewItems: [makeReviewItem({ id: 'ri_1', reviewId: 'rv_1', kind: 'commitment', title: 'Train five sellers', side: 'partner', dueDate: '2026-12-01' })] });
    render(<ReviewPresent read={reviewRead(plan, undefined, { deals: liveOf([TAILSPIN, NORTHWIND, FOURTH]) })} today={REVIEW_TODAY} ourName="Halden" ownerName="Anna Keller" />);
    const h2 = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(h2.indexOf('Deals')).toBe(h2.indexOf('Next quarter') - 1);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('Moved from First call')).toBeInTheDocument();
    expect(screen.getByText('Won on 1 Oct 2026')).toBeInTheDocument();
    expect(screen.queryByText('12,000')).toBeNull();
  });
});
