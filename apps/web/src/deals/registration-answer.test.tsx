// @vitest-environment jsdom
import type { CustomerMatches } from '@partner-desk/commands';
import type { DealBook, RegistrationRules } from '@partner-desk/core';
import { COPY, CRM_NAMES, DECLINE_REASON_LABELS } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FABRIKAM_DECLINED, LITWARE, northwindDeal, PEOPLE, registration, REGISTRATION_PARTNERS } from './registration-fixtures';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const answered = vi.hoisted(() => vi.fn());
vi.mock('@/proposals/waiting-store', () => ({ noteAnswered: answered }));

const { RegistrationAnswer } = await import('./registration-answer');
type Props = Parameters<typeof RegistrationAnswer>[0];

const RULES: RegistrationRules = { protect: 90, extend: 30, answer: 48, conflict: 'first' };
const subject = registration();
const snapshot = (over: Partial<DealBook> = {}): Snapshot<DealBook> => ({ value: { companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm: [], ...over }, issues: [] });
const acceptedBook = snapshot({
  deals: [northwindDeal({ id: 'd_new001', partnerId: LITWARE.id, status: 'open', broughtBy: 'partner', closedOn: null })],
  registrations: [registration({ state: 'accepted', answeredOn: '2026-11-27', protectedUntil: '2027-02-25', dealId: 'd_new001', updatedAt: '2026-11-27T10:00:00.000Z' })],
});

function setup(over: Partial<Props> = {}) {
  const accept = vi.fn(async () => ({ ok: true as const, snapshot: acceptedBook, dealId: 'd_new001' }));
  const decline = vi.fn(async () => ({ ok: true as const, snapshot: snapshot() }));
  const props: Props = {
    registration: subject, deals: [northwindDeal()], registrations: [subject, FABRIKAM_DECLINED], partners: REGISTRATION_PARTNERS, people: PEOPLE,
    rules: RULES, currency: 'EUR', mail: true, canAnswer: true, answers: { accept, decline }, onClose: vi.fn(), onAnswered: vi.fn(), onConflict: vi.fn(), ...over,
  };
  const user = userEvent.setup();
  render(<RegistrationAnswer {...props} />);
  const dialog = screen.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') });
  return { user, dialog, props, accept, decline };
}

beforeEach(() => {
  toast.error.mockClear();
  toast.success.mockClear();
  answered.mockClear();
});

describe('RegistrationAnswer', () => {
  it('shows who registered and what they have done, the other claims on this customer with partner and state, and the rule', () => {
    const { dialog } = setup();
    expect(dialog).toHaveTextContent(COPY.REGISTERED_BY('Lena Ortiz', '27 Nov 2026'));
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_WORK(subject.workDone));
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_SAME_CUSTOMER);
    const list = within(dialog).getByRole('list', { name: COPY.REGISTRATION_SAME_CUSTOMER });
    const lines = within(list).getAllByRole('listitem');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent('Tailspin');
    expect(lines[0]).toHaveTextContent('Won');
    expect(lines[1]).toHaveTextContent('Fabrikam');
    expect(lines[1]).toHaveTextContent('Declined');
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_RULE(COPY.FACTS_CONFLICT_FIRST));
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_PIPELINE);
  });

  it('names the case-by-case rule when that is the company’s', () => {
    const { dialog } = setup({ rules: { ...RULES, conflict: 'case' } });
    expect(dialog).toHaveTextContent('Your rule: You decide, case by case');
  });

  it('never lists the deal this registration became, and says so when nothing else is there', () => {
    const became = registration({ state: 'accepted', dealId: 'd_new001', protectedUntil: '2027-02-25' });
    const { dialog } = setup({ registration: became, registrations: [became], deals: [northwindDeal({ id: 'd_new001', partnerId: LITWARE.id })] });
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_NO_SAME_CUSTOMER);
    expect(within(dialog).queryByRole('list', { name: COPY.REGISTRATION_SAME_CUSTOMER })).not.toBeInTheDocument();
  });

  it('says who registered when the person is no longer in People', () => {
    const { dialog } = setup({ people: [] });
    expect(dialog).toHaveTextContent(COPY.REGISTERED_BY_GONE('27 Nov 2026'));
  });

  it('accepts with the row’s expectedUpdatedAt as read, tells until when the deal is protected and hands over the new file', async () => {
    const { user, dialog, accept, props } = setup();
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await waitFor(() => expect(accept).toHaveBeenCalledTimes(1));
    expect(accept).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z' });
    await waitFor(() => expect(props.onAnswered).toHaveBeenCalledWith(acceptedBook));
    expect(toast.success).toHaveBeenCalledWith('Accepted. Northwind is on the list, protected until 25 Feb 2027.');
    expect(answered).toHaveBeenCalledWith('dr_a00001');
  });

  it('presses Accept once even when pressed twice', async () => {
    const { user, dialog, accept } = setup();
    const button = within(dialog).getByRole('button', { name: COPY.REGISTRATION_ACCEPT });
    await user.dblClick(button);
    await waitFor(() => expect(accept).toHaveBeenCalled());
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it('needs a reason to decline: three radio buttons, none chosen first, Decline disabled until one is', async () => {
    const { user, dialog, decline } = setup();
    const group = within(dialog).getByRole('group', { name: COPY.REGISTRATION_REASON_LABEL });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => (r as HTMLInputElement).labels?.[0]?.textContent)).toEqual([DECLINE_REASON_LABELS.known, DECLINE_REASON_LABELS.details, DECLINE_REASON_LABELS.further]);
    expect(radios.every((r) => !(r as HTMLInputElement).checked)).toBe(true);
    const button = within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(decline).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('radio', { name: DECLINE_REASON_LABELS.details }));
    expect(button).toBeEnabled();
  });

  it('declines with the reason and the optional line (at most 300), and tells the person sees the reason', async () => {
    const { user, dialog, decline, props } = setup();
    await user.click(within(dialog).getByRole('radio', { name: DECLINE_REASON_LABELS.further }));
    const line = within(dialog).getByRole('textbox', { name: COPY.REGISTRATION_NOTE_LABEL });
    expect(line).toHaveAttribute('maxlength', '300');
    await user.type(line, 'Tailspin has the deal.');
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await waitFor(() => expect(decline).toHaveBeenCalledTimes(1));
    expect(decline).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z', reason: 'further', note: 'Tailspin has the deal.' });
    await waitFor(() => expect(props.onAnswered).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith('Declined. Lena Ortiz sees the reason.');
    expect(answered).toHaveBeenCalledWith('dr_a00001');
  });

  it('sends no note when the line is empty', async () => {
    const { user, dialog, decline } = setup();
    await user.click(within(dialog).getByRole('radio', { name: DECLINE_REASON_LABELS.known }));
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await waitFor(() => expect(decline).toHaveBeenCalled());
    expect(decline).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z', reason: 'known' });
  });

  it('a second answer shows the conflict message, reads the page again and notes no answer', async () => {
    const accept = vi.fn(async () => ({ ok: false as const, error: 'conflict' as const, message: COPY.REGISTRATION_ANSWERED }));
    const { user, dialog, props } = setup({ answers: { accept, decline: vi.fn() } });
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.REGISTRATION_ANSWERED));
    expect(props.onConflict).toHaveBeenCalledTimes(1);
    expect(props.onAnswered).not.toHaveBeenCalled();
    expect(answered).not.toHaveBeenCalled();
  });

  it('a registration that is gone (not_found) is a stale screen too: it says so and reads the page again', async () => {
    const decline = vi.fn(async () => ({ ok: false as const, error: 'not_found' as const, message: COPY.GONE }));
    const { user, dialog, props } = setup({ answers: { accept: vi.fn(), decline } });
    await user.click(within(dialog).getByRole('radio', { name: DECLINE_REASON_LABELS.known }));
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.GONE));
    expect(props.onConflict).toHaveBeenCalledTimes(1);
    expect(props.onAnswered).not.toHaveBeenCalled();
    expect(answered).not.toHaveBeenCalled();
  });

  it('another refusal shows its message and keeps the answer open for another try', async () => {
    const decline = vi.fn(async () => ({ ok: false as const, error: 'unavailable' as const, message: COPY.ACTION_FAILED }));
    const { user, dialog, props } = setup({ answers: { accept: vi.fn(), decline } });
    await user.click(within(dialog).getByRole('radio', { name: DECLINE_REASON_LABELS.known }));
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.ACTION_FAILED));
    expect(props.onConflict).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE })).toBeEnabled();
  });

  it('a call that throws shows the failure message', async () => {
    const accept = vi.fn(async () => { throw new Error('network'); });
    const { user, dialog } = setup({ answers: { accept, decline: vi.fn() } });
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.ACTION_FAILED));
  });

  it('says the answer shows only on their page when email is not set up', () => {
    const { dialog } = setup({ mail: false });
    expect(dialog).toHaveTextContent('Email isn’t set up, so Lena Ortiz sees your answer only on their page.');
  });

  it('says nothing about email when it is set up', () => {
    const { dialog } = setup();
    expect(dialog).not.toHaveTextContent('Email isn’t set up');
  });

  it('offers a person who may not answer (a viewer, or an answered row) the facts and no way to answer', () => {
    const { dialog } = setup({ canAnswer: false });
    expect(within(dialog).queryByRole('button', { name: COPY.REGISTRATION_ACCEPT })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: COPY.REGISTRATION_DECLINE })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(COPY.REGISTRATION_PIPELINE);
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_SAME_CUSTOMER);
  });

  it('not connected to a CRM: no Twenty section, and Accept sends no CRM choice', async () => {
    const { user, dialog, accept } = setup();
    expect(dialog).not.toHaveTextContent(COPY.REGISTRATION_CRM_TITLE('Twenty'));
    expect(within(dialog).queryByRole('group', { name: COPY.REGISTRATION_ACCEPT_HOW })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await waitFor(() => expect(accept).toHaveBeenCalledTimes(1));
    expect(accept.mock.calls[0]).toEqual([{ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z' }]);
  });
});

describe('RegistrationAnswer while Twenty is connected', () => {
  const NORTHWIND = { id: 'crm-nw', name: 'Northwind', website: 'northwind.example' };
  type Match = CustomerMatches['deals'][number];
  const match = (id: string, name: string, partner: Match['partner'], over: Partial<Match> = {}): Match => ({
    id, name, stageLabel: 'Meeting', ownerName: 'Ruth Meyer', partner, ...over,
  });
  const FREE = match('opp-free', 'Northwind rollout', { kind: 'none' });
  const THIS = match('opp-lit', 'Northwind expansion', { kind: 'this', dealId: null }, { stageLabel: 'Proposal', ownerName: '' });
  const LISTED = match('opp-listed', 'Northwind support', { kind: 'this', dealId: 'd_list01' });
  const OTHER = match('opp-contoso', 'Northwind pilot', { kind: 'other', name: 'Contoso Partners' });
  const found = (deals: Match[], companies = [NORTHWIND]) => ({ ok: true as const, lookedUp: true, companies, deals });

  function connected(answer: () => Promise<Awaited<ReturnType<NonNullable<Props['crm']>['matches']>>>, over: Partial<Props> = {}) {
    const matches = vi.fn(answer);
    return { matches, ...setup({ crm: { kind: 'twenty', name: 'Twenty', matches }, ...over }) };
  }
  const radios = (dialog: HTMLElement) => within(within(dialog).getByRole('group', { name: COPY.REGISTRATION_ACCEPT_HOW })).getAllByRole('radio') as HTMLInputElement[];
  const acceptButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: COPY.REGISTRATION_ACCEPT });

  it('looks up the customer’s website for this partner type, and shows each open deal there in place of the pipeline line', async () => {
    const { dialog, matches } = connected(async () => found([FREE, THIS, LISTED, OTHER]));
    const list = await within(dialog).findByRole('list', { name: COPY.REGISTRATION_CRM_TITLE('Twenty') });
    expect(matches).toHaveBeenCalledWith({ website: 'northwind.example', partnerId: 'p_lit001' });
    expect(within(dialog).getByRole('heading', { name: COPY.REGISTRATION_CRM_TITLE('Twenty') })).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(COPY.REGISTRATION_PIPELINE);
    const lines = within(list).getAllByRole('listitem');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toHaveTextContent('Northwind rollout');
    expect(lines[0]).toHaveTextContent('Meeting · Ruth Meyer');
    expect(lines[0]).toHaveTextContent(COPY.REGISTRATION_CRM_NO_PARTNER);
    expect(lines[1]).toHaveTextContent(COPY.REGISTRATION_CRM_THIS);
    expect(lines[1]).toHaveTextContent('Proposal');
    expect(lines[1]).not.toHaveTextContent('·');
    expect(lines[2]).toHaveTextContent(COPY.REGISTRATION_CRM_ON_LIST);
    expect(lines[3]).toHaveTextContent(COPY.REGISTRATION_CRM_OTHER('Contoso Partners'));
  });

  it('with a deal to link, picks nothing: Accept is off until the person picks Create or a deal', async () => {
    const { dialog } = connected(async () => found([FREE, THIS, LISTED, OTHER]));
    await within(dialog).findByRole('list', { name: COPY.REGISTRATION_CRM_TITLE('Twenty') });
    expect(radios(dialog).map((r) => r.labels?.[0]?.textContent)).toEqual([
      COPY.REGISTRATION_CRM_CREATE('Twenty'), COPY.REGISTRATION_CRM_LINK('Twenty', 'Northwind rollout'),
      COPY.REGISTRATION_CRM_LINK('Twenty', 'Northwind expansion'), COPY.REGISTRATION_CRM_LINK('Twenty', 'Northwind support'),
    ]);
    expect(radios(dialog).every((r) => !r.checked)).toBe(true);
    expect(acceptButton(dialog)).toBeDisabled();
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_CRM_CREATE_HINT('Twenty'));
  });

  it('a deal that names another partner can’t be picked', async () => {
    const { dialog } = connected(async () => found([FREE, OTHER]));
    await within(dialog).findByRole('list', { name: COPY.REGISTRATION_CRM_TITLE('Twenty') });
    expect(within(dialog).queryByRole('radio', { name: COPY.REGISTRATION_CRM_LINK('Twenty', 'Northwind pilot') })).toBeNull();
    expect(radios(dialog)).toHaveLength(2);
  });

  it('accepts onto the deal picked: the link with its id in Twenty', async () => {
    const { user, dialog, accept, props } = connected(async () => found([FREE, THIS]));
    await user.click(await within(dialog).findByRole('radio', { name: COPY.REGISTRATION_CRM_LINK('Twenty', 'Northwind expansion') }));
    expect(acceptButton(dialog)).toBeEnabled();
    await user.click(acceptButton(dialog));
    await waitFor(() => expect(accept).toHaveBeenCalledTimes(1));
    expect(accept).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z', crm: { mode: 'link', crmDealId: 'opp-lit' } });
    await waitFor(() => expect(props.onAnswered).toHaveBeenCalledWith(acceptedBook));
  });

  it('accepts with Create once the person picks it', async () => {
    const { user, dialog, accept } = connected(async () => found([FREE]));
    await user.click(await within(dialog).findByRole('radio', { name: COPY.REGISTRATION_CRM_CREATE('Twenty') }));
    await user.click(acceptButton(dialog));
    await waitFor(() => expect(accept).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z', crm: { mode: 'create' } }));
  });

  it('with no deal to link, Create is picked: a company with no open deal, or only a deal of another partner', async () => {
    const { user, dialog, accept } = connected(async () => found([]));
    expect(await within(dialog).findByText(COPY.REGISTRATION_CRM_NO_DEALS('Twenty', 'Northwind'))).toBeInTheDocument();
    expect(radios(dialog)).toHaveLength(1);
    expect(radios(dialog)[0]).toBeChecked();
    await user.click(acceptButton(dialog));
    await waitFor(() => expect(accept).toHaveBeenCalledWith(expect.objectContaining({ crm: { mode: 'create' } })));
    cleanup();
    const other = connected(async () => found([OTHER]));
    await within(other.dialog).findByRole('list', { name: COPY.REGISTRATION_CRM_TITLE('Twenty') });
    expect(radios(other.dialog)).toHaveLength(1);
    expect(radios(other.dialog)[0]).toBeChecked();
    expect(acceptButton(other.dialog)).toBeEnabled();
  });

  it('no company with this website in Twenty: says so, and Create is picked', async () => {
    const { dialog } = connected(async () => found([], []));
    expect(await within(dialog).findByText(COPY.REGISTRATION_CRM_NONE('Twenty'))).toBeInTheDocument();
    expect(radios(dialog)[0]).toBeChecked();
  });

  it('no website to look up (none, or a free mail one): says so, and Create is picked', async () => {
    const { dialog } = connected(async () => ({ ok: true as const, lookedUp: false, companies: [], deals: [] }));
    expect(await within(dialog).findByText(COPY.REGISTRATION_CRM_NO_WEBSITE('Twenty'))).toBeInTheDocument();
    expect(radios(dialog)[0]).toBeChecked();
    expect(acceptButton(dialog)).toBeEnabled();
  });

  it('while Twenty is asked, Accept waits', () => {
    const { dialog } = connected(() => new Promise(() => {}));
    expect(dialog).toHaveTextContent(COPY.CRM_LOADING(CRM_NAMES.twenty));
    expect(acceptButton(dialog)).toBeDisabled();
    expect(dialog).not.toHaveTextContent(COPY.REGISTRATION_PIPELINE);
  });

  it('matches that can’t be read say so and keep Accept off; Decline still works', async () => {
    const { user, dialog, accept, decline } = connected(async () => ({ ok: false as const, error: 'unavailable' as const, message: COPY.CRM_UNREACHABLE('Twenty') }));
    expect(await within(dialog).findByText(COPY.CRM_UNREACHABLE('Twenty'))).toBeInTheDocument();
    expect(within(dialog).queryByRole('group', { name: COPY.REGISTRATION_ACCEPT_HOW })).toBeNull();
    expect(acceptButton(dialog)).toBeDisabled();
    await user.click(acceptButton(dialog));
    expect(accept).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('radio', { name: DECLINE_REASON_LABELS.known }));
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await waitFor(() => expect(decline).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z', reason: 'known' }));
  });

  it('a lookup that throws says Twenty can’t be reached, and Accept stays off', async () => {
    const { dialog } = connected(async () => { throw new Error('network'); });
    expect(await within(dialog).findByText(COPY.CRM_UNREACHABLE('Twenty'))).toBeInTheDocument();
    expect(acceptButton(dialog)).toBeDisabled();
  });

  it('with HubSpot: a lookup that throws says HubSpot can’t be reached, in its own words (no address is typed for it)', async () => {
    const matches = vi.fn(async () => { throw new Error('network'); });
    const { dialog } = setup({ crm: { kind: 'hubspot', name: 'HubSpot', matches } });
    expect(await within(dialog).findByText(COPY.HUBSPOT_UNREACHABLE)).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: COPY.REGISTRATION_CRM_TITLE('HubSpot') })).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/Twenty|at this address/);
    expect(acceptButton(dialog)).toBeDisabled();
  });

  it('a refused key says so, in the command’s words', async () => {
    const { dialog } = connected(async () => ({ ok: false as const, error: 'invalid' as const, message: COPY.CRM_KEY_REFUSED('Twenty') }));
    expect(await within(dialog).findByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeInTheDocument();
    expect(acceptButton(dialog)).toBeDisabled();
  });

  it('a person who may not answer sees no Twenty section, and Twenty isn’t asked', () => {
    const { dialog, matches } = connected(async () => found([FREE]), { canAnswer: false });
    expect(matches).not.toHaveBeenCalled();
    expect(dialog).not.toHaveTextContent(COPY.REGISTRATION_CRM_TITLE('Twenty'));
  });
});
