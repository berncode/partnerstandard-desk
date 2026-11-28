// @vitest-environment jsdom
import { person, sampleBook } from '@partner-desk/core/test-builders';
import { COPY, PERSON_ROLE_LABELS } from '@partner-desk/copy';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/app/(signed-in)/actions/partner-access', () => ({ partnerAccessRead: async () => ({ ok: true, links: [], mailConfigured: false }) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }) }));

import { AccessProvider } from './access-context';
import { PeopleLine } from './people';
import { renderPartner } from './test-harness';

const lena = person({ id: 'e_lena01', name: 'Lena Ortiz', role: 'seller', activeSeller: true, email: 'lena@example.com' });
const sara = person({ id: 'e_sara01', name: 'Sara Diaz', role: 'sponsor', activeSeller: false, email: null });
const ben = person({ id: 'e_benk01', name: 'Ben Kim', role: 'contact', activeSeller: false, email: null });
const show = (people = [lena, sara, ben], readOnly = false) =>
  renderPartner(<AccessProvider><PeopleLine /></AccessProvider>, sampleBook({ people }), { readOnly });
const line = () => screen.getByTestId('people-line');

describe('the People line', () => {
  it('is one group, named People, with each person one item of its list', () => {
    show();
    expect(screen.getByRole('group', { name: COPY.PEOPLE_TITLE })).toBe(line());
    expect(within(within(line()).getByRole('list')).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      `Lena Ortiz ${PERSON_ROLE_LABELS.seller} · ${COPY.ACTIVE_SELLER}`, `Sara Diaz ${PERSON_ROLE_LABELS.sponsor}`, `Ben Kim ${PERSON_ROLE_LABELS.contact}`,
    ]);
  });

  it('shows each person once with their role, the active seller marked, and the count', () => {
    show();
    expect(line()).toHaveTextContent(COPY.PEOPLE_TITLE);
    for (const [name, role] of [['Lena Ortiz', 'seller'], ['Sara Diaz', 'sponsor'], ['Ben Kim', 'contact']] as const) {
      expect(within(line()).getAllByText(name)).toHaveLength(1);
      expect(line()).toHaveTextContent(PERSON_ROLE_LABELS[role]);
    }
    expect(within(line()).getAllByText(COPY.ACTIVE_SELLER)).toHaveLength(1);
    expect(within(line()).getByText(COPY.ACTIVE_SELLERS(1))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Name: Lena Ortiz' })).toBeNull();
  });

  it('with no people says so and offers Add person', () => {
    show([]);
    expect(line()).toHaveTextContent(COPY.PEOPLE_EMPTY);
    expect(screen.getByRole('button', { name: COPY.ADD_PERSON })).toBeInTheDocument();
  });

  it('Add person opens the form without the list, and the new person shows in the line', async () => {
    const user = userEvent.setup();
    show([lena]);
    await user.click(screen.getByRole('button', { name: COPY.ADD_PERSON }));
    expect(screen.getByRole('form', { name: COPY.NEW_PERSON })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Name: Lena Ortiz' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: COPY.FIELD_NAME }), 'Tom Berg');
    await user.click(screen.getByRole('button', { name: COPY.ADD }));
    expect(screen.queryByRole('form', { name: COPY.NEW_PERSON })).toBeNull();
    expect(within(line()).getByText('Tom Berg')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Name: Tom Berg' })).toBeNull();
  });

  it('Change opens the rows with Access and delete, and Done closes them, the button keeping focus', async () => {
    const user = userEvent.setup();
    show();
    const change = screen.getByRole('button', { name: COPY.CHANGE_PEOPLE });
    expect(change).toHaveAttribute('aria-expanded', 'false');
    expect(change).toHaveTextContent(COPY.CHANGE_PEOPLE_BUTTON);
    await user.click(change);
    const done = screen.getByRole('button', { name: COPY.DONE });
    expect(done).toBe(change);
    expect(done).toHaveAttribute('aria-expanded', 'true');
    expect(done).toHaveFocus();
    expect(screen.getByText(COPY.PEOPLE_TEXT)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Name: Lena Ortiz' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Access for Lena Ortiz' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: COPY.DELETE_NAMED('Ben Kim') })).toBeInTheDocument();
    await user.click(done);
    expect(screen.queryByRole('button', { name: 'Name: Lena Ortiz' })).toBeNull();
    expect(screen.getByRole('button', { name: COPY.CHANGE_PEOPLE })).toHaveFocus();
  });

  it('read only: Show all, named Show all people, opens the rows as text, with no Add person and no controls', async () => {
    const user = userEvent.setup();
    show([lena, ben], true);
    expect(screen.queryByRole('button', { name: COPY.ADD_PERSON })).toBeNull();
    expect(screen.queryByRole('button', { name: COPY.CHANGE_PEOPLE })).toBeNull();
    const button = screen.getByRole('button', { name: COPY.SHOW_ALL_PEOPLE });
    expect(button).toHaveTextContent(COPY.SHOW_ALL);
    expect(screen.queryByText('lena@example.com')).toBeNull();
    await user.click(button);
    // The rows are open: their description, each person's email and name as text, and each role shown, not changeable.
    expect(screen.getByText(COPY.PEOPLE_TEXT)).toBeInTheDocument();
    expect(screen.getByText('lena@example.com')).toBeInTheDocument();
    expect(within(line()).getAllByText('Ben Kim')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Name: Lena Ortiz' })).toBeNull();
    expect(screen.getAllByRole('combobox', { name: COPY.FIELD_ROLE })).toHaveLength(2);
    for (const box of screen.getAllByRole('combobox')) expect(box).toBeDisabled();
    expect(screen.queryByRole('button', { name: COPY.DELETE_NAMED('Ben Kim') })).toBeNull();
    expect(screen.queryByRole('button', { name: COPY.ADD_PERSON })).toBeNull();
  });

  it('twelve people all show once', () => {
    const many = Array.from({ length: 12 }, (_, i) => person({ id: `e_many${String(i).padStart(2, '0')}`, name: `Person Number${i}`, role: 'contact', activeSeller: false }));
    show(many);
    for (const p of many) expect(within(line()).getAllByText(p.name)).toHaveLength(1);
  });

  it('keeps a typed entry when the list opens and closes, and still offers Add person with the list open', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: COPY.ADD_PERSON }));
    await user.type(screen.getByRole('textbox', { name: COPY.FIELD_NAME }), 'Tom Berg');
    await user.click(screen.getByRole('button', { name: COPY.CHANGE_PEOPLE }));
    expect(screen.getByRole('button', { name: 'Name: Lena Ortiz' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: COPY.FIELD_NAME })).toHaveValue('Tom Berg');
    await user.click(screen.getByRole('button', { name: COPY.DONE }));
    expect(screen.queryByRole('button', { name: 'Name: Lena Ortiz' })).toBeNull();
    expect(screen.getByRole('textbox', { name: COPY.FIELD_NAME })).toHaveValue('Tom Berg');
    await user.click(screen.getByRole('button', { name: COPY.CANCEL }));
    await user.click(screen.getByRole('button', { name: COPY.CHANGE_PEOPLE }));
    expect(screen.getByRole('button', { name: COPY.ADD_PERSON })).toBeInTheDocument();
  });

  it('puts the form on its own row, not inside the line beside the buttons', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: COPY.ADD_PERSON }));
    const form = screen.getByRole('form', { name: COPY.NEW_PERSON });
    expect(form.parentElement).toBe(line());
    expect(form.previousElementSibling).toContainElement(screen.getByRole('button', { name: COPY.CHANGE_PEOPLE }));
  });

  it('gives focus back to Add person after a person is added', async () => {
    const user = userEvent.setup();
    show([lena]);
    await user.click(screen.getByRole('button', { name: COPY.ADD_PERSON }));
    await user.type(screen.getByRole('textbox', { name: COPY.FIELD_NAME }), 'Tom Berg');
    await user.click(screen.getByRole('button', { name: COPY.ADD }));
    expect(screen.getByRole('button', { name: COPY.ADD_PERSON })).toHaveFocus();
  });
});
