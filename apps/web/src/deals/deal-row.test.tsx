// @vitest-environment jsdom
import type { Deal, Protection } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DealRow, type DealRowProps } from './deal-row';

const DEAL: Deal = {
  id: 'd_aaaaaa', partnerId: 'p_abc123', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: 'registered',
  stageSince: '2026-11-27', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
  updatedAt: '2026-11-27T09:00:00.000Z', updatedBy: 'Anna',
};
const OPEN: Protection = { until: '2027-02-25', ended: false, extended: false, canExtend: true };

function row(over: Partial<DealRowProps> = {}) {
  const onChange = vi.fn(() => ({ ok: true as const }));
  render(<ul><DealRow deal={DEAL} currency="EUR" people={[]} onChange={onChange} {...over} /></ul>);
  return { onChange, user: userEvent.setup() };
}
const registration = (over: Partial<NonNullable<DealRowProps['registration']>> = {}) => ({
  by: 'Lena Ortiz', on: '2026-11-27', protection: OPEN, extendDays: 30, ...over,
});

describe('DealRow: who registered it and until when it is protected', () => {
  it('says who registered it, when, and until when it is protected, with Extend while it can be', async () => {
    const onExtend = vi.fn();
    const { user } = row({ registration: registration({ onExtend }) });
    expect(screen.getByText('Registered by Lena Ortiz on 27 Nov 2026. Protected until 25 Feb 2027.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Extend by 30 days' }));
    expect(onExtend).toHaveBeenCalledTimes(1);
  });

  it('says extended once, with no button, after the extension', () => {
    row({ registration: registration({ protection: { ...OPEN, extended: true, canExtend: false, until: '2027-03-27' }, onExtend: vi.fn() }) });
    expect(screen.getByText('Registered by Lena Ortiz on 27 Nov 2026. Protected until 27 Mar 2027, extended once.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('says the protection ended and still offers Extend while the deal is open', () => {
    row({ registration: registration({ protection: { ...OPEN, ended: true }, onExtend: vi.fn() }) });
    expect(screen.getByText(/Protection ended on 25 Feb 2027/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Extend by 30 days' })).toBeInTheDocument();
  });

  it('offers no Extend once the deal is not open', () => {
    row({ registration: registration({ protection: { ...OPEN, ended: true, canExtend: false }, onExtend: vi.fn() }) });
    expect(screen.getByText(/Protection ended on 25 Feb 2027/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('shows the line and no button without an onExtend (a viewer), also as text only', () => {
    row({ registration: registration(), readOnly: true });
    expect(screen.getByText('Registered by Lena Ortiz on 27 Nov 2026. Protected until 25 Feb 2027.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('reads sensibly when the person who registered is gone from People', () => {
    row({ registration: registration({ by: null }) });
    expect(screen.getByText(`${COPY.REGISTERED_BY_GONE('27 Nov 2026')}. Protected until 25 Feb 2027.`)).toBeInTheDocument();
  });

  it('says an ended protection was extended, with no button and the reason in the line', () => {
    row({ registration: registration({ protection: { until: '2027-03-27', ended: true, extended: true, canExtend: false }, onExtend: vi.fn() }) });
    expect(screen.getByText('Registered by Lena Ortiz on 27 Nov 2026. Protection ended on 27 Mar 2027, extended once.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('reads "Extend by 1 day" for one day, "Extend by 30 days" for thirty, and offers nothing for 0 days', () => {
    const one = render(<ul><DealRow deal={DEAL} currency="EUR" people={[]} registration={registration({ extendDays: 1, onExtend: vi.fn() })} /></ul>);
    expect(screen.getByRole('button', { name: 'Extend by 1 day' })).toBeInTheDocument();
    one.unmount();
    const thirty = render(<ul><DealRow deal={DEAL} currency="EUR" people={[]} registration={registration({ onExtend: vi.fn() })} /></ul>);
    expect(screen.getByRole('button', { name: 'Extend by 30 days' })).toBeInTheDocument();
    thirty.unmount();
    row({ registration: registration({ extendDays: 0, onExtend: vi.fn() }) });
    expect(screen.queryByRole('button', { name: /Extend/ })).toBeNull();
    expect(screen.getByText(/Protected until 25 Feb 2027/)).toBeInTheDocument();
  });

  it('shows no such line for a deal that did not come from a registration', () => {
    row();
    expect(screen.queryByText(/Registered/)).toBeNull();
    expect(screen.queryByText(/Protected|Protection/)).toBeNull();
  });
});

describe('DealRow: an unclear value in the Value field', () => {
  const field = () => screen.getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE });

  it('refuses "12.000" at the field, saves nothing and keeps what was typed', async () => {
    const { onChange, user } = row();
    await user.type(field(), '12.000');
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(COPY.DEAL_IMPORT_UNCLEAR_VALUE('12.000'))).toBeInTheDocument();
    expect(field()).toHaveValue('12.000');
  });

  it.each(['€12.000', 'CHF 12.000'])('refuses %s too: the currency sign does not make it clear', async (typed) => {
    const { onChange, user } = row();
    await user.type(field(), typed);
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText(COPY.DEAL_IMPORT_UNCLEAR_VALUE(typed))).toBeInTheDocument();
  });

  it('saves "12,000" as 12000 and "12.5" as 12.5', async () => {
    const first = row();
    await first.user.type(field(), '12,000');
    await first.user.tab();
    expect(first.onChange).toHaveBeenCalledWith({ value: 12000 });
  });

  it('saves 12.5 as typed', async () => {
    const { onChange, user } = row();
    await user.type(field(), '12.5');
    await user.tab();
    expect(onChange).toHaveBeenCalledWith({ value: 12.5 });
  });

  it('keeps an unclear value as typed with no currency known either', async () => {
    const { onChange, user } = row({ currency: null });
    await user.type(field(), '12.000');
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue('12.000');
  });
});
