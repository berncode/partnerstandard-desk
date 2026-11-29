// @vitest-environment jsdom
import { COPY, DECLINE_REASON_LABELS } from '@partner-desk/copy';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageOf, registration, registrationDeal } from './fixtures';

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn(), withdraw: vi.fn(), toastError: vi.fn(), toastSuccess: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh, replace: mocks.replace }) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: mocks.toastError, success: mocks.toastSuccess }) }));
vi.mock('./actions', () => ({ changeNextStep: vi.fn(), withdrawMyRegistration: mocks.withdraw }));
const { MyRegistrations, RegistrationRow } = await import('./my-registrations');
beforeEach(() => { for (const mock of Object.values(mocks)) mock.mockReset(); });

const show = (registrations = [registration()], over: Partial<ReturnType<typeof pageOf>> = {}, today = '2026-11-27') => {
  const page = pageOf({ registrations, ...over });
  return render(<MyRegistrations page={page} registrations={page.registrations} today={today} />);
};

describe('Your registrations', () => {
  it('says so when there are none', () => {
    show([]);
    expect(screen.getByRole('heading', { name: 'Your registrations' })).toBeInTheDocument();
    expect(screen.getByText('No registrations yet.')).toBeInTheDocument();
  });

  it('a waiting row: the customer, the deal, the value, the day, the state and the time the company promised to answer by', () => {
    show();
    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Northwind')).toBeInTheDocument();
    expect(within(row).getByText(/Support plan/)).toBeInTheDocument();
    expect(within(row).getByText(/12,000/)).toBeInTheDocument();
    expect(within(row).getByText('Registered 27 Nov 2026')).toBeInTheDocument();
    expect(within(row).getByText('Waiting for an answer')).toBeInTheDocument();
    // 2026-11-29T09:30Z is 10:30 in Berlin, and the line names the zone.
    expect(within(row).getByText('You get an answer by 29 Nov, 10:30 CET.')).toBeInTheDocument();
  });

  it('a waiting row past its time says the answer was due, by the page’s own clock', () => {
    show([registration()], { now: '2026-11-29T09:31:00.000Z' });
    expect(screen.getByText('An answer was due 29 Nov, 10:30 CET.')).toBeInTheDocument();
    expect(screen.queryByText(/You get an answer by/)).toBeNull();
  });

  it('an accepted row with its deal open says the stage, when the protection ends, and that it was extended', () => {
    show([
      registration({ state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal() }),
      registration({ id: 'dr_bbbbbb', customer: 'Contoso', state: 'accepted', protectedUntil: '2027-03-27', extended: true, deal: registrationDeal({ stage: 'first_call' }) }),
    ]);
    expect(screen.getByText('Accepted · Registered')).toBeInTheDocument();
    expect(screen.getByText('Accepted · First call')).toBeInTheDocument();
    expect(screen.getByText('Protected until 25 Feb 2027')).toBeInTheDocument();
    expect(screen.getByText('Protected until 27 Mar 2027, extended once')).toBeInTheDocument();
    expect(screen.queryByText(/answer by|answer was due/i)).toBeNull();
  });

  it('an accepted, extended row whose protection is over says both', () => {
    show([registration({ state: 'accepted', protectedUntil: '2000-03-27', extended: true, deal: registrationDeal() })]);
    expect(screen.getByText('Protection ended on 27 Mar 2000, extended once')).toBeInTheDocument();
  });

  it('an accepted row whose protection is over says it ended', () => {
    show([registration({ state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal() })], {}, '2027-02-26');
    expect(screen.getByText('Protection ended on 25 Feb 2027')).toBeInTheDocument();
    expect(screen.queryByText(/Protected until/)).toBeNull();
  });

  it('the last day is still protected', () => {
    show([registration({ state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal() })], {}, '2027-02-25');
    expect(screen.getByText('Protected until 25 Feb 2027')).toBeInTheDocument();
  });

  it('an open deal shows its next step under the protection, and no line when it has none', () => {
    show([registration({ state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal({ stage: 'demo', nextStep: 'Demo on Friday' }) })]);
    expect(screen.getByText('Accepted · Demo')).toBeInTheDocument();
    expect(screen.getByText('Protected until 25 Feb 2027')).toBeInTheDocument();
    expect(screen.getByText('Next step: Demo on Friday')).toBeInTheDocument();
  });

  it.each([null, ''])('a next step of %j shows no next-step line', (nextStep) => {
    show([registration({ state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal({ nextStep }) })]);
    expect(screen.queryByText(/Next step/)).toBeNull();
  });

  it('Change shows only where the registration’s deal says the person may change its next step', () => {
    show([
      registration({ state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal({ nextStep: 'Demo on Friday', mayChangeNextStep: true }) }),
      registration({ id: 'dr_bbbbbb', customer: 'Contoso', state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal({ id: 'd_bbbbbb', nextStep: '', mayChangeNextStep: true }) }),
      registration({ id: 'dr_cccccc', customer: 'Wingtip', state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal({ id: 'd_cccccc', nextStep: 'Send the terms' }) }),
    ]);
    const [northwind, contoso, wingtip] = screen.getAllByRole('listitem');
    expect(within(northwind!).getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(within(northwind!).getByRole('button', { name: 'Change' })).toBeInTheDocument();
    expect(within(contoso!).getByText(COPY.PARTNER_NEXT_STEP_NONE)).toBeInTheDocument();
    expect(within(contoso!).getByRole('button', { name: 'Change' })).toBeInTheDocument();
    expect(within(wingtip!).getByText('Next step: Send the terms')).toBeInTheDocument();
    expect(within(wingtip!).queryByRole('button')).toBeNull();
  });

  it('a closed deal, or a next step the page doesn’t show, has no Change', () => {
    show([
      registration({ state: 'accepted', deal: registrationDeal({ status: 'won', stage: null, closedOn: '2026-12-10', nextStep: null, mayChangeNextStep: false }) }),
      registration({ id: 'dr_bbbbbb', customer: 'Contoso', state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal({ nextStep: null }) }),
    ]);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(COPY.PARTNER_NEXT_STEP_NONE)).toBeNull();
  });

  it('a won deal: the state says only Accepted, and the day it was won takes the protection’s place', () => {
    show([registration({ state: 'accepted', deal: registrationDeal({ status: 'won', stage: null, closedOn: '2026-12-10' }) })]);
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    expect(screen.getByText('Won on 10 Dec 2026')).toBeInTheDocument();
    expect(screen.queryByText(/Protect/)).toBeNull();
    expect(screen.queryByText(/Next step/)).toBeNull();
  });

  it('a lost deal says the day it was lost', () => {
    show([registration({ state: 'accepted', deal: registrationDeal({ status: 'lost', stage: null, closedOn: '2026-12-10' }) })]);
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    expect(screen.getByText('Lost on 10 Dec 2026')).toBeInTheDocument();
    expect(screen.queryByText(/Protect/)).toBeNull();
  });

  it('an accepted row whose deal is gone says Accepted alone', () => {
    show([registration({ state: 'accepted', deal: null })]);
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    expect(screen.queryByText(/Protect|Won on|Lost on|Next step/)).toBeNull();
  });

  it('a declined row gives the reason in a sentence and the company’s line', () => {
    show([registration({ state: 'declined', reason: 'details', note: 'Add the customer’s website.' })]);
    expect(screen.getByText('Declined')).toBeInTheDocument();
    expect(screen.getByText('Required details are missing')).toBeInTheDocument();
    expect(screen.getByText('Add the customer’s website.')).toBeInTheDocument();
  });

  it('a declined row without a line shows the reason only', () => {
    show([registration({ state: 'declined', reason: 'known', note: '' })]);
    expect(screen.getByText('The customer is already known')).toBeInTheDocument();
  });

  it.each(['known', 'details', 'further'] as const)('shows the reason %s in the words of DECLINE_REASON_LABELS', (reason) => {
    show([registration({ state: 'declined', reason })]);
    expect(screen.getByText(DECLINE_REASON_LABELS[reason])).toBeInTheDocument();
  });

  it('never shows an id of a deal or a registration, also with Change', () => {
    const { container } = show([
      registration({ state: 'accepted', protectedUntil: '2027-02-25' }),
      registration({ id: 'dr_bbbbbb', state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal({ nextStep: 'Demo on Friday', mayChangeNextStep: true }) }),
    ]);
    expect(container.innerHTML).not.toMatch(/dr_aaaaaa|dr_bbbbbb|d_aaaaaa|dealId|updatedBy/);
  });

  it('with one signed type there is no heading per type', () => {
    show();
    expect(screen.queryByRole('heading', { name: 'Reseller' })).toBeNull();
  });

  it('with two signed types: a heading per type, each with its own rows', () => {
    show(
      [registration(), registration({ id: 'dr_bbbbbb', customer: 'Contoso', partnerId: 'p_ref001' })],
      { partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: null }] },
    );
    const groups = screen.getAllByRole('group');
    expect(groups.map((g) => within(g).getByRole('heading').textContent)).toEqual(['Reseller', 'Referral Partner']);
    expect(within(groups[0]!).getByText('Northwind')).toBeInTheDocument();
    expect(within(groups[1]!).getByText('Contoso')).toBeInTheDocument();
  });

  it('with two signed types, a row of a type that is not signed (or ended) is still shown, under its own heading', () => {
    show(
      [registration(), registration({ id: 'dr_bbbbbb', customer: 'Contoso', partnerId: 'p_ref001' }), registration({ id: 'dr_cccccc', customer: 'Tailspin', partnerId: 'p_ref002' })],
      { partnerTypes: [
        { partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: 'ended' },
        { partnerId: 'p_ref002', partnerType: 'integration', block: 'notSigned' },
      ] },
    );
    for (const customer of ['Northwind', 'Contoso', 'Tailspin']) expect(screen.getByText(customer)).toBeInTheDocument();
    expect(screen.getAllByRole('group')).toHaveLength(3);
  });

  it('an ended type with no row of the person is not a heading (a closed type was never signed)', () => {
    show(
      [registration()],
      { partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: 'ended' }] },
    );
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('an unsigned type is not a heading', () => {
    show(
      [registration()],
      { partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: 'notSigned' }] },
    );
    expect(screen.queryByRole('group')).toBeNull();
  });
});

describe('Withdraw', () => {
  const ask = () => screen.getByText(COPY.MY_REGISTRATION_WITHDRAW_ASK);

  it('shows only on a waiting row of the person’s own list', () => {
    show([
      registration(),
      registration({ id: 'dr_bbbbbb', customer: 'Contoso', state: 'accepted', deal: null }),
      registration({ id: 'dr_cccccc', customer: 'Wingtip', state: 'declined', reason: 'known' }),
    ]);
    const [waiting, accepted, declined] = screen.getAllByRole('listitem');
    expect(within(waiting!).getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
    expect(within(accepted!).queryByRole('button', { name: 'Withdraw' })).toBeNull();
    expect(within(declined!).queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });

  it('in the company-wide list, shows on the person’s own waiting row, which carries its stamp, and never on another’s (F3)', async () => {
    const user = userEvent.setup();
    mocks.withdraw.mockResolvedValue({ ok: true });
    const page = pageOf();
    const others = registration({ id: 'dr_bbbbbb', customer: 'Contoso' });
    delete others.updatedAt;
    render(
      <ul>
        <RegistrationRow row={registration()} page={page} today="2026-11-27" who="Registered by Lena Ortiz on 27 Nov 2026" />
        <RegistrationRow row={others} page={page} today="2026-11-27" who="Registered by Ben Kim on 27 Nov 2026" />
      </ul>,
    );
    const [own, another] = screen.getAllByRole('listitem');
    expect(within(another!).queryByRole('button', { name: 'Withdraw' })).toBeNull();
    await user.click(within(own!).getByRole('button', { name: 'Withdraw' }));
    await user.click(within(own!).getByRole('button', { name: 'Withdraw' }));
    expect(mocks.withdraw).toHaveBeenCalledWith({ id: 'dr_aaaaaa', expectedUpdatedAt: '2026-11-27T09:30:00.000Z' });
  });

  it('asks first, in the row, with Withdraw and Keep it; Keep it sends nothing', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(ask()).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: COPY.MY_REGISTRATION_WITHDRAW_KEEP }));
    expect(screen.queryByText(COPY.MY_REGISTRATION_WITHDRAW_ASK)).toBeNull();
    expect(mocks.withdraw).not.toHaveBeenCalled();
  });

  it('the question takes the focus at its first button, and Keep it gives the focus back to Withdraw (T8)', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    const question = screen.getByRole('group', { name: 'Withdraw' });
    expect(within(question).getAllByRole('button')[0]).toHaveFocus();
    await user.click(screen.getByRole('button', { name: COPY.MY_REGISTRATION_WITHDRAW_KEEP }));
    expect(screen.getByRole('button', { name: 'Withdraw' })).toHaveFocus();
  });

  it('after a success its buttons stay off until the page has read again, so a second press sends nothing (T8)', async () => {
    const user = userEvent.setup();
    mocks.withdraw.mockResolvedValue({ ok: true });
    show();
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith(COPY.MY_REGISTRATION_WITHDRAWN));
    const buttons = within(screen.getByRole('group', { name: 'Withdraw' })).getAllByRole('button');
    for (const button of buttons) expect(button).toBeDisabled();
    await user.click(buttons[0]!);
    expect(mocks.withdraw).toHaveBeenCalledTimes(1);
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('the first Withdraw sends nothing; the second sends the row and its stamp, says it is done and reads the page again', async () => {
    const user = userEvent.setup();
    mocks.withdraw.mockResolvedValue({ ok: true });
    show();
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(mocks.withdraw).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    expect(mocks.withdraw).toHaveBeenCalledWith({ id: 'dr_aaaaaa', expectedUpdatedAt: '2026-11-27T09:30:00.000Z' });
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith(COPY.MY_REGISTRATION_WITHDRAWN));
    expect(mocks.refresh).toHaveBeenCalled();
  });

  it('a refusal is said and the page read again; an access that is off goes to /p?access=off', async () => {
    const user = userEvent.setup();
    mocks.withdraw.mockResolvedValue({ ok: false, error: 'conflict', message: COPY.REGISTRATION_ANSWERED });
    show();
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.REGISTRATION_ANSWERED));
    expect(mocks.refresh).toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    mocks.withdraw.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.PARTNER_ACCESS_OFF });
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await user.click(screen.getByRole('button', { name: 'Withdraw' }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/p?access=off'));
  });
});
