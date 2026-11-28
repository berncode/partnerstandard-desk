// @vitest-environment jsdom
// All shared deals as a person at the partner reads them (decision 11): read only, every field the command answers and
// nothing more, the partner's company named from its own side, and part 1's words for where a registration stands.
import { COPY } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { registrationDeal, sharedDeal, sharedOf, sharedRegistration } from './fixtures';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('./actions', () => ({ changeNextStep: vi.fn() }));
const { SharedDealsList } = await import('./shared-deals');

const show = (over: Parameters<typeof sharedOf>[0] = {}, level: 2 | 3 = 2) => render(<SharedDealsList shared={sharedOf(over)} companyName="Contoso" level={level} />);
const dealRows = () => within(screen.getByRole('region', { name: 'Deals' })).getAllByRole('listitem');
const registrationRows = () => within(screen.getByRole('region', { name: 'Registrations from Litware Group' })).getAllByRole('listitem');

describe('SharedDealsList', () => {
  it('a deal reads its customer, deal, value, status, who brought it, both owners by name and the next step', () => {
    show();
    const row = dealRows()[0]!;
    expect(within(row).getByText('Northwind')).toBeInTheDocument();
    expect(within(row).getByText(/Support plan/)).toBeInTheDocument();
    expect(within(row).getByText(/€12,000/)).toBeInTheDocument();
    expect(within(row).getByText('Registered')).toBeInTheDocument();
    expect(within(row).queryByText('Open')).toBeNull();
    expect(within(row).getByText('Brought by Litware Group')).toBeInTheDocument();
    expect(within(row).getByText('Owner at Contoso: Anna')).toBeInTheDocument();
    expect(within(row).getByText('Owner at Litware Group: Lena Ortiz')).toBeInTheDocument();
    expect(within(row).getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(within(row).queryByText(/Closed on/)).toBeNull();
  });

  it('an open deal reads its stage in the status slot, and never a since', () => {
    show({ deals: [sharedDeal({ stage: 'demo' })] });
    const row = dealRows()[0]!;
    expect(within(row).getByText('Demo')).toBeInTheDocument();
    expect(within(row).queryByText(/since/i)).toBeNull();
  });

  it('a deal we brought names our company; a won one says when it closed; no partner owner, no line for it', () => {
    show({ deals: [sharedDeal({ broughtBy: 'us', status: 'won', stage: null, closedOn: '2026-11-10', partnerOwnerName: null, nextStep: '' })] });
    const row = dealRows()[0]!;
    expect(within(row).getByText('Brought by Contoso')).toBeInTheDocument();
    expect(within(row).getByText('Won')).toBeInTheDocument();
    expect(within(row).getByText('Closed on 10 Nov 2026')).toBeInTheDocument();
    expect(within(row).queryByText(/Owner at Litware Group/)).toBeNull();
    expect(within(row).queryByText(/Next step/)).toBeNull();
  });

  it('a value without a known currency reads as a plain number, and no value shows none', () => {
    show({ currency: null, deals: [sharedDeal(), sharedDeal({ id: 'd_bbbbbb', customer: 'Contoso Retail', value: null })] });
    expect(within(dealRows()[0]!).getByText(/12,000/)).toBeInTheDocument();
    expect(within(dealRows()[0]!).queryByText(/€/)).toBeNull();
    expect(within(dealRows()[1]!).queryByText(/\d/)).toBeNull();
  });

  it('is read only where the person may change no next step: no field, no button, no link', () => {
    show();
    expect(screen.queryAllByRole('textbox')).toEqual([]);
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('link')).toEqual([]);
    expect(screen.queryAllByRole('combobox')).toEqual([]);
  });

  it('the registrations of the company, under its name: who registered it and when, and the state in part 1’s words', () => {
    show({
      registrations: [
        sharedRegistration(),
        sharedRegistration({ id: 'dr_shared2', customer: 'Wingtip', registeredByName: 'Ben Kim', state: 'declined', reason: 'known', note: 'We sell to them already.' }),
        sharedRegistration({ id: 'dr_shared3', customer: 'Tailspin', registeredByName: null, state: 'accepted', protectedUntil: '2027-02-25', deal: registrationDeal() }),
      ],
    });
    expect(screen.getByRole('heading', { name: 'Registrations from Litware Group' })).toBeInTheDocument();
    const [first, second, third] = registrationRows();
    expect(within(first!).getByText('Fourth Coffee')).toBeInTheDocument();
    expect(within(first!).getByText('Registered by Lena Ortiz on 27 Nov 2026')).toBeInTheDocument();
    expect(within(first!).getByText('Waiting for an answer')).toBeInTheDocument();
    expect(within(first!).getByText('You get an answer by 29 Nov, 10:30 CET.')).toBeInTheDocument();
    expect(within(second!).getByText('Registered by Ben Kim on 27 Nov 2026')).toBeInTheDocument();
    expect(within(second!).getByText('Declined')).toBeInTheDocument();
    expect(within(second!).getByText('The customer is already known')).toBeInTheDocument();
    expect(within(second!).getByText('We sell to them already.')).toBeInTheDocument();
    expect(within(third!).getByText('Registered on 27 Nov 2026')).toBeInTheDocument();
    expect(within(third!).getByText('Accepted · Registered')).toBeInTheDocument();
    expect(within(third!).getByText('Protected until 25 Feb 2027')).toBeInTheDocument();
    expect(screen.queryByText(/Registered 27 Nov 2026/)).toBeNull();
  });

  it('empty lists say so', () => {
    show({ deals: [], registrations: [] });
    expect(screen.getByText(COPY.SHARED_DEALS_EMPTY)).toBeInTheDocument();
    expect(screen.getByText(COPY.MY_REGISTRATIONS_EMPTY)).toBeInTheDocument();
  });

  it('rows of two partner types: a heading per type in each list; rows of one type: none', () => {
    show({
      deals: [sharedDeal(), sharedDeal({ id: 'd_bbbbbb', partnerId: 'p_ref001', customer: 'Contoso Retail' })],
      registrations: [sharedRegistration()],
    });
    const deals = screen.getByRole('region', { name: 'Deals' });
    expect(within(deals).getByRole('heading', { name: 'Reseller' })).toBeInTheDocument();
    expect(within(deals).getByRole('heading', { name: 'Referral Partner' })).toBeInTheDocument();
    expect(within(within(deals).getByRole('group', { name: 'Referral Partner' })).getByText('Contoso Retail')).toBeInTheDocument();
    const registrations = screen.getByRole('region', { name: 'Registrations from Litware Group' });
    expect(within(registrations).queryByRole('heading', { name: 'Reseller' })).toBeNull();
  });

  it('one partner type only: no type heading', () => {
    show({ deals: [sharedDeal(), sharedDeal({ id: 'd_bbbbbb', customer: 'Contoso Retail' })] });
    expect(screen.queryByRole('heading', { name: 'Reseller' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Referral Partner' })).toBeNull();
    expect(dealRows()).toHaveLength(2);
  });

  it.each([2, 3] as const)('the headings nest under the caller’s: at level %i the types and the registrations’ title, one level down the registrations’ types', (level) => {
    show({
      deals: [sharedDeal(), sharedDeal({ id: 'd_bbbbbb', partnerId: 'p_ref001', customer: 'Contoso Retail' })],
      registrations: [sharedRegistration(), sharedRegistration({ id: 'dr_shared2', partnerId: 'p_ref001', customer: 'Wingtip' })],
    }, level);
    const deals = screen.getByRole('region', { name: 'Deals' });
    expect(within(deals).getByRole('heading', { level, name: 'Reseller' })).toBeInTheDocument();
    expect(within(deals).getByRole('heading', { level, name: 'Referral Partner' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level, name: 'Registrations from Litware Group' })).toBeInTheDocument();
    const registrations = screen.getByRole('region', { name: 'Registrations from Litware Group' });
    expect(within(registrations).getByRole('heading', { level: level + 1, name: 'Reseller' })).toBeInTheDocument();
    expect(within(registrations).getByRole('heading', { level: level + 1, name: 'Referral Partner' })).toBeInTheDocument();
  });

  it('reads whole sentences from the app’s words: the owners, the next step, the day it closed', () => {
    show({ deals: [sharedDeal({ status: 'lost', stage: null, closedOn: '2026-11-10' })] });
    const row = dealRows()[0]!;
    expect(within(row).getByText(COPY.SHARED_OWNER_LINE('Contoso', 'Anna'))).toBeInTheDocument();
    expect(within(row).getByText(COPY.SHARED_OWNER_LINE('Litware Group', 'Lena Ortiz'))).toBeInTheDocument();
    expect(within(row).getByText(COPY.SHARED_NEXT_STEP('Demo on Friday'))).toBeInTheDocument();
    expect(within(row).getByText(COPY.SHARED_CLOSED_ON('10 Nov 2026'))).toBeInTheDocument();
  });

  it('Change shows beside the next step only of a deal whose fixture says the person may change it', () => {
    show({
      deals: [
        sharedDeal(), sharedDeal({ id: 'd_bbbbbb', customer: 'Contoso Retail', nextStep: '', mayChangeNextStep: true }),
        sharedDeal({ id: 'd_cccccc', customer: 'Wingtip', nextStep: 'Send the terms', mayChangeNextStep: true }),
      ],
    });
    const [northwind, contoso, wingtip] = dealRows();
    expect(within(northwind!).getByText('Next step: Demo on Friday')).toBeInTheDocument();
    expect(within(northwind!).queryByRole('button')).toBeNull();
    expect(within(contoso!).getByText(COPY.PARTNER_NEXT_STEP_NONE)).toBeInTheDocument();
    expect(within(contoso!).getByRole('button', { name: 'Change' })).toBeInTheDocument();
    expect(within(wingtip!).getByText('Next step: Send the terms')).toBeInTheDocument();
    expect(within(wingtip!).getByRole('button', { name: 'Change' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Change' })).toHaveLength(2);
  });
});
