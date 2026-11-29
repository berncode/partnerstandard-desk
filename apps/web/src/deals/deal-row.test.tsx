// @vitest-environment jsdom
import type { Deal, Protection } from '@partner-desk/core';
import { registrationOfRow } from './registration-of-deal';
import { registration as registrationRow } from './registration-fixtures';
import { COPY } from '@partner-desk/copy';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DealRow, type DealRowProps } from './deal-row';

const DEAL: Deal = {
  id: 'd_aaaaaa', partnerId: 'p_abc123', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: 'registered',
  stageSince: '2026-11-27', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
  lead: null, crmId: null, updatedAt: '2026-11-27T09:00:00.000Z', updatedBy: 'Anna',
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

describe('DealRow: who brought it', () => {
  it('offers The partner and Us', () => {
    row();
    const options = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options(screen.getByRole('combobox', { name: COPY.DEAL_FIELD_BROUGHT_BY }))).toEqual(['The partner', 'Us']);
  });

  it('shows Not set yet as the current value of an unset deal, without making it a choice', () => {
    row({ deal: { ...DEAL, broughtBy: 'unset' } });
    const select = screen.getByRole('combobox', { name: COPY.DEAL_FIELD_BROUGHT_BY }) as HTMLSelectElement;
    expect(select.selectedOptions[0]!.textContent).toBe('Not set yet');
    expect(select.selectedOptions[0]).toBeDisabled();
    expect(within(select).getAllByRole('option').filter((o) => !(o as HTMLOptionElement).disabled).map((o) => o.textContent)).toEqual(['The partner', 'Us']);
  });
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

  it('a closed deal’s registration line has no protection and no Extend (through registrationOfRow, with a lost deal)', () => {
    const lost: Deal = { ...DEAL, id: 'd_lost01', status: 'lost', closedOn: '2026-12-01' };
    const accepted = registrationRow({ state: 'accepted', dealId: lost.id, protectedUntil: '2027-02-25', partnerId: DEAL.partnerId });
    const line = registrationOfRow(lost, [accepted], [{ id: 'e_lena01', name: 'Lena Ortiz' }], '2027-03-01', 30, vi.fn());
    row({ deal: lost, registration: line });
    expect(screen.getByText('Registered by Lena Ortiz on 27 Nov 2026.')).toBeInTheDocument();
    expect(screen.queryByText(/Protect/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('a registration whose deal id was edited by hand to another partner’s deal says nothing on that deal’s row (through registrationOfRow)', () => {
    // Litware's registration, its deal id typed over with the id of this deal of another partner type.
    const edited = registrationRow({ state: 'accepted', dealId: DEAL.id, protectedUntil: '2027-02-25' });
    expect(edited.partnerId).not.toBe(DEAL.partnerId);
    const line = registrationOfRow(DEAL, [edited], [{ id: 'e_lena01', name: 'Lena Ortiz' }], '2027-01-01', 30, vi.fn());
    expect(line).toBeUndefined();
    row({ registration: line });
    expect(screen.queryByText(/Registered (by|on) /)).toBeNull();
    expect(screen.queryByText(/Protect/)).toBeNull();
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
    expect(screen.queryByText(/Registered (by|on) /)).toBeNull();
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

describe('DealRow: the Stage control, since, and who changed it last', () => {
  const stage = () => screen.getByRole('combobox', { name: 'Stage' });

  it('the Stage pill holds the four stages, then Won and Lost, at the deal’s own', () => {
    row({ deal: { ...DEAL, stage: 'demo' } });
    expect([...stage().querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Registered', 'First call', 'Demo', 'Negotiation', 'Won', 'Lost']);
    expect(stage()).toHaveValue('demo');
    expect(screen.queryByRole('combobox', { name: 'Status' })).toBeNull();
  });

  it('an open deal with no stage stands at Registered', () => {
    row({ deal: { ...DEAL, stage: null } });
    expect(stage()).toHaveValue('registered');
  });

  it('a pick saves the deal open at that stage, or won', async () => {
    const { onChange, user } = row();
    await user.selectOptions(stage(), 'first_call');
    expect(onChange).toHaveBeenLastCalledWith({ status: 'open', stage: 'first_call' });
    await user.selectOptions(stage(), 'won');
    expect(onChange).toHaveBeenLastCalledWith({ status: 'won' });
  });

  it('shows since beside the pill while open, and not once won or when not known', () => {
    const open = render(<ul><DealRow deal={{ ...DEAL, stage: 'demo', stageSince: '2026-12-03' }} currency="EUR" people={[]} /></ul>);
    expect(screen.getByText('since 3 Dec 2026')).toBeInTheDocument();
    open.unmount();
    const won = render(<ul><DealRow deal={{ ...DEAL, status: 'won', closedOn: '2026-12-04', stageSince: '2026-12-03' }} currency="EUR" people={[]} /></ul>);
    expect(screen.queryByText(/since/)).toBeNull();
    won.unmount();
    row({ deal: { ...DEAL, stageSince: null } });
    expect(screen.queryByText(/since/)).toBeNull();
  });

  it('says who changed the deal last, under the row, also read-only; nothing when no one is named', () => {
    const named = render(<ul><DealRow deal={{ ...DEAL, updatedBy: 'Lena Ortiz (by link)' }} currency="EUR" people={[]} /></ul>);
    expect(screen.getByText('Last updated by Lena Ortiz (by link).')).toBeInTheDocument();
    named.unmount();
    const ro = render(<ul><DealRow deal={{ ...DEAL, updatedBy: 'Lena Ortiz (by link)' }} currency="EUR" people={[]} readOnly /></ul>);
    expect(screen.getByText('Last updated by Lena Ortiz (by link).')).toBeInTheDocument();
    ro.unmount();
    row({ deal: { ...DEAL, updatedBy: '' } });
    expect(screen.queryByText(/Last updated by/)).toBeNull();
  });

  it('read-only: Stage sits in Status’s place with its stage and since; a won deal says Won', () => {
    const open = render(<ul><DealRow deal={{ ...DEAL, stage: 'demo', stageSince: '2026-12-03' }} currency="EUR" people={[]} readOnly /></ul>);
    expect(screen.getByText('Stage')).toBeInTheDocument();
    expect(screen.queryByText('Status')).toBeNull();
    expect(screen.getByText('Demo')).toBeInTheDocument();
    expect(screen.getByText('since 3 Dec 2026')).toBeInTheDocument();
    open.unmount();
    render(<ul><DealRow deal={{ ...DEAL, status: 'won', closedOn: '2026-12-04' }} currency="EUR" people={[]} readOnly /></ul>);
    expect(screen.getByText('Won')).toBeInTheDocument();
    expect(screen.queryByText(/since/)).toBeNull();
  });
});

describe('DealRow: who leads this stage (the deal-flow agreement)', () => {
  const lead = () => screen.getByRole('combobox', { name: COPY.DEAL_FIELD_LEAD });
  const AT_DEMO: Deal = { ...DEAL, stage: 'demo', stageSince: '2026-12-03' };
  const dlOf = () => screen.getByRole('listitem').querySelector('dl')!;

  it('an open deal’s Who leads this stage: As agreed first, then the three', () => {
    row({ deal: AT_DEMO, agreed: 'together' });
    expect([...lead().querySelectorAll('option')].map((o) => o.textContent)).toEqual(['As agreed (Together)', 'We lead', 'Partner leads', 'Together']);
    expect(lead()).toHaveDisplayValue('As agreed (Together)');
    // Its last field, after Next step, so no field moves.
    expect([...dlOf().querySelectorAll('dt')].map((dt) => dt.textContent).slice(-2)).toEqual([COPY.DEAL_FIELD_NEXT_STEP, COPY.DEAL_FIELD_LEAD]);
  });

  it('a pick saves { lead: "us" }; As agreed saves { lead: null }', async () => {
    const { onChange, user } = row({ deal: AT_DEMO, agreed: 'together' });
    await user.selectOptions(lead(), 'us');
    expect(onChange).toHaveBeenLastCalledWith({ lead: 'us' });
    const changed = row({ deal: { ...AT_DEMO, id: 'd_bbbbbb', customer: 'Moss Cafe', lead: 'partner' }, agreed: 'together' });
    const second = screen.getAllByRole('combobox', { name: COPY.DEAL_FIELD_LEAD })[1]!;
    await changed.user.selectOptions(second, '');
    expect(changed.onChange).toHaveBeenLastCalledWith({ lead: null });
  });

  it('changed: the deal’s own lead and “changed for this deal” beside it', () => {
    row({ deal: { ...AT_DEMO, lead: 'partner' }, agreed: 'together' });
    expect(lead()).toHaveDisplayValue('Partner leads');
    expect(screen.getByText(COPY.DEAL_LEAD_CHANGED)).toBeInTheDocument();
  });

  it('the agreement’s own lead picked for the deal is no change', () => {
    row({ deal: { ...AT_DEMO, lead: 'together' }, agreed: 'together' });
    expect(screen.queryByText(COPY.DEAL_LEAD_CHANGED)).toBeNull();
  });

  it('nothing agreed: As agreed (not set)', () => {
    row({ deal: AT_DEMO, agreed: null });
    expect(lead()).toHaveDisplayValue('As agreed (not set)');
    expect(screen.queryByText(COPY.DEAL_LEAD_CHANGED)).toBeNull();
  });

  it('won or lost: the place empty', () => {
    for (const status of ['won', 'lost'] as const) {
      const shown = render(<ul><DealRow deal={{ ...AT_DEMO, status, closedOn: '2026-12-04', lead: 'us' }} currency="EUR" people={[]} agreed={null} /></ul>);
      expect(screen.queryByRole('combobox', { name: COPY.DEAL_FIELD_LEAD })).toBeNull();
      expect(screen.queryByText(COPY.DEAL_FIELD_LEAD)).toBeNull();
      expect(dlOf().children).toHaveLength(10);
      expect(dlOf().lastElementChild).toHaveAttribute('aria-hidden');
      shown.unmount();
    }
  });

  it('read only: “Together”, or “Partner leads · changed for this deal”; won, or nothing to say: the place empty', () => {
    const agreed = render(<ul><DealRow deal={AT_DEMO} currency="EUR" people={[]} agreed="together" readOnly /></ul>);
    expect(screen.getByText(COPY.DEAL_FIELD_LEAD)).toBeInTheDocument();
    expect(screen.getByText('Together')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
    agreed.unmount();
    const changed = render(<ul><DealRow deal={{ ...AT_DEMO, lead: 'partner' }} currency="EUR" people={[]} agreed="together" readOnly /></ul>);
    expect(screen.getByText('Partner leads · changed for this deal')).toBeInTheDocument();
    changed.unmount();
    const none = render(<ul><DealRow deal={AT_DEMO} currency="EUR" people={[]} agreed={null} readOnly /></ul>);
    expect(screen.queryByText(COPY.DEAL_FIELD_LEAD)).toBeNull();
    expect(dlOf().children).toHaveLength(10);
    none.unmount();
    render(<ul><DealRow deal={{ ...AT_DEMO, status: 'won', closedOn: '2026-12-04', lead: 'us' }} currency="EUR" people={[]} agreed={null} readOnly /></ul>);
    expect(screen.queryByText(COPY.DEAL_FIELD_LEAD)).toBeNull();
    expect(screen.queryByText('We lead')).toBeNull();
  });

  it('without agreed, no field and no place', () => {
    row({ deal: AT_DEMO });
    expect(screen.queryByRole('combobox', { name: COPY.DEAL_FIELD_LEAD })).toBeNull();
    expect(dlOf().children).toHaveLength(9);
  });

  it('a refused save says why at the field', () => {
    row({ deal: AT_DEMO, agreed: 'together', errors: { lead: 'Not that one.' } });
    expect(screen.getByText('Not that one.')).toBeInTheDocument();
  });
});

describe('DealRow: a deal from a connected CRM', () => {
  const CRM = { name: 'Twenty', openUrl: 'https://crm.example.com/object/opportunity/{id}' };
  const FROM_CRM: Deal = { ...DEAL, crmId: 'crm deal/7', name: 'Rollout', value: 12000, customer: 'Northwind', ourOwner: 'Anna', nextStep: 'Send the quote' };

  it('shows what the CRM holds as text, says where to change it, and links to the deal there', () => {
    row({ deal: FROM_CRM, crm: CRM });
    expect(screen.getByText(/€12,000/)).toBeInTheDocument();
    expect(screen.getByText('Rollout')).toBeInTheDocument();
    expect(screen.getByText('Anna')).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_HELD('Twenty'))).toBeInTheDocument();
    for (const name of [COPY.DEAL_FIELD_VALUE, COPY.DEAL_FIELD_NAME, COPY.DEAL_FIELD_CUSTOMER, COPY.DEAL_FIELD_WEBSITE, COPY.DEAL_FIELD_OUR_OWNER]) {
      expect(screen.queryByRole('textbox', { name })).toBeNull();
      expect(screen.queryByRole('button', { name: new RegExp(`^${name}:`) })).toBeNull();
    }
    expect(screen.queryByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toBeNull();
    expect(screen.queryByRole('textbox', { name: COPY.DEAL_FIELD_CLOSED_ON })).toBeNull();
    expect(screen.getByRole('link', { name: COPY.CRM_OPEN('Twenty') })).toHaveAttribute('href', 'https://crm.example.com/object/opportunity/crm%20deal%2F7');
    expect(screen.queryByText(COPY.CRM_NOT_IN('Twenty'))).toBeNull();
  });

  it('shows the stage of a won deal as text too, with its closing day', () => {
    row({ deal: { ...FROM_CRM, status: 'won', closedOn: '2026-11-10' }, crm: CRM });
    expect(screen.getByText('Won')).toBeInTheDocument();
    expect(screen.getByText('10 Nov 2026')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toBeNull();
  });

  it('keeps what Desk holds as controls: who brought it, the partner’s owner and the next step', async () => {
    const { onChange, user } = row({ deal: { ...FROM_CRM, broughtBy: 'unset' }, crm: CRM });
    const brought = screen.getByRole('combobox', { name: COPY.DEAL_FIELD_BROUGHT_BY }) as HTMLSelectElement;
    expect(brought.selectedOptions[0]!.textContent).toBe('Not set yet');
    expect(screen.getByRole('combobox', { name: COPY.DEAL_FIELD_PARTNER_OWNER })).toBeInTheDocument();
    await user.selectOptions(brought, 'us');
    expect(onChange).toHaveBeenCalledWith({ broughtBy: 'us' });
    await user.click(screen.getByRole('button', { name: `${COPY.DEAL_FIELD_NEXT_STEP}: Send the quote` }));
    const box = screen.getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP });
    await user.clear(box);
    await user.type(box, 'Call them{Enter}');
    expect(onChange).toHaveBeenCalledWith({ nextStep: 'Call them' });
  });

  it('marks a deal that is only in Desk, and keeps it editable', () => {
    row({ crm: CRM });
    expect(screen.getByText(COPY.CRM_NOT_IN('Twenty'))).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: COPY.CRM_OPEN('Twenty') })).toBeNull();
    expect(screen.queryByText(COPY.CRM_HELD('Twenty'))).toBeNull();
    expect(screen.getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toBeInTheDocument();
  });

  it('without a connected CRM (disconnected), a deal from it is as a deal here: its fields are controls and it can be removed', () => {
    const removed = vi.fn();
    row({ deal: FROM_CRM, onRemove: removed });
    expect(screen.getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toBeInTheDocument();
    expect(screen.queryByText(COPY.CRM_HELD('Twenty'))).toBeNull();
    expect(screen.getByRole('button', { name: COPY.REMOVE })).toBeInTheDocument();
  });

  it('offers Remove on a deal from the CRM too (its list asks what happens there), and on a deal only here', async () => {
    const removed = vi.fn();
    const { user } = row({ deal: FROM_CRM, crm: CRM, onRemove: removed });
    await user.click(screen.getByRole('button', { name: COPY.REMOVE }));
    expect(removed).toHaveBeenCalledTimes(1);
    cleanup();
    row({ crm: CRM, onRemove: removed });
    expect(screen.getByRole('button', { name: COPY.REMOVE })).toBeInTheDocument();
  });

  it('says nothing of a CRM when none is connected', () => {
    row();
    expect(screen.queryByText(/Twenty/)).toBeNull();
  });
});
