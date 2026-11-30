// @vitest-environment jsdom
import type { Deal } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DealsImportDialog, type AcceptDealsProposal, type ImportDeals } from './deals-import-dialog';

const PARTNER = 'p_abc123';

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: PARTNER, customer: 'Northwind', customerWebsite: '', name: 'Renewal', value: null, status: 'open',
    stage: 'registered', stageSince: '2026-10-01', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
    lead: null, crmId: null, updatedAt: null, updatedBy: 'Anna', ...over,
  };
}

const TABLE = ['Customer,Deal,Value,Status,Closed on', 'Contoso,Rollout,12000,Open,', 'Fabrikam,Pilot,5000,Won,2026-09-30', 'Tailspin,Upgrade,,,'].join('\n');

function setup(options: { deals?: Deal[]; importDeals?: ImportDeals } = {}) {
  const importDeals: ImportDeals = options.importDeals ?? vi.fn(async (input) => ({
    ok: true as const, snapshot: { value: { companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] }, added: (input.changes as unknown[]).length,
  }));
  const onOpenChange = vi.fn();
  const onImported = vi.fn();
  const user = userEvent.setup();
  render(<DealsImportDialog open onOpenChange={onOpenChange} partnerId={PARTNER} deals={options.deals ?? []} importDeals={importDeals} onImported={onImported} />);
  return { user, importDeals, onOpenChange, onImported };
}

async function paste(user: ReturnType<typeof userEvent.setup>, text: string) {
  fireEvent.change(screen.getByRole('textbox', { name: COPY.DEALS_IMPORT_PASTE }), { target: { value: text } });
  await user.click(screen.getByRole('button', { name: COPY.SHOW_PREVIEW }));
}
const box = (customer: string) => screen.getByRole('checkbox', { name: COPY.IMPORT_ROW(customer) });

describe('DealsImportDialog', () => {
  it('shows three pasted rows ticked and marked New', async () => {
    const { user } = setup();
    expect(screen.getByRole('dialog', { name: COPY.DEALS_IMPORT_TITLE })).toBeInTheDocument();
    expect(screen.getByText(COPY.DEALS_IMPORT_HELP)).toBeInTheDocument();
    await paste(user, TABLE);
    for (const customer of ['Contoso', 'Fabrikam', 'Tailspin']) expect(box(customer)).toBeChecked();
    expect(screen.getAllByText(COPY.DEALS_IMPORT_NEW)).toHaveLength(3);
    expect(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(3) })).toBeEnabled();
  });

  it('leaves a row that is already on the list unticked and disabled', async () => {
    const { user } = setup({ deals: [deal()] });
    await paste(user, 'Customer,Deal\nNorthwind,Renewal\nContoso,Rollout');
    expect(box('Northwind')).not.toBeChecked();
    expect(box('Northwind')).toBeDisabled();
    expect(screen.getByText(COPY.DEALS_IMPORT_SAME)).toBeInTheDocument();
    expect(box('Contoso')).toBeChecked();
    expect(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(1) })).toBeEnabled();
  });

  it('disables a row that repeats an earlier row of the paste, and says so', async () => {
    const { user } = setup();
    await paste(user, 'Customer,Deal\nContoso,Rollout\nContoso,Rollout\nFabrikam,Pilot');
    const boxes = screen.getAllByRole('checkbox', { name: COPY.IMPORT_ROW('Contoso') });
    expect(boxes[0]).toBeChecked();
    expect(boxes[1]).toBeDisabled();
    expect(boxes[1]).not.toBeChecked();
    expect(within(boxes[1]!.closest('tr')!).getByText(COPY.DEAL_IMPORT_TWICE)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(2) })).toBeEnabled();
  });

  it('disables a row with a value it cannot read, and says why', async () => {
    const { user } = setup();
    await paste(user, 'Customer,Value\nContoso,12k\nFabrikam,500');
    expect(box('Contoso')).toBeDisabled();
    expect(box('Contoso')).not.toBeChecked();
    expect(screen.getByText(COPY.DEAL_IMPORT_BAD_VALUE('12k'))).toBeInTheDocument();
  });

  it('shows each row’s close date, and disables a won or lost row without one', async () => {
    const { user } = setup();
    await paste(user, 'Customer,Status,Closed on\nContoso,Won,2026-09-30\nFabrikam,Lost,\nTailspin,Open,');
    const table = screen.getByRole('table', { name: COPY.PREVIEW });
    expect(within(table).getByRole('columnheader', { name: COPY.DEAL_FIELD_CLOSED_ON })).toBeInTheDocument();
    const contoso = box('Contoso').closest('tr')!;
    expect(within(contoso).getByText('2026-09-30')).toBeInTheDocument();
    expect(box('Contoso')).toBeChecked();
    expect(box('Fabrikam')).toBeDisabled();
    expect(box('Fabrikam')).not.toBeChecked();
    expect(within(box('Fabrikam').closest('tr')!).getByText(COPY.DEAL_IMPORT_NEEDS_DATE)).toBeInTheDocument();
    expect(box('Tailspin')).toBeChecked();
    expect(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(2) })).toBeEnabled();
  });

  it('sends one add for each ticked row, for this partner, once', async () => {
    const { user, importDeals, onImported, onOpenChange } = setup();
    await paste(user, TABLE);
    await user.click(box('Fabrikam'));
    await user.click(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(2) }));
    await waitFor(() => expect(onImported).toHaveBeenCalledWith(2));
    expect(importDeals).toHaveBeenCalledTimes(1);
    const input = vi.mocked(importDeals).mock.calls[0]![0] as { partnerId: string; changes: Array<{ kind: string; values: Record<string, unknown> }> };
    expect(input.partnerId).toBe(PARTNER);
    expect(input.changes.map((c) => [c.kind, c.values.customer, c.values.partnerId])).toEqual([['add', 'Contoso', PARTNER], ['add', 'Tailspin', PARTNER]]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps the dialog open with the reason when the server refuses', async () => {
    const importDeals: ImportDeals = vi.fn(async () => ({ ok: false as const, error: 'invalid' as const, message: 'Customer is too long.' }));
    const { user, onImported, onOpenChange } = setup({ importDeals });
    await paste(user, TABLE);
    await user.click(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(3) }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(COPY.IMPORT_REFUSED)).toBeInTheDocument();
    expect(within(alert).getByText('Customer is too long.')).toBeInTheDocument();
    expect(onImported).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(3) })).toBeEnabled();
  });

  it('says so, and offers no add, for more than 500 rows', async () => {
    const { user } = setup();
    const rows = Array.from({ length: 501 }, (_, i) => `Customer ${i},Pilot`);
    await paste(user, ['Customer,Deal', ...rows].join('\n'));
    expect(screen.getByText(COPY.DEALS_IMPORT_TOO_MANY_ROWS(500))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Add \d+ deals?$/ })).toBeNull();
  });

  it('says when the pasted text has no table, in the words of the deals table', async () => {
    const { user } = setup();
    await paste(user, 'just some words');
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.DEALS_IMPORT_NO_COLUMNS);
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('says the same for a table without a Customer column', async () => {
    const { user } = setup();
    await paste(user, 'Deal,Value\nPilot,5000');
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.DEALS_IMPORT_NO_COLUMNS);
    expect(screen.queryByText(COPY.NO_TABLE)).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('reads a table whose only column is Customer', async () => {
    const { user } = setup();
    await paste(user, 'Customer\nContoso\nFabrikam');
    expect(box('Contoso')).toBeChecked();
    expect(box('Fabrikam')).toBeChecked();
    expect(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(2) })).toBeEnabled();
  });

  it('refuses a file over the size limit', async () => {
    const { user } = setup();
    const file = new File(['x'], 'deals.csv', { type: 'text/csv' });
    Object.defineProperty(file, 'size', { value: 3 * 1024 * 1024 });
    await user.upload(screen.getByLabelText(COPY.UPLOAD_CSV), file);
    expect(await screen.findByText(COPY.FILE_TOO_BIG)).toBeInTheDocument();
  });

  it('reads a file into the preview', async () => {
    const { user } = setup();
    await user.upload(screen.getByLabelText(COPY.UPLOAD_CSV), new File([TABLE], 'deals.csv', { type: 'text/csv' }));
    expect(await screen.findByRole('checkbox', { name: COPY.IMPORT_ROW('Contoso') })).toBeChecked();
  });
});

describe('DealsImportDialog: an agent’s deals proposal', () => {
  /** The proposal's deals, as `dealProposalTable` gives them: the paste's own columns. */
  const PROPOSED = {
    headers: ['Customer', 'Customer website', 'Deal', 'Value', 'Status', 'Closed on', 'Brought by', 'Our owner', 'Next step'],
    rows: [
      ['Contoso', '', 'Rollout', '12000', 'Open', '', '', '', ''],
      ['Fabrikam', '', 'Pilot', '', 'Won', '', '', '', ''],
      ['Northwind', '', 'Renewal', '', '', '', '', '', ''],
      ['Tailspin', '', 'Upgrade', '5000', 'Won', '2026-10-20', '', '', ''],
    ],
  };

  function review(acceptProposal: AcceptDealsProposal = vi.fn(async () => ({ ok: true as const }))) {
    const importDeals: ImportDeals = vi.fn();
    const onOpenChange = vi.fn();
    const onImported = vi.fn();
    const user = userEvent.setup();
    render(<DealsImportDialog open onOpenChange={onOpenChange} partnerId={PARTNER} deals={[deal({ name: 'Renewal' })]} importDeals={importDeals}
      onImported={onImported} initial={PROPOSED} proposal={{ proposalId: 'prp_deals' }} acceptProposal={acceptProposal} />);
    return { user, importDeals, acceptProposal, onOpenChange, onImported };
  }

  it('opens on the paste’s preview filled in, with the paste’s rules, and Add accepts the ticked rows by their place', async () => {
    const { user, importDeals, acceptProposal, onImported, onOpenChange } = review();
    const dialog = screen.getByRole('dialog', { name: COPY.PROPOSAL_REVIEW_DEALS });
    expect(within(dialog).getByText(`${COPY.PROPOSAL_BY(COPY.DESK_AGENT)}. ${COPY.PROPOSAL_TICK_HINT}`)).toBeInTheDocument();
    // No paste box: the preview at once.
    expect(screen.queryByRole('textbox', { name: COPY.DEALS_IMPORT_PASTE })).toBeNull();
    expect(box('Contoso')).toBeChecked();
    expect(box('Tailspin')).toBeChecked();
    // A won deal without a date, and one on the list already, can't be ticked.
    expect(box('Fabrikam')).toBeDisabled();
    expect(screen.getByText(COPY.DEAL_IMPORT_NEEDS_DATE)).toBeInTheDocument();
    expect(box('Northwind')).toBeDisabled();
    expect(screen.getByText(COPY.DEALS_IMPORT_SAME)).toBeInTheDocument();

    await user.click(box('Contoso'));
    await user.click(box('Contoso'));
    await user.click(box('Tailspin'));
    await user.click(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(1) }));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith(1));
    expect(acceptProposal).toHaveBeenCalledTimes(1);
    expect(acceptProposal).toHaveBeenCalledWith({ proposalId: 'prp_deals', ticked: [0] });
    expect(importDeals).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps the preview open with the reason when the accept is refused; Cancel closes it and answers nothing', async () => {
    const acceptProposal: AcceptDealsProposal = vi.fn(async () => ({ ok: false as const, message: COPY.CRM_ADD_THERE('Twenty') }));
    const { user, onImported, onOpenChange } = review(acceptProposal);
    await user.click(screen.getByRole('button', { name: COPY.DEALS_IMPORT_ADD(2) }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(COPY.CRM_ADD_THERE('Twenty'))).toBeInTheDocument();
    expect(onImported).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: COPY.BACK })).toBeNull();
    await user.click(screen.getByRole('button', { name: COPY.CANCEL }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(acceptProposal).toHaveBeenCalledTimes(1);
  });
});
