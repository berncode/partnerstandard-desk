// @vitest-environment jsdom
import { COPY, DECLINE_REASON_LABELS } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { LITWARE, PEOPLE, registration, REGISTRATION_PARTNERS, FABRIKAM } from './registration-fixtures';
import { DeclinedRegistrations, WaitingRegistrations } from './registration-rows';

const later = registration({ id: 'dr_a00002', customer: 'Woodgrove', name: '', value: null, registeredById: 'e_benk01', answerBy: '2026-11-30T09:30:00.000Z', workDone: 'One call.' });
const earlier = registration();

function waiting(over: Partial<Parameters<typeof WaitingRegistrations>[0]> = {}) {
  const onAnswer = vi.fn();
  const user = userEvent.setup();
  render(<WaitingRegistrations rows={[later, earlier]} partners={REGISTRATION_PARTNERS} people={PEOPLE} currency="EUR" canAnswer onAnswer={onAnswer} {...over} />);
  return { user, onAnswer };
}

describe('WaitingRegistrations', () => {
  it('shows the group title and each row with customer, partner, deal, value, who and when, and the work done, the earlier answer first', () => {
    waiting();
    const list = screen.getByRole('list', { name: COPY.REGISTRATIONS_WAITING });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(screen.getByRole('heading', { name: COPY.REGISTRATIONS_WAITING })).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent('Northwind');
    expect(rows[0]).toHaveTextContent(LITWARE.company);
    expect(rows[0]).toHaveTextContent('Rollout');
    expect(rows[0]).toHaveTextContent(/€\s?12,000|12,000\s?€|EUR\s?12,000/);
    expect(rows[0]).toHaveTextContent('Registered by Lena Ortiz on 27 Nov 2026');
    expect(rows[0]).toHaveTextContent('What they have done so far: Two calls with their IT lead. A demo is booked.');
    expect(rows[1]).toHaveTextContent('Woodgrove');
    expect(rows[1]).toHaveTextContent('Registered by Ben Kim on 27 Nov 2026');
  });

  it('says so when the person is no longer in People', () => {
    waiting({ people: [] });
    expect(screen.getAllByText(COPY.REGISTERED_BY_GONE('27 Nov 2026'))).toHaveLength(2);
  });

  it('each row has Accept and Decline, which open the answer of that registration', async () => {
    const { user, onAnswer } = waiting();
    const row = within(screen.getByRole('list', { name: COPY.REGISTRATIONS_WAITING })).getAllByRole('listitem')[1]!;
    await user.click(within(row).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    expect(onAnswer).toHaveBeenLastCalledWith('dr_a00002');
    await user.click(within(row).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    expect(onAnswer).toHaveBeenCalledTimes(2);
  });

  it('shows a viewer the rows without Accept and Decline', () => {
    waiting({ canAnswer: false });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('draws nothing when none waits', () => {
    const { container } = render(<WaitingRegistrations rows={[]} partners={REGISTRATION_PARTNERS} people={PEOPLE} currency="EUR" canAnswer onAnswer={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('DeclinedRegistrations', () => {
  const declined = registration({ id: 'dr_a00009', partnerId: FABRIKAM.id, state: 'declined', answeredOn: '2026-11-28', reason: 'details', note: 'No website.', registeredById: 'e_benk01' });

  it('lists each declined registration with its reason, its line and the day it was declined', () => {
    render(<DeclinedRegistrations rows={[declined]} partners={REGISTRATION_PARTNERS} people={PEOPLE} currency="EUR" />);
    const row = within(screen.getByRole('list', { name: COPY.DEALS_FILTER_DECLINED })).getByRole('listitem');
    expect(row).toHaveTextContent('Northwind');
    expect(row).toHaveTextContent('Fabrikam');
    expect(row).toHaveTextContent(DECLINE_REASON_LABELS.details);
    expect(row).toHaveTextContent('No website.');
    expect(row).toHaveTextContent('Declined on 28 Nov 2026');
    expect(row).toHaveTextContent('Registered by Ben Kim on 27 Nov 2026');
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says so when none is declined', () => {
    render(<DeclinedRegistrations rows={[]} partners={REGISTRATION_PARTNERS} people={PEOPLE} currency="EUR" />);
    expect(screen.getByText(COPY.REGISTRATIONS_DECLINED_EMPTY)).toBeInTheDocument();
  });
});
