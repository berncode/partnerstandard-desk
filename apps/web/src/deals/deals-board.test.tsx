// @vitest-environment jsdom
import type { Deal, DealFlow } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { partnerHref } from '@/partner/partner-model';
import { DealsBoard } from './deals-board';

const partners = [{ id: 'p_res001', accountId: 'a_lit001', company: 'Litware Group', partnerType: 'reseller' as const }];
function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: '', name: 'Rollout', value: 12000, status: 'open', stage: 'demo',
    stageSince: '2026-12-03', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
    lead: null, crmId: null, updatedAt: '2026-12-01T09:00:00.000Z', updatedBy: 'Sam', ...over,
  };
}
const show = (deals: Deal[], known = partners, flows: DealFlow[] = []) =>
  render(<DealsBoard deals={deals} partners={known} currency="EUR" today="2026-12-10" flows={flows} />);
/** Litware’s agreement: Together at Demo, nothing else set. */
const AGREED: DealFlow = {
  id: 'df_aaaaaa', partnerId: 'p_res001', registered: null, first_call: null, demo: 'together', negotiation: null,
  updatedAt: '2026-11-20T09:00:00.000Z', updatedBy: 'Sam',
};
const region = (name: string) => screen.getByRole('region', { name, hidden: true });

describe('DealsBoard', () => {
  it('has four columns in stage order, each with its count', () => {
    show([deal(), deal({ id: 'd_bbbbbb', stage: null })]);
    const regions = screen.getAllByRole('region', { hidden: true });
    expect(regions.map((r) => within(r).getByRole('heading', { hidden: true }).textContent)).toEqual(['Registered', 'First call', 'Demo', 'Negotiation']);
    expect(within(region('Registered')).getByText('1')).toBeInTheDocument();
    expect(within(region('First call')).getByText('0')).toBeInTheDocument();
    expect(within(region('Demo')).getByText('1')).toBeInTheDocument();
  });
  it('a card shows the customer, deal, partner, type, value and since, and one link to the partner', () => {
    show([deal()]);
    const card = within(region('Demo')).getByRole('listitem');
    for (const text of ['Northwind', 'Rollout', 'Litware Group', 'Reseller', '€12,000', 'since 3 Dec']) expect(card).toHaveTextContent(text);
    const links = within(card).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', partnerHref('a_lit001', 'reseller', 'deals'));
  });
  it('a since of another year names the year; no since, no line', () => {
    show([deal({ stageSince: '2025-12-03' }), deal({ id: 'd_bbbbbb', stage: 'negotiation', stageSince: null })]);
    expect(within(region('Demo')).getByRole('listitem')).toHaveTextContent('since 3 Dec 2025');
    expect(within(region('Negotiation')).getByRole('listitem')).not.toHaveTextContent('since');
  });
  it('a card’s last line: since and lead', () => {
    show([
      deal(),
      deal({ id: 'd_bbbbbb', customer: 'Moss Cafe', lead: 'us' }),
      deal({ id: 'd_cccccc', customer: 'Fabrikam', stage: 'negotiation' }),
    ], partners, [AGREED]);
    const card = (customer: string) => screen.getAllByTestId('deal-card').find((c) => c.textContent?.includes(customer))!;
    expect(within(card('Northwind')).getByText('since 3 Dec · Together')).toBeInTheDocument();
    expect(within(card('Moss Cafe')).getByText('since 3 Dec · We lead · changed for this deal')).toBeInTheDocument();
    // Nothing agreed for Negotiation: since alone.
    expect(within(card('Fabrikam')).getByText('since 3 Dec')).toBeInTheDocument();
    expect(card('Fabrikam')).not.toHaveTextContent('·');
  });
  it('a lead without a since (a deal saved before stages) shows the lead alone; neither, no line', () => {
    show([deal({ stageSince: null }), deal({ id: 'd_bbbbbb', customer: 'Moss Cafe', stage: 'negotiation', stageSince: null, value: null })], partners, [AGREED]);
    const card = (customer: string) => screen.getAllByTestId('deal-card').find((c) => c.textContent?.includes(customer))!;
    expect(within(card('Northwind')).getByText(COPY.DEAL_LEAD_SHOWN('Together', false))).toBeInTheDocument();
    expect(card('Northwind')).not.toHaveTextContent('since');
    expect(card('Moss Cafe').querySelectorAll('p')).toHaveLength(3);
  });
  it('another partner type’s agreement is not this card’s', () => {
    show([deal()], partners, [{ ...AGREED, partnerId: 'p_other1', demo: 'us' }]);
    expect(within(region('Demo')).getByRole('listitem')).not.toHaveTextContent('·');
  });
  it('a deal whose partner type is gone reads Removed partner, with no link', () => {
    show([deal()], []);
    const card = within(region('Demo')).getByRole('listitem');
    expect(card).toHaveTextContent('Removed partner');
    expect(within(card).queryByRole('link')).toBeNull();
  });
});
