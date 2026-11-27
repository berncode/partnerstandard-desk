// @vitest-environment jsdom
import type { Deal } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageProvider } from '@/storage-context';

const params = vi.hoisted(() => ({ search: '' }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(params.search) }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { DealsPage } = await import('./deals-page');
type Remove = Parameters<typeof DealsPage>[0]['remove'];

const NORTH = 'p_north1';
const SOUTH = 'p_south1';
const partners = [
  { id: NORTH, accountId: 'a_north', company: 'Northwind Partners', partnerType: 'reseller' as const },
  { id: SOUTH, accountId: 'a_south', company: 'Southfield Tech', partnerType: 'technology' as const },
];

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: NORTH, customer: 'Contoso', customerWebsite: '', name: '', value: null, status: 'open', closedOn: null,
    broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', updatedAt: '2026-10-01T09:00:00.000Z', updatedBy: 'Anna', ...over,
  };
}
const DEALS = [
  deal({ id: 'd_open01', customer: 'Contoso', name: 'Rollout', value: 12000, nextStep: 'Send the quote' }),
  deal({ id: 'd_won001', customer: 'Fabrikam', partnerId: SOUTH, status: 'won', closedOn: '2026-10-02', value: 5000 }),
  deal({ id: 'd_lost01', customer: 'Tailspin', status: 'lost', closedOn: '2026-10-03' }),
];

const removeOk: Remove = async () => ({ ok: true, snapshot: { value: { companyId: 'co_abcdefghij', deals: [], registrations: [] }, issues: [] } });

type Issues = Parameters<typeof DealsPage>[0]['dealIssues'];

function setup(over: {
  deals?: Deal[]; currency?: 'EUR' | null; viewer?: boolean; remove?: Remove; known?: typeof partners; dealIssues?: Issues; partnerIssues?: Issues;
} = {}) {
  const remove = over.remove ?? vi.fn(removeOk);
  const user = userEvent.setup();
  render(
    <StorageProvider storage="memory" viewer={over.viewer ?? false}>
      <DealsPage deals={over.deals ?? DEALS} currency={over.currency === undefined ? 'EUR' : over.currency} partners={over.known ?? partners} remove={remove}
        dealIssues={over.dealIssues ?? []} partnerIssues={over.partnerIssues ?? []} />
    </StorageProvider>,
  );
  return { user, remove };
}
const rows = () => within(screen.getByRole('list', { name: COPY.DEALS_LIST })).getAllByRole('listitem');

beforeEach(() => {
  params.search = '';
  window.history.replaceState(null, '', '/deals');
  toast.error.mockClear();
});

describe('DealsPage', () => {
  it('lists the deals of two partners with each partner’s name and type, open first', () => {
    setup();
    const list = rows();
    expect(list).toHaveLength(3);
    expect(list[0]).toHaveTextContent('Contoso');
    expect(list[0]).toHaveTextContent('Northwind Partners');
    expect(list[0]).toHaveTextContent('Reseller');
    expect(list[0]).toHaveTextContent('Rollout');
    expect(list[0]).toHaveTextContent('Send the quote');
    expect(list[0]).toHaveTextContent('Open');
    expect(list[1]).toHaveTextContent('Fabrikam');
    expect(list[1]).toHaveTextContent('Southfield Tech');
    expect(list[1]).toHaveTextContent('Technology');
    expect(list[1]).toHaveTextContent('Won');
    expect(list[2]).toHaveTextContent('Lost');
    expect(screen.getByText(COPY.DEALS_CRM_NOTE)).toBeInTheDocument();
  });

  it('shows the value in the Company facts currency, or as a plain number when it is unknown', () => {
    setup();
    expect(rows()[0]).toHaveTextContent(/€\s?12,000|12,000\s?€|EUR\s?12,000/);
  });
  it('shows a plain number when the currency is unknown', () => {
    setup({ currency: null });
    expect(rows()[0]).toHaveTextContent('12,000');
    expect(rows()[0]).not.toHaveTextContent(/€|EUR/);
  });

  it('links each row to its partner with the right type open', () => {
    setup();
    expect(within(rows()[0]!).getByRole('link', { name: /Northwind Partners/ })).toHaveAttribute('href', '/partners/a_north?type=reseller');
    expect(within(rows()[1]!).getByRole('link', { name: /Southfield Tech/ })).toHaveAttribute('href', '/partners/a_south?type=technology');
  });

  it('has no control on a row that has a partner', () => {
    setup();
    expect(screen.queryByRole('button', { name: COPY.REMOVE })).not.toBeInTheDocument();
  });

  it('the filter Won shows only won deals, keeps the address and needs no other read', async () => {
    const { user, remove } = setup();
    await user.click(screen.getByRole('radio', { name: 'Won' }));
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent('Fabrikam');
    expect(window.location.search).toBe('?status=won');
    await user.click(screen.getByRole('radio', { name: COPY.ALL }));
    expect(rows()).toHaveLength(3);
    expect(window.location.search).toBe('');
    expect(remove).not.toHaveBeenCalled();
  });

  it('opens on the filter the address names', () => {
    params.search = 'status=lost';
    setup();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveTextContent('Tailspin');
    expect(screen.getByRole('radio', { name: 'Lost' })).toBeChecked();
  });

  it('says so when a filter has no deals', async () => {
    const { user } = setup({ deals: [deal()] });
    await user.click(screen.getByRole('radio', { name: 'Won' }));
    expect(screen.getByText(COPY.DEALS_FILTER_EMPTY('Won'))).toBeInTheDocument();
  });

  it('with no deals shows the empty state and no filter', () => {
    setup({ deals: [] });
    expect(screen.getByText(COPY.DEALS_EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  describe('rows the files cannot read', () => {
    const issue = { tab: 'Deals', row: 3, message: 'Value isn’t a number' };

    it('says the Deals sheet needs attention, above the list and on an empty list too', () => {
      setup({ dealIssues: [issue] });
      const note = screen.getByRole('note');
      expect(note).toHaveTextContent(COPY.DEALS_SHEET_ISSUES);
      expect(note).toHaveTextContent(COPY.NEEDS_ATTENTION_TEXT);
      expect(note).toHaveTextContent(`${COPY.ISSUE_WHERE('Deals', 3)}: ${issue.message}`);
      expect(rows()).toHaveLength(3);
    });

    it('says so when every row is one it cannot read', () => {
      setup({ deals: [], dealIssues: [issue] });
      expect(screen.getByRole('note')).toHaveTextContent(COPY.DEALS_SHEET_ISSUES);
      expect(screen.getByText(COPY.DEALS_EMPTY)).toBeInTheDocument();
    });

    it('says nothing when both reads have no issue', () => {
      setup();
      expect(screen.queryByRole('note')).toBeNull();
    });
  });

  describe('a deal whose partner type is gone', () => {
    const orphan = [deal({ id: 'd_orph01', partnerId: 'p_gone01', customer: 'Adventure Works' })];

    it('shows Removed partner, no link, and Remove after a confirmation', async () => {
      const remove = vi.fn(removeOk);
      const { user } = setup({ deals: orphan, remove });
      const row = rows()[0]!;
      expect(row).toHaveTextContent(COPY.DEALS_REMOVED_PARTNER);
      expect(within(row).queryByRole('link')).not.toBeInTheDocument();
      await user.click(within(row).getByRole('button', { name: COPY.REMOVE }));
      const dialog = screen.getByRole('dialog', { name: COPY.DEAL_REMOVE_TITLE });
      expect(remove).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE }));
      await waitFor(() => expect(remove).toHaveBeenCalledWith({ id: 'd_orph01' }));
      await waitFor(() => expect(screen.getByText(COPY.DEALS_EMPTY)).toBeInTheDocument());
    });

    it('offers a viewer no Remove', () => {
      setup({ deals: orphan, viewer: true });
      expect(rows()[0]).toHaveTextContent(COPY.DEALS_REMOVED_PARTNER);
      expect(screen.queryByRole('button', { name: COPY.REMOVE })).not.toBeInTheDocument();
    });

    it('offers no Remove while the Partners file has a row it cannot read, and says the Partners sheet needs attention', () => {
      const partnerIssue = { tab: 'Partners', row: 5, message: 'Partner type isn’t one of the types' };
      setup({ deals: orphan, partnerIssues: [partnerIssue] });
      expect(rows()[0]).toHaveTextContent(COPY.DEALS_REMOVED_PARTNER);
      expect(screen.queryByRole('button', { name: COPY.REMOVE })).not.toBeInTheDocument();
      const note = screen.getByRole('note');
      expect(note).toHaveTextContent(COPY.PARTNERS_SHEET_ISSUES);
      expect(note).toHaveTextContent(`${COPY.ISSUE_WHERE('Partners', 5)}: ${partnerIssue.message}`);
    });

    it('keeps the deal and says why when the removal is refused', async () => {
      const remove: Remove = async () => ({ ok: false, error: 'forbidden', message: 'Not allowed.' });
      const { user } = setup({ deals: orphan, remove });
      await user.click(screen.getByRole('button', { name: COPY.REMOVE }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: COPY.REMOVE }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not allowed.'));
      expect(rows()).toHaveLength(1);
    });
  });
});
