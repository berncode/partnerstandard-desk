// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pageOf, registration, sharedOf, sharedRegistration } from './fixtures';

const actions = vi.hoisted(() => ({ registerDeal: vi.fn(), leavePartnerPage: vi.fn() }));
vi.mock('./actions', () => actions);
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { RegisterPage } = await import('./register-page');
const show = (page = pageOf(), companyName = 'Contoso') => render(<RegisterPage page={page} companyName={companyName} today="2026-11-27" />);

beforeEach(() => {
  actions.registerDeal.mockReset();
  actions.leavePartnerPage.mockReset();
});

describe('Register a deal', () => {
  it('the heading names the company; who is signed in and Sign out are the frame’s, not the page’s', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Register a deal with Contoso' })).toBeInTheDocument();
    expect(screen.queryByText('Signed in as Lena Ortiz, Litware Group.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('shows the company’s rules from the page, not from constants', () => {
    show(pageOf({ rules: { protect: 60, extend: 15, answer: 24 } }));
    expect(screen.getByText('A deal you register is protected for 60 days from the day you register it.')).toBeInTheDocument();
    expect(screen.getByText('While you work on it, it can be extended once, by 15 days.')).toBeInTheDocument();
    expect(screen.getByText('You get an answer within 24 hours.')).toBeInTheDocument();
    expect(screen.getByText('A registration is turned down only when the customer is already known, required details are missing, or another partner is further along with this customer.')).toBeInTheDocument();
  });

  it('the default rules read as the design says', () => {
    show();
    expect(screen.getByText('A deal you register is protected for 90 days from the day you register it.')).toBeInTheDocument();
    expect(screen.getByText('While you work on it, it can be extended once, by 30 days.')).toBeInTheDocument();
    expect(screen.getByText('You get an answer within 48 hours.')).toBeInTheDocument();
  });

  it('leaves the extension line out when Company facts gives 0 days to extend, and counts one day and one hour', () => {
    show(pageOf({ rules: { protect: 1, extend: 0, answer: 1 } }));
    expect(screen.queryByText(/extended once/)).toBeNull();
    expect(screen.getByText('A deal you register is protected for 1 day from the day you register it.')).toBeInTheDocument();
    expect(screen.getByText('You get an answer within 1 hour.')).toBeInTheDocument();
  });

  it('only an unsigned type: the form is replaced by the not-signed text, and Your registrations stays', () => {
    show(pageOf({ partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: 'notSigned' }] }));
    expect(screen.getByText('This partnership isn’t signed yet. You can register deals once it is.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
    expect(screen.getByText('No registrations yet.')).toBeInTheDocument();
  });

  it('only ended types: the form is replaced by the ended text', () => {
    show(pageOf({ partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: 'ended' }] }));
    expect(screen.getByText('This partnership has ended. No new deals can be registered.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Register' })).toBeNull();
  });

  it('a signed type next to an unsigned one still has the form', () => {
    show(pageOf({ partnerTypes: [{ partnerId: 'p_res001', partnerType: 'reseller', block: null }, { partnerId: 'p_ref001', partnerType: 'referral', block: 'notSigned' }] }));
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Partnership')).toBeNull();
  });

  it('a registration made now goes on top of the list as waiting, with the day, and the form empties', async () => {
    const user = userEvent.setup();
    actions.registerDeal.mockResolvedValue({ ok: true, registration: registration({ id: 'dr_new000', customer: 'Fabrikam Foods' }) });
    show(pageOf({ registrations: [registration({ customer: 'Contoso Ltd', state: 'accepted', protectedUntil: '2027-02-25' })] }));
    await user.type(screen.getByLabelText('Customer'), 'Fabrikam Foods');
    await user.type(screen.getByLabelText('Customer website'), 'fabrikamfoods.example');
    await user.type(screen.getByLabelText('What you have done so far'), 'A call.');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    const rows = await screen.findAllByRole('listitem');
    expect(within(rows[0]!).getByText('Fabrikam Foods')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Waiting for an answer')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Registered 27 Nov 2026')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Contoso Ltd')).toBeInTheDocument();
    expect(screen.getByLabelText('Customer')).toHaveValue('');
  });
});

describe('Register a deal, with all shared deals', () => {
  const showShared = (shared = sharedOf()) => render(<RegisterPage page={pageOf()} companyName="Contoso" today="2026-11-27" shared={shared} />);

  it('the form, then the company’s list under “Deals we work on together”, in place of “Your registrations”', () => {
    showShared();
    expect(screen.getByRole('button', { name: 'Register' })).toBeInTheDocument();
    const heading = screen.getByRole('heading', { name: 'Deals we work on together' });
    expect(heading.compareDocumentPosition(screen.getByRole('button', { name: 'Register' })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Registrations from Litware Group' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your registrations' })).toBeNull();
    expect(screen.getAllByRole('heading', { name: 'Deals we work on together' })).toHaveLength(1);
  });

  it('a registration made now goes on top of the company’s registrations, under the person’s own name', async () => {
    const user = userEvent.setup();
    actions.registerDeal.mockResolvedValue({ ok: true, registration: registration({ id: 'dr_new000', customer: 'Fabrikam Foods' }) });
    showShared(sharedOf({ registrations: [sharedRegistration({ registeredByName: 'Ben Kim', customer: 'Wingtip' })] }));
    await user.type(screen.getByLabelText('Customer'), 'Fabrikam Foods');
    await user.type(screen.getByLabelText('Customer website'), 'fabrikamfoods.example');
    await user.type(screen.getByLabelText('What you have done so far'), 'A call.');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    const list = screen.getByRole('region', { name: 'Registrations from Litware Group' });
    await within(list).findByText('Fabrikam Foods');
    const rows = within(list).getAllByRole('listitem');
    expect(within(rows[0]!).getByText('Fabrikam Foods')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Registered by Lena Ortiz on 27 Nov 2026')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Waiting for an answer')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Wingtip')).toBeInTheDocument();
  });

  it('the person’s own waiting rows show Withdraw in the company’s list, a just-registered one too; another’s never (ruling F3)', async () => {
    const user = userEvent.setup();
    actions.registerDeal.mockResolvedValue({ ok: true, registration: registration({ id: 'dr_new000', customer: 'Fabrikam Foods' }) });
    showShared(sharedOf({
      registrations: [
        sharedRegistration({ id: 'dr_mine01', customer: 'Alpine Ski', updatedAt: '2026-11-26T08:00:00.000Z' }),
        sharedRegistration({ registeredByName: 'Ben Kim', customer: 'Wingtip' }),
      ],
    }));
    const list = screen.getByRole('region', { name: 'Registrations from Litware Group' });
    const rowOf = (customer: string) => within(list).getAllByRole('listitem').find((row) => within(row).queryByText(customer))!;
    expect(within(rowOf('Alpine Ski')).getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
    expect(within(rowOf('Wingtip')).queryByRole('button', { name: 'Withdraw' })).toBeNull();
    await user.type(screen.getByLabelText('Customer'), 'Fabrikam Foods');
    await user.type(screen.getByLabelText('Customer website'), 'fabrikamfoods.example');
    await user.type(screen.getByLabelText('What you have done so far'), 'A call.');
    await user.click(screen.getByRole('button', { name: 'Register' }));
    await within(list).findByText('Fabrikam Foods');
    expect(within(rowOf('Fabrikam Foods')).getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
  });
});
