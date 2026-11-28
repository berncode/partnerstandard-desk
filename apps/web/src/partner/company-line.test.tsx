// @vitest-environment jsdom
import { anAccount, sampleBook } from '@partner-desk/core/test-builders';
import { COPY } from '@partner-desk/copy';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }) }));

import { CompanyLine } from './details';
import { renderPartner } from './test-harness';

const full = anAccount({ vertical: 'IT services', subVertical: 'Managed security', targetCustomerType: 'smb', comments: 'Met at the summit' });
const show = (account = full, readOnly = false) => renderPartner(<CompanyLine />, sampleBook({ accounts: [account] }), { readOnly });
const line = () => screen.getByTestId('company-line');
/** The value beside `label` in the opened rows (a row's label, then its value); null while the rows are closed. */
const rowValue = (label: string) => screen.queryAllByText(label).find((el) => el.tagName === 'P')?.nextElementSibling ?? null;

describe('the company line', () => {
  it('is one group, named Company', () => {
    show();
    expect(screen.getByRole('group', { name: COPY.FIELD_COMPANY })).toBe(line());
  });

  it('reads Company, then each fact with its label beside its value', () => {
    show();
    expect(line()).toHaveTextContent(COPY.FIELD_COMPANY);
    for (const [label, value] of [
      [COPY.FIELD_VERTICAL, 'IT services'], [COPY.FIELD_SUB_VERTICAL, 'Managed security'], [COPY.FIELD_TARGET_CUSTOMER_TYPE, 'SMB'], [COPY.FIELD_COMMENTS, 'Met at the summit'],
    ] as const) {
      expect(within(line()).getByText(label)).toBeInTheDocument();
      expect(within(line()).getByText(value)).toBeInTheDocument();
    }
  });

  it('leaves out empty fields and a Target customer type of Unknown', () => {
    show(anAccount({ vertical: 'IT services', subVertical: '', targetCustomerType: 'unknown', comments: '' }));
    expect(within(line()).getByText(COPY.FIELD_VERTICAL)).toBeInTheDocument();
    for (const label of [COPY.FIELD_SUB_VERTICAL, COPY.FIELD_TARGET_CUSTOMER_TYPE, COPY.FIELD_COMMENTS]) expect(within(line()).queryByText(label)).toBeNull();
  });

  it('says so when nothing is left', () => {
    show(anAccount({ vertical: '', subVertical: '', targetCustomerType: 'unknown', comments: '' }));
    expect(line()).toHaveTextContent(COPY.COMPANY_DETAILS_EMPTY);
  });

  it('opens the four fields in place and closes them with Done, the button keeping focus', async () => {
    const user = userEvent.setup();
    show();
    const edit = screen.getByRole('button', { name: COPY.EDIT_COMPANY_DETAILS });
    expect(edit).toHaveAttribute('aria-expanded', 'false');
    expect(edit).toHaveTextContent(COPY.EDIT);
    expect(screen.queryByRole('button', { name: `${COPY.FIELD_VERTICAL}: IT services` })).toBeNull();
    await user.click(edit);
    const done = screen.getByRole('button', { name: COPY.DONE });
    expect(done).toBe(edit);
    expect(done).toHaveAttribute('aria-expanded', 'true');
    expect(done).toHaveFocus();
    expect(screen.getByRole('button', { name: `${COPY.FIELD_VERTICAL}: IT services` })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: COPY.FIELD_TARGET_CUSTOMER_TYPE })).toBeInTheDocument();
    await user.click(done);
    expect(screen.queryByRole('combobox', { name: COPY.FIELD_TARGET_CUSTOMER_TYPE })).toBeNull();
    expect(screen.getByRole('button', { name: COPY.EDIT_COMPANY_DETAILS })).toHaveFocus();
  });

  it('saves a change as today, with the label Partner updated', async () => {
    const user = userEvent.setup();
    const { dispatched } = show();
    await user.click(screen.getByRole('button', { name: COPY.EDIT_COMPANY_DETAILS }));
    await user.click(screen.getByRole('button', { name: `${COPY.FIELD_VERTICAL}: IT services` }));
    await user.keyboard('{Control>}a{/Control}Security{Enter}');
    expect(dispatched.at(-1)).toEqual({
      change: { kind: 'update', entity: 'account', id: 'a_abc123', patch: { vertical: 'Security' } }, options: { label: COPY.PARTNER_UPDATED },
    });
    expect(line()).toHaveTextContent('Security');
  });

  it('read only: Show all, named Show all company details, opens the rows with their values and no input', async () => {
    const user = userEvent.setup();
    show(full, true);
    const button = screen.getByRole('button', { name: COPY.SHOW_ALL_COMPANY_DETAILS });
    expect(button).toHaveTextContent(COPY.SHOW_ALL);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(rowValue(COPY.FIELD_VERTICAL)).toBeNull();
    await user.click(button);
    for (const [label, value] of [
      [COPY.FIELD_VERTICAL, 'IT services'], [COPY.FIELD_SUB_VERTICAL, 'Managed security'], [COPY.FIELD_TARGET_CUSTOMER_TYPE, 'SMB'], [COPY.FIELD_COMMENTS, 'Met at the summit'],
    ] as const) expect(rowValue(label), label).toHaveTextContent(value);
    expect(screen.queryByRole('button', { name: `${COPY.FIELD_VERTICAL}: IT services` })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('button', { name: COPY.DONE })).toHaveAttribute('aria-expanded', 'true');
  });
});
