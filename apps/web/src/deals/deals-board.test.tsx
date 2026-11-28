// @vitest-environment jsdom
import type { Deal } from '@partner-desk/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { partnerHref } from '@/partner/partner-model';
import { DealsBoard } from './deals-board';

const partners = [{ id: 'p_res001', accountId: 'a_lit001', company: 'Litware Group', partnerType: 'reseller' as const }];
function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_res001', customer: 'Northwind', customerWebsite: '', name: 'Rollout', value: 12000, status: 'open', stage: 'demo',
    stageSince: '2026-12-03', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
    lead: null, updatedAt: '2026-12-01T09:00:00.000Z', updatedBy: 'Sam', ...over,
  };
}
const show = (deals: Deal[], known = partners) => render(<DealsBoard deals={deals} partners={known} currency="EUR" today="2026-12-10" />);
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
  it('a deal whose partner type is gone reads Removed partner, with no link', () => {
    show([deal()], []);
    const card = within(region('Demo')).getByRole('listitem');
    expect(card).toHaveTextContent('Removed partner');
    expect(within(card).queryByRole('link')).toBeNull();
  });
});
