// @vitest-environment jsdom
import type { Deal, DealBook, DealFlow, Registration, RegistrationRules } from '@partner-desk/core';
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StorageProvider } from '@/storage-context';
import { DEALS_HEADING_ID } from './deals-heading';
import type { DealsCrm } from './crm-info';
import type { DealPartner } from './deals-page';
import { FABRIKAM_DECLINED, LITWARE, northwindDeal, PEOPLE, registration, REGISTRATION_PARTNERS } from './registration-fixtures';

// The address as Next.js gives it: useSearchParams follows pushState and replaceState, as in the app.
const nav = vi.hoisted(() => ({ listeners: new Set<() => void>() }));
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react');
  const subscribe = (listener: () => void) => { nav.listeners.add(listener); return () => { nav.listeners.delete(listener); }; };
  return { useSearchParams: () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search)) };
});
for (const name of ['pushState', 'replaceState'] as const) {
  const original = window.history[name].bind(window.history);
  window.history[name] = (...args: Parameters<History['pushState']>) => { original(...args); nav.listeners.forEach((listener) => listener()); };
}
/** The address the page opens on: `/deals` and this query. */
const at = (query: string) => window.history.replaceState(null, '', query ? `/deals?${query}` : '/deals');
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const answered = vi.hoisted(() => vi.fn());
vi.mock('@/proposals/waiting-store', () => ({ noteAnswered: answered }));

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
    id: 'd_aaaaaa', partnerId: NORTH, customer: 'Contoso', customerWebsite: '', name: '', value: null, status: 'open', stage: 'registered',
    stageSince: '2026-10-01', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
    lead: null, crmId: null, updatedAt: '2026-10-01T09:00:00.000Z', updatedBy: 'Anna', ...over,
  };
}
const DEALS = [
  deal({ id: 'd_open01', customer: 'Contoso', name: 'Rollout', value: 12000, nextStep: 'Send the quote' }),
  deal({ id: 'd_won001', customer: 'Fabrikam', partnerId: SOUTH, status: 'won', closedOn: '2026-10-02', value: 5000 }),
  deal({ id: 'd_lost01', customer: 'Tailspin', status: 'lost', closedOn: '2026-10-03' }),
];

const removeOk: Remove = async () => ({ ok: true, snapshot: { value: { companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm: [] }, issues: [] } });

type Issues = Parameters<typeof DealsPage>[0]['dealIssues'];

type Answers = Parameters<typeof DealsPage>[0]['answers'];
const RULES: RegistrationRules = { protect: 90, extend: 30, answer: 48, conflict: 'first' };

type Over = {
  deals?: Deal[]; currency?: 'EUR' | null; viewer?: boolean; remove?: Remove; known?: DealPartner[]; dealIssues?: Issues; partnerIssues?: Issues;
  registrations?: Registration[]; answers?: Partial<Answers>; mail?: boolean; rules?: RegistrationRules; today?: string; readAt?: string;
  flows?: DealFlow[]; crm?: DealsCrm | null; crmActions?: Record<string, ReturnType<typeof vi.fn>>;
};

function setup(over: Over = {}) {
  const remove = over.remove ?? vi.fn(removeOk);
  const answers: Answers = {
    accept: vi.fn(), decline: vi.fn(), extend: vi.fn(), read: vi.fn(async () => ({ ok: true as const, deals: [], registrations: [] })), ...over.answers,
  };
  const user = userEvent.setup();
  // The route's own heading, as page.tsx renders it above the list.
  const page = (next: Over) => (
    <StorageProvider storage="memory" viewer={next.viewer ?? false}>
      <h1 id={DEALS_HEADING_ID} tabIndex={-1}>{COPY.NAV_DEALS}</h1>
      <DealsPage deals={next.deals ?? DEALS} currency={next.currency === undefined ? 'EUR' : next.currency} partners={next.known ?? partners} remove={remove}
        dealIssues={next.dealIssues ?? []} partnerIssues={next.partnerIssues ?? []}
        registrations={next.registrations ?? []} flows={next.flows ?? []} rules={next.rules ?? RULES} people={PEOPLE} answers={answers} mail={next.mail ?? true} today={next.today ?? '2026-12-01'}
        readAt={next.readAt ?? '2026-12-01T08:00:00.000Z'} crm={next.crm ?? null} crmActions={next.crmActions as never} />
    </StorageProvider>
  );
  const view = render(page(over));
  /** The loader read again (a move back to the page): the same page, kept alive, gets the new props. */
  const readAgain = (next: Over) => view.rerender(page({ ...over, ...next }));
  return { user, remove, answers, readAgain };
}
const rows = () => within(screen.getByRole('list', { name: COPY.DEALS_LIST })).getAllByRole('listitem');

beforeEach(() => {
  at('');
  toast.error.mockClear();
  toast.success.mockClear();
  answered.mockClear();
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
    expect(list[0]).toHaveTextContent('Registered');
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
    expect(within(rows()[0]!).getByRole('link', { name: /Northwind Partners/ })).toHaveAttribute('href', '/partners/a_north?type=reseller&tab=deals');
    expect(within(rows()[1]!).getByRole('link', { name: /Southfield Tech/ })).toHaveAttribute('href', '/partners/a_south?type=technology&tab=deals');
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
    at('status=lost');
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

describe('registrations', () => {
  const NORTHWIND = registration();
  const WOODGROVE = registration({ id: 'dr_a00002', customer: 'Woodgrove', customerWebsite: 'woodgrove.example', name: '', value: null, registeredById: 'e_benk01', answerBy: '2026-11-28T09:30:00.000Z', workDone: 'One call.' });
  const book = (over: Partial<{ deals: Deal[]; registrations: Registration[] }> = {}) => ({
    known: [...partners, ...REGISTRATION_PARTNERS],
    deals: [...DEALS, northwindDeal()], registrations: [NORTHWIND, WOODGROVE, FABRIKAM_DECLINED], ...over,
  });
  const group = () => screen.getByRole('list', { name: COPY.REGISTRATIONS_WAITING });
  const snap = (value: Partial<DealBook>): Snapshot<DealBook> => ({ value: { companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows: [], crm: [], ...value }, issues: [] });
  const acceptedFile = snap({
    deals: [...DEALS, northwindDeal(), northwindDeal({ id: 'd_new001', partnerId: LITWARE.id, status: 'open', closedOn: null, broughtBy: 'partner' })],
    registrations: [registration({ state: 'accepted', answeredOn: '2026-11-27', protectedUntil: '2027-02-25', dealId: 'd_new001' }), WOODGROVE, FABRIKAM_DECLINED],
  });

  it('puts "Waiting for your answer" above the deals, the earlier answer first, and keeps waiting rows out of the deal rows', () => {
    setup(book());
    const waiting = within(group()).getAllByRole('listitem');
    expect(waiting).toHaveLength(2);
    expect(waiting[0]).toHaveTextContent('Woodgrove');
    expect(waiting[1]).toHaveTextContent('Northwind');
    expect(waiting[1]).toHaveTextContent('Registered by Lena Ortiz on 27 Nov 2026');
    expect(waiting[1]).toHaveTextContent('What they have done so far: Two calls with their IT lead. A demo is booked.');
    expect(within(waiting[1]!).getByRole('button', { name: COPY.REGISTRATION_ACCEPT })).toBeInTheDocument();
    expect(within(waiting[1]!).getByRole('button', { name: COPY.REGISTRATION_DECLINE })).toBeInTheDocument();
    const heading = screen.getByRole('heading', { name: COPY.REGISTRATIONS_WAITING });
    expect(heading.compareDocumentPosition(screen.getByRole('list', { name: COPY.DEALS_LIST })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The four deals are all the deal rows there are: neither waiting nor declined registrations are among them.
    expect(rows()).toHaveLength(4);
    expect(rows().map((row) => row.textContent).join(' ')).not.toContain('Woodgrove');
  });

  it('counts no registration with the deals under any filter', async () => {
    const { user } = setup(book());
    for (const [name, count] of [['Open', 1], ['Won', 2], ['Lost', 1], [COPY.ALL, 4]] as const) {
      await user.click(screen.getByRole('radio', { name }));
      expect(rows()).toHaveLength(count);
    }
  });

  it('offers the filter Declined, which lists declined registrations with reason, line and day, and not the deals', async () => {
    const { user } = setup(book());
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['All', 'Open', 'Won', 'Lost', 'Declined']);
    await user.click(screen.getByRole('radio', { name: 'Declined' }));
    expect(window.location.search).toBe('?status=declined');
    const row = within(screen.getByRole('list', { name: COPY.DEALS_FILTER_DECLINED })).getByRole('listitem');
    expect(row).toHaveTextContent('Fabrikam');
    expect(row).toHaveTextContent('The customer is already known');
    expect(row).toHaveTextContent('Seen in May.');
    expect(row).toHaveTextContent('Declined on 28 Nov 2026');
    expect(screen.queryByRole('list', { name: COPY.DEALS_LIST })).not.toBeInTheDocument();
    expect(screen.queryByRole('list', { name: COPY.REGISTRATIONS_WAITING })).not.toBeInTheDocument();
  });

  it('opens on Declined when the address says so', () => {
    at('status=declined');
    setup(book());
    expect(screen.getByRole('radio', { name: 'Declined' })).toBeChecked();
    expect(screen.getByRole('list', { name: COPY.DEALS_FILTER_DECLINED })).toBeInTheDocument();
  });

  it('shows the waiting group and the filter when there is no deal yet', () => {
    setup(book({ deals: [] }));
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(within(group()).getAllByRole('listitem')).toHaveLength(2);
  });

  it('?registration= opens that registration’s answer at once, with the other claims on the customer and the rule', () => {
    at('registration=dr_a00001');
    setup(book());
    const dialog = screen.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') });
    const lines = within(within(dialog).getByRole('list', { name: COPY.REGISTRATION_SAME_CUSTOMER })).getAllByRole('listitem');
    expect(lines.map((l) => l.textContent)).toEqual([expect.stringContaining('Tailspin'), expect.stringContaining('Fabrikam')]);
    expect(lines[0]).toHaveTextContent('Won');
    expect(lines[1]).toHaveTextContent('Declined');
    expect(dialog).toHaveTextContent('Your rule: First to register wins, with proof of work');
    expect(dialog).toHaveTextContent(COPY.REGISTRATION_PIPELINE);
  });

  it('?registration= of an id that is not there shows nothing and breaks nothing', () => {
    at('registration=dr_zzzzzz');
    setup(book());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rows()).toHaveLength(4);
  });

  it('?registration= of one that was answered opens its facts without a way to answer', () => {
    at('registration=dr_a00003');
    setup(book());
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: COPY.REGISTRATION_ACCEPT })).not.toBeInTheDocument();
  });

  it('opens the answer from a row’s Accept and drops ?registration= from the address on close', async () => {
    at('registration=dr_a00001');
    const { user } = setup(book());
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: COPY.CLOSE }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.search).toBe('');
    await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    expect(screen.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') })).toBeInTheDocument();
  });

  it('Accept: the row leaves the group, the deal shows among the open deals, and the sidebar count goes down', async () => {
    const accept = vi.fn(async () => ({ ok: true as const, snapshot: acceptedFile, dealId: 'd_new001' }));
    const { user } = setup({ ...book(), answers: { accept } });
    await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith('Accepted. Northwind is on the list, protected until 25 Feb 2027.');
    expect(answered).toHaveBeenCalledWith('dr_a00001');
    expect(within(group()).getAllByRole('listitem')).toHaveLength(1);
    expect(rows()).toHaveLength(5);
    expect(rows().some((r) => r.textContent?.includes('Litware Group') && r.textContent.includes('Registered'))).toBe(true);
  });

  it('Decline: the row leaves the group and shows under Declined', async () => {
    const decline = vi.fn(async () => ({
      ok: true as const,
      snapshot: snap({ deals: [...DEALS, northwindDeal()], registrations: [registration({ state: 'declined', answeredOn: '2026-11-28', reason: 'details' }), WOODGROVE, FABRIKAM_DECLINED] }),
    }));
    const { user } = setup({ ...book(), answers: { decline } });
    await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'Required details are missing' }));
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await waitFor(() => expect(decline).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z', reason: 'details' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Declined. Lena Ortiz sees the reason.'));
    expect(within(group()).getAllByRole('listitem')).toHaveLength(1);
    await user.click(screen.getByRole('radio', { name: 'Declined' }));
    expect(within(screen.getByRole('list', { name: COPY.DEALS_FILTER_DECLINED })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('an answer that came too late shows the conflict message and reads the page again: one deal, the list as it is now', async () => {
    const accept = vi.fn(async () => ({ ok: false as const, error: 'conflict' as const, message: COPY.REGISTRATION_ANSWERED }));
    const read = vi.fn(async () => ({
      ok: true as const, deals: acceptedFile.value.deals, registrations: acceptedFile.value.registrations,
    }));
    const { user } = setup({ ...book(), answers: { accept, read } });
    await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.REGISTRATION_ANSWERED));
    await waitFor(() => expect(read).toHaveBeenCalledWith({ withRules: true }));
    await waitFor(() => expect(within(group()).getAllByRole('listitem')).toHaveLength(1));
    expect(rows()).toHaveLength(5);
    expect(answered).not.toHaveBeenCalled();
  });

  it('after Accept, focus goes to the heading of the waiting group while another one still waits', async () => {
    const accept = vi.fn(async () => ({ ok: true as const, snapshot: acceptedFile, dealId: 'd_new001' }));
    const { user } = setup({ ...book(), answers: { accept } });
    await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('heading', { name: COPY.REGISTRATIONS_WAITING })).toHaveFocus());
  });

  it('after the last waiting one is declined from ?registration= (no row opened it), focus goes to the page’s heading', async () => {
    at('registration=dr_a00001');
    const decline = vi.fn(async () => ({
      ok: true as const,
      snapshot: snap({ deals: [...DEALS, northwindDeal()], registrations: [registration({ state: 'declined', answeredOn: '2026-11-28', reason: 'known' }), FABRIKAM_DECLINED] }),
    }));
    const { user } = setup({ ...book({ registrations: [NORTHWIND, FABRIKAM_DECLINED] }), answers: { decline } });
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: 'The customer is already known' }));
    await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('list', { name: COPY.REGISTRATIONS_WAITING })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: COPY.NAV_DEALS })).toHaveFocus());
  });

  it('closing without an answer leaves focus to the dialog, as before', async () => {
    const { user } = setup(book());
    await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_DECLINE }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: COPY.REGISTRATIONS_WAITING })).not.toHaveFocus();
    expect(screen.getByRole('heading', { level: 1, name: COPY.NAV_DEALS })).not.toHaveFocus();
  });

  describe('a page Next.js kept alive since an earlier visit', () => {
    it('opens the answer the address names when the address changes, without a new mount', async () => {
      setup(book());
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      act(() => window.history.pushState(null, '', '/deals?registration=dr_a00001'));
      expect(await screen.findByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') })).toBeInTheDocument();
    });

    it('takes the lists the loader read again, and opens a registration that came in since', async () => {
      const { user, readAgain } = setup(book({ registrations: [FABRIKAM_DECLINED] }));
      expect(screen.queryByRole('list', { name: COPY.REGISTRATIONS_WAITING })).not.toBeInTheDocument();
      // This week's line: the address names the new one, and the loader's new read has it.
      act(() => window.history.pushState(null, '', '/deals?registration=dr_a00001'));
      readAgain({ ...book(), readAt: '2026-12-01T09:00:00.000Z' });
      expect(await screen.findByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') })).toBeInTheDocument();
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(within(group()).getAllByRole('listitem')).toHaveLength(2);
    });

    it('the same read (no new readAt) keeps what the page changed since', async () => {
      const accept = vi.fn(async () => ({ ok: true as const, snapshot: acceptedFile, dealId: 'd_new001' }));
      const { user, readAgain } = setup({ ...book(), answers: { accept } });
      await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
      await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
      await waitFor(() => expect(within(group()).getAllByRole('listitem')).toHaveLength(1));
      readAgain({});
      expect(within(group()).getAllByRole('listitem')).toHaveLength(1);
    });

    it('opening from a row writes ?registration= to the address, so the address and the dialog agree', async () => {
      const { user } = setup(book());
      await user.click(within(within(group()).getAllByRole('listitem')[1]!).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
      expect(window.location.search).toBe('?registration=dr_a00001');
      expect(screen.getByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') })).toBeInTheDocument();
    });
  });

  describe('the deal row of an accepted registration', () => {
    const LINE = 'Registered by Lena Ortiz on 27 Nov 2026. Protected until 25 Feb 2027.';
    const GIVEN = registration({ state: 'accepted', answeredOn: '2026-11-27', protectedUntil: '2027-02-25', dealId: 'd_open01', partnerId: NORTH });
    const withDeal = () => ({ ...book(), registrations: [GIVEN] });
    const row = () => rows().find((item) => item.textContent?.includes('Contoso'))!;

    it('says who registered it and until when, and Extend adds the days once', async () => {
      const extended = { ...GIVEN, protectedUntil: '2027-03-27', extendedOn: '2026-12-01', updatedAt: '2026-12-01T09:00:00.000Z' };
      const extend = vi.fn(async () => ({ ok: true as const, snapshot: snap({ deals: DEALS, registrations: [extended] }) }));
      const { user } = setup({ ...withDeal(), answers: { extend } });
      expect(within(row()).getByText(LINE)).toBeInTheDocument();
      await user.click(within(row()).getByRole('button', { name: 'Extend by 30 days' }));
      expect(extend).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: GIVEN.updatedAt });
      expect(await within(row()).findByText('Registered by Lena Ortiz on 27 Nov 2026. Protected until 27 Mar 2027, extended once.')).toBeInTheDocument();
      expect(within(row()).queryByRole('button', { name: /Extend/ })).not.toBeInTheDocument();
      expect(toast.success).toHaveBeenCalledWith(COPY.REGISTRATION_EXTENDED('27 Mar 2027'));
    });

    it('says the protection ended, with Extend while the deal is open and no protection at all once it is won', () => {
      const wonGiven = registration({ id: 'dr_a00009', state: 'accepted', protectedUntil: '2027-02-25', dealId: 'd_won001', partnerId: SOUTH });
      setup({ ...book(), registrations: [GIVEN, wonGiven], today: '2027-03-01' });
      expect(within(row()).getByText(/Protection ended on 25 Feb 2027/)).toBeInTheDocument();
      expect(within(row()).getByRole('button', { name: 'Extend by 30 days' })).toBeInTheDocument();
      const won = rows().find((item) => item.textContent?.includes('Fabrikam'))!;
      expect(within(won).queryByText(/Protect/)).not.toBeInTheDocument();
      expect(within(won).queryByRole('button', { name: /Extend/ })).not.toBeInTheDocument();
    });

    it('an ended, extended protection says so, on the Deals page too', () => {
      const given = { ...GIVEN, protectedUntil: '2027-03-27', extendedOn: '2027-02-20' };
      setup({ ...book(), registrations: [given], today: '2027-04-01' });
      expect(within(row()).getByText('Registered by Lena Ortiz on 27 Nov 2026. Protection ended on 27 Mar 2027, extended once.')).toBeInTheDocument();
      expect(within(row()).queryByRole('button', { name: /Extend/ })).not.toBeInTheDocument();
    });

    it('has no such line on a deal that did not come from a registration', () => {
      setup(withDeal());
      expect(within(rows().find((item) => item.textContent?.includes('Tailspin'))!).queryByText(/Registered/)).not.toBeInTheDocument();
    });

    it('shows a viewer the line and no button', () => {
      setup({ ...withDeal(), viewer: true });
      expect(within(row()).getByText(LINE)).toBeInTheDocument();
      expect(within(row()).queryByRole('button', { name: /Extend/ })).not.toBeInTheDocument();
    });

    it('on a stale screen says so and reads the page again', async () => {
      const extend = vi.fn(async () => ({ ok: false as const, error: 'conflict' as const, message: COPY.CONFLICT }));
      const read = vi.fn(async () => ({ ok: true as const, deals: DEALS, registrations: [GIVEN] }));
      const { user } = setup({ ...withDeal(), answers: { extend, read } });
      await user.click(within(row()).getByRole('button', { name: 'Extend by 30 days' }));
      await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.CONFLICT));
      await waitFor(() => expect(read).toHaveBeenCalledWith({ withRules: true }));
    });
  });

  it('a viewer sees the waiting group without Accept and Decline', () => {
    setup({ ...book(), viewer: true });
    expect(within(group()).getAllByRole('listitem')).toHaveLength(2);
    expect(within(group()).queryByRole('button')).not.toBeInTheDocument();
  });

  it('a viewer who follows the link sees the facts and cannot answer', () => {
    at('registration=dr_a00001');
    setup({ ...book(), viewer: true });
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: COPY.REGISTRATION_ACCEPT })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
  });

  it('without email set up the answer says the person sees it only on their page', () => {
    at('registration=dr_a00001');
    setup({ ...book(), mail: false });
    expect(screen.getByRole('dialog')).toHaveTextContent('Email isn’t set up, so Lena Ortiz sees your answer only on their page.');
  });
});

describe('the stage as the pill, and the board', () => {
  const STAGED = [
    deal({ id: 'd_demo01', customer: 'Contoso', stage: 'demo', stageSince: '2026-11-20' }),
    deal({ id: 'd_none01', customer: 'Litware', stage: null, stageSince: null }),
    deal({ id: 'd_won001', customer: 'Fabrikam', partnerId: SOUTH, status: 'won', stage: 'demo', closedOn: '2026-10-02' }),
    deal({ id: 'd_lost01', customer: 'Tailspin', status: 'lost', stage: 'negotiation', closedOn: '2026-10-03' }),
  ];
  const regions = () => screen.getAllByRole('region').map((r) => within(r).getByRole('heading').textContent);

  it('an open deal’s pill says its stage, Registered for none; a won one says Won', () => {
    setup({ deals: STAGED });
    const byCustomer = (name: string) => rows().find((r) => r.textContent?.includes(name))!;
    expect(byCustomer('Contoso')).toHaveTextContent('Demo');
    expect(byCustomer('Litware')).toHaveTextContent('Registered');
    expect(byCustomer('Fabrikam')).toHaveTextContent('Won');
    expect(byCustomer('Tailspin')).toHaveTextContent('Lost');
  });

  it('Board: hides the status filter, shows the four columns, keeps the waiting group above, and writes the address', async () => {
    const { user } = setup({ deals: STAGED, registrations: [registration()], known: [...partners, ...REGISTRATION_PARTNERS] });
    await user.click(screen.getByRole('button', { name: COPY.LAYOUT_BOARD }));
    expect(screen.queryByRole('radiogroup', { name: COPY.DEALS_FILTER })).not.toBeInTheDocument();
    expect(regions()).toEqual(['Registered', 'First call', 'Demo', 'Negotiation']);
    expect(window.location.search).toBe('?layout=board');
    const waiting = screen.getByRole('heading', { name: COPY.REGISTRATIONS_WAITING });
    expect(waiting.compareDocumentPosition(screen.getAllByRole('region')[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const text = screen.getAllByRole('region').map((r) => r.textContent).join(' ');
    expect(text).toContain('Contoso');
    expect(text).toContain('Litware');
    expect(text).not.toContain('Fabrikam');
    expect(text).not.toContain('Tailspin');
  });

  it('opens on the board when the address names it', () => {
    at('layout=board');
    setup({ deals: STAGED });
    expect(regions()).toEqual(['Registered', 'First call', 'Demo', 'Negotiation']);
    expect(screen.getByRole('button', { name: COPY.LAYOUT_BOARD })).toHaveAttribute('aria-pressed', 'true');
  });

  it('List again shows the filter it had', async () => {
    const { user } = setup({ deals: STAGED });
    await user.click(screen.getByRole('radio', { name: 'Won' }));
    await user.click(screen.getByRole('button', { name: COPY.LAYOUT_BOARD }));
    await user.click(screen.getByRole('button', { name: COPY.LAYOUT_LIST }));
    expect(screen.getByRole('radio', { name: 'Won' })).toBeChecked();
    expect(window.location.search).toBe('?status=won');
    expect(rows()).toHaveLength(1);
  });

  it('a page kept alive follows the address’s layout on a new read', () => {
    const { readAgain } = setup({ deals: STAGED });
    expect(screen.queryAllByRole('region')).toHaveLength(0);
    at('layout=board');
    readAgain({ readAt: '2026-12-01T09:00:00.000Z' });
    expect(regions()).toEqual(['Registered', 'First call', 'Demo', 'Negotiation']);
    at('');
    readAgain({ readAt: '2026-12-01T10:00:00.000Z' });
    expect(screen.queryAllByRole('region')).toHaveLength(0);
  });

  it('the board’s cards show each open deal’s lead from its partner type’s agreement; a page kept alive takes a new read’s agreements', () => {
    const flow = (demo: DealFlow['demo']): DealFlow => ({
      id: 'df_north1', partnerId: NORTH, registered: 'partner', first_call: null, demo, negotiation: null, updatedAt: '2026-11-20T09:00:00.000Z', updatedBy: 'Anna',
    });
    at('layout=board');
    const { readAgain } = setup({ deals: STAGED, flows: [flow('together')] });
    const card = (customer: string) => screen.getAllByTestId('deal-card').find((c) => c.textContent?.includes(customer))!;
    expect(within(card('Contoso')).getByText('since 20 Nov · Together')).toBeInTheDocument();
    // Litware's deal has no stage: it reads Registered's lead, with no since.
    expect(within(card('Litware')).getByText('Partner leads')).toBeInTheDocument();
    readAgain({ flows: [flow('us')], readAt: '2026-12-01T09:00:00.000Z' });
    expect(within(card('Contoso')).getByText('since 20 Nov · We lead')).toBeInTheDocument();
  });

  it('reading again after an answer that came too late takes the agreements as they are now', async () => {
    const flow: DealFlow = {
      id: 'df_north1', partnerId: NORTH, registered: null, first_call: null, demo: 'us', negotiation: null, updatedAt: '2026-11-20T09:00:00.000Z', updatedBy: 'Anna',
    };
    const extend = vi.fn(async () => ({ ok: false as const, error: 'conflict' as const, message: COPY.CONFLICT }));
    const read = vi.fn(async () => ({ ok: true as const, deals: STAGED, registrations: [], flows: [flow] }));
    const accepted = registration({ state: 'accepted', answeredOn: '2026-11-27', dealId: 'd_demo01', partnerId: NORTH, protectedUntil: '2027-02-25' });
    const { user } = setup({ deals: STAGED, registrations: [accepted], answers: { extend, read } });
    await user.click(screen.getByRole('button', { name: 'Extend by 30 days' }));
    await waitFor(() => expect(read).toHaveBeenCalledWith({ withRules: true }));
    await user.click(screen.getByRole('button', { name: COPY.LAYOUT_BOARD }));
    expect(within(screen.getAllByTestId('deal-card').find((c) => c.textContent?.includes('Contoso'))!).getByText('since 20 Nov · We lead')).toBeInTheDocument();
  });

  it('with no open deal the board says No open deals.', async () => {
    const { user } = setup({ deals: STAGED.filter((d) => d.status !== 'open') });
    await user.click(screen.getByRole('button', { name: COPY.LAYOUT_BOARD }));
    expect(screen.getByText(COPY.DEALS_FILTER_EMPTY('Open'))).toBeInTheDocument();
    expect(screen.queryAllByRole('region')).toHaveLength(0);
  });
});

describe('DealsPage with a connected CRM', () => {
  const NOW = '2026-12-01T09:00:00.000Z';
  const CRM: DealsCrm = {
    kind: 'twenty', name: 'Twenty', status: 'active', matched: true, lastReadAt: '2026-12-01T08:59:00.000Z', openUrl: 'https://crm.example.com/object/opportunity/{id}', problems: [],
    stageLabels: {}, timeZone: 'Europe/Berlin', made: [],
  };
  const actions = () => ({
    read: vi.fn(async () => ({ ok: true as const, changed: 0, more: false })), pick: vi.fn(async () => ({ ok: true as const })),
    matches: vi.fn(async () => ({ ok: true as const, lookedUp: true, companies: [], deals: [] })),
    earlier: vi.fn(async () => ({ ok: true as const, deals: [], more: false })),
    link: vi.fn(), create: vi.fn(),
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => vi.useRealTimers());

  it('shows where the stages come from and when they were last read in the owner’s time zone, in place of the note about a CRM', () => {
    setup({ crm: CRM, crmActions: actions() });
    expect(screen.getByText('Stages and values come from Twenty, last read 1 Dec, 09:59.')).toBeInTheDocument();
    expect(screen.queryByText(COPY.DEALS_CRM_NOTE)).toBeNull();
    expect(screen.getByRole('button', { name: COPY.CRM_READ_NOW })).toBeInTheDocument();
  });

  it('connected but not matched: says to finish connecting on Integrations, with a link there, and has no Read now', () => {
    const crmActions = actions();
    setup({ crm: { ...CRM, matched: false, lastReadAt: null }, crmActions });
    expect(screen.getByText(COPY.CRM_FINISH('Twenty'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
    expect(screen.queryByRole('button', { name: COPY.CRM_READ_NOW })).toBeNull();
    expect(crmActions.read).not.toHaveBeenCalled();
  });

  it('still shows the note about a CRM when none is connected', () => {
    setup({ crmActions: actions() });
    expect(screen.getByText(COPY.DEALS_CRM_NOTE)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.CRM_READ_NOW })).toBeNull();
  });

  it('lists the deals that need the person, each with its text', () => {
    setup({
      crm: { ...CRM, problems: [{ crmDealId: 'c1', dealName: 'Rollout', kind: 'currency', detail: 'USD' }, { crmDealId: 'c2', dealName: 'Upgrade', kind: 'two_partners', detail: '' }] },
      crmActions: actions(),
    });
    expect(screen.getByRole('region', { name: COPY.CRM_PROBLEMS_TITLE('Twenty') })).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_CURRENCY(CRM_NAMES.twenty, 'Rollout', 'USD'))).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_TWO(CRM_NAMES.twenty, 'Upgrade'))).toBeInTheDocument();
  });

  it('picks the partner type of a deal, then reads the page again and shows what it holds now', async () => {
    const crmActions = actions();
    const read = vi.fn(async () => ({ ok: true as const, deals: [], registrations: [], crm: { ...CRM, problems: [] } }));
    const { user } = setup({
      crm: { ...CRM, problems: [{ crmDealId: 'c1', dealName: 'Rollout', kind: 'type', detail: 'a_north' }] }, crmActions,
      known: [...partners, { id: 'p_north2', accountId: 'a_north', company: 'Northwind Partners', partnerType: 'referral' }], answers: { read },
    });
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rollout' }), 'p_north2');
    expect(crmActions.pick).toHaveBeenCalledWith({ crmDealId: 'c1', partnerId: 'p_north2' });
    await waitFor(() => expect(read).toHaveBeenCalledWith({ withRules: true, withCrm: true }));
    await waitFor(() => expect(screen.queryByText(COPY.CRM_PROBLEMS_TITLE('Twenty'))).toBeNull());
  });

  it('reads the CRM when the last read is older than 2 minutes, then takes the new read', async () => {
    const crmActions = actions();
    const fresh = { ...CRM, lastReadAt: NOW };
    const read = vi.fn(async () => ({ ok: true as const, deals: [deal({ id: 'd_new001', customer: 'Brought by Twenty', crmId: 'opp-new' })], registrations: [], crm: fresh }));
    setup({ crm: { ...CRM, lastReadAt: '2026-12-01T08:00:00.000Z' }, crmActions, answers: { read } });
    await waitFor(() => expect(crmActions.read).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(read).toHaveBeenCalledWith({ withRules: true, withCrm: true }));
    expect(await screen.findByText('Brought by Twenty')).toBeInTheDocument();
    expect(screen.getByText('Stages and values come from Twenty, last read 1 Dec, 10:00.')).toBeInTheDocument();
  });

  it('marks each row: a link to the deal in Twenty, or that it is only here; and offers no Remove on a deal from Twenty', () => {
    setup({
      crm: CRM, crmActions: actions(), known: [partners[1]!],
      deals: [deal({ id: 'd_crm001', customer: 'Contoso', crmId: 'crm 1' }), deal({ id: 'd_here01', customer: 'Tailspin', partnerId: SOUTH })],
    });
    const [crmRow, hereRow] = rows();
    expect(within(crmRow!).getByRole('link', { name: COPY.CRM_OPEN('Twenty') })).toHaveAttribute('href', 'https://crm.example.com/object/opportunity/crm%201');
    expect(within(crmRow!).queryByRole('button', { name: COPY.REMOVE })).toBeNull();
    expect(within(hereRow!).getByText(COPY.CRM_NOT_IN('Twenty'))).toBeInTheDocument();
  });

  it('a deal of a removed partner that came from a CRM now disconnected has its Remove again, as without a CRM', () => {
    setup({ crm: null, deals: [deal({ id: 'd_crm001', partnerId: 'p_gone01', customer: 'Contoso', crmId: 'crm 1' })] });
    expect(within(rows()[0]!).getByRole('button', { name: COPY.REMOVE })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: COPY.CRM_OPEN('Twenty') })).toBeNull();
  });

  it('has no mark on a row without a CRM', () => {
    setup();
    expect(screen.queryByText(/Twenty/)).toBeNull();
  });

  it('lists a deal nobody has said who brought as a problem, linked to its partner’s Deals tab', () => {
    setup({ crm: CRM, crmActions: actions(), deals: [deal({ customer: 'Contoso', broughtBy: 'unset' })] });
    const line = screen.getByText(COPY.CRM_PROBLEM_BROUGHT_BY('Contoso')).closest('li')!;
    expect(within(line).getByRole('link')).toHaveAttribute('href', '/partners/a_north?type=reseller&tab=deals');
  });

  it('shows the lines with no Read now to a viewer, and reads nothing', () => {
    const crmActions = actions();
    setup({ crm: { ...CRM, lastReadAt: null }, crmActions, viewer: true });
    expect(screen.getByText(COPY.CRM_NOT_READ('Twenty'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.CRM_READ_NOW })).toBeNull();
    expect(crmActions.read).not.toHaveBeenCalled();
  });

  it('shows the refused key in place of the time, with a link to Integrations', () => {
    setup({ crm: { ...CRM, status: 'needs_key' }, crmActions: actions() });
    expect(screen.getByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
    expect(screen.queryByText(/last read/)).toBeNull();
  });

  it('shows the line and the problems with no deal yet, and no note', () => {
    setup({
      deals: [], crm: { ...CRM, problems: [{ crmDealId: 'c1', dealName: 'Rollout', kind: 'partner', detail: 'co-1' }] }, crmActions: actions(),
    });
    expect(screen.getByText(COPY.DEALS_EMPTY)).toBeInTheDocument();
    expect(screen.getByText(COPY.CRM_PROBLEM_PARTNER(CRM_NAMES.twenty, 'Rollout'))).toBeInTheDocument();
    expect(screen.getByText(/last read/)).toBeInTheDocument();
    expect(screen.queryByText(COPY.DEALS_CRM_NOTE)).toBeNull();
  });

  it('names the partner and the last day of a registration that still protects a deal Twenty no longer names it on', () => {
    const accepted = registration({ id: 'dr_prot01', partnerId: NORTH, state: 'accepted', answeredOn: '2026-11-27', protectedUntil: '2027-03-12', dealId: 'd_open01' });
    setup({
      registrations: [accepted], crm: { ...CRM, problems: [{ crmDealId: 'c5', dealName: 'Contoso rollout', kind: 'protected', detail: 'dr_prot01' }] }, crmActions: actions(),
    });
    expect(screen.getByText(COPY.CRM_PROBLEM_PROTECTED('Twenty', 'Northwind Partners', 'Contoso rollout', '12 Mar 2027'))).toBeInTheDocument();
  });

  describe('the open deals that were here before Twenty', () => {
    const EARLIER = [deal({ id: 'd_open01', customer: 'Contoso', name: 'Rollout' }), deal({ id: 'd_crm001', customer: 'Fabrikam', crmId: 'opp-fab' })];

    it('are listed in their panel, and a link takes the file it answers: the deal then shows its deal in Twenty', async () => {
      const crmActions = actions();
      crmActions.earlier.mockResolvedValue({
        ok: true, more: false,
        deals: [{ dealId: 'd_open01', matches: { lookedUp: true, companies: [], deals: [{ id: 'opp-c1', name: 'Contoso rollout', stageLabel: 'Meeting', ownerName: '', partner: { kind: 'none' } }] } }],
      } as never);
      const linked = EARLIER.map((d) => (d.id === 'd_open01' ? { ...d, crmId: 'opp-c1' } : d));
      crmActions.link.mockResolvedValue({ ok: true, snapshot: { value: { companyId: 'co_abcdefghij', deals: linked, registrations: [], dealFlows: [], crm: [] }, issues: [] } });
      const { user } = setup({ crm: CRM, crmActions, deals: EARLIER });
      const panel = await screen.findByRole('region', { name: COPY.EARLIER_TITLE('Twenty') });
      // Twenty is asked nothing until the person asks.
      expect(crmActions.earlier).not.toHaveBeenCalled();
      await user.click(within(panel).getByRole('button', { name: COPY.EARLIER_LOOK_UP('Twenty') }));
      expect(crmActions.earlier).toHaveBeenCalledWith({});
      await user.click(await within(panel).findByRole('button', { name: COPY.EARLIER_LINK }));
      expect(crmActions.link).toHaveBeenCalledWith({ dealId: 'd_open01', crmDealId: 'opp-c1' });
      await waitFor(() => expect(screen.queryByRole('region', { name: COPY.EARLIER_TITLE('Twenty') })).toBeNull());
      expect(within(rows().find((r) => r.textContent?.includes('Contoso'))!).getByRole('link', { name: COPY.CRM_OPEN('Twenty') }))
        .toHaveAttribute('href', 'https://crm.example.com/object/opportunity/opp-c1');
    });

    it('are not shown to a viewer, without a CRM, or before the match', () => {
      const crmActions = actions();
      const { readAgain } = setup({ crm: CRM, crmActions, deals: EARLIER, viewer: true });
      expect(screen.queryByRole('region', { name: COPY.EARLIER_TITLE('Twenty') })).toBeNull();
      readAgain({ viewer: false, crm: { ...CRM, matched: false }, readAt: '2026-12-01T09:01:00.000Z' });
      expect(screen.queryByRole('region', { name: COPY.EARLIER_TITLE('Twenty') })).toBeNull();
      readAgain({ viewer: false, crm: null, readAt: '2026-12-01T09:02:00.000Z' });
      expect(screen.queryByRole('region', { name: COPY.EARLIER_TITLE('Twenty') })).toBeNull();
      expect(crmActions.earlier).not.toHaveBeenCalled();
    });
  });

  describe('the answer to a registration', () => {
    const waiting = registration({ partnerId: NORTH });

    it('shows what Twenty has at the customer, and Accept sends the way picked', async () => {
      const crmActions = actions();
      const accept = vi.fn(async () => ({ ok: false as const, error: 'unavailable' as const, message: COPY.CRM_UNREACHABLE('Twenty') }));
      at('registration=dr_a00001');
      const { user } = setup({ crm: CRM, crmActions, registrations: [waiting], answers: { accept } });
      const dialog = await screen.findByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') });
      expect(await within(dialog).findByText(COPY.REGISTRATION_CRM_NONE('Twenty'))).toBeInTheDocument();
      expect(crmActions.matches).toHaveBeenCalledWith({ website: 'northwind.example', partnerId: NORTH });
      await user.click(within(dialog).getByRole('button', { name: COPY.REGISTRATION_ACCEPT }));
      await waitFor(() => expect(accept).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z', crm: { mode: 'create' } }));
    });

    it('with HubSpot connected, the page and the answer name HubSpot, and a lookup that throws says so in HubSpot’s words', async () => {
      const crmActions = { ...actions(), matches: vi.fn(async () => { throw new Error('network'); }) };
      const hub: DealsCrm = {
        ...CRM, kind: 'hubspot', name: 'HubSpot', openUrl: 'https://app-eu1.hubspot.com/contacts/1234567/record/0-3/{id}',
        problems: [{ crmDealId: 'hub-9', dealName: 'Gull renewal', kind: 'stage', detail: '9002:21' }],
      };
      at('registration=dr_a00001');
      setup({ crm: hub, crmActions, registrations: [waiting], deals: [deal({ id: 'd_crm001', customer: 'Contoso', crmId: '4711' }), deal({ id: 'd_here01', customer: 'Tailspin' })] });
      const dialog = await screen.findByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') });
      expect(await within(dialog).findByText(COPY.HUBSPOT_UNREACHABLE)).toBeInTheDocument();
      expect(screen.getByText('Stages and values come from HubSpot, last read 1 Dec, 09:59.')).toBeInTheDocument();
      // Behind the answer (a modal dialog), the page names HubSpot too.
      expect(screen.getByRole('link', { name: COPY.CRM_OPEN('HubSpot'), hidden: true })).toHaveAttribute('href', 'https://app-eu1.hubspot.com/contacts/1234567/record/0-3/4711');
      expect(screen.getByRole('region', { name: COPY.EARLIER_TITLE('HubSpot'), hidden: true })).toBeInTheDocument();
      // A stage of a pipeline that isn't ticked: no name on the CRM tab, and never HubSpot's own id for it.
      expect(screen.getByText(COPY.HUBSPOT_PROBLEM_STAGE('Gull renewal'))).toBeInTheDocument();
      expect(screen.queryByText(/Twenty|9002/)).toBeNull();
    });

    it('before the match it is as without a CRM: the pipeline line, and nothing asked of Twenty', async () => {
      const crmActions = actions();
      at('registration=dr_a00001');
      setup({ crm: { ...CRM, matched: false }, crmActions, registrations: [waiting] });
      const dialog = await screen.findByRole('dialog', { name: COPY.REGISTRATION_ANSWER_TITLE('Northwind') });
      expect(dialog).toHaveTextContent(COPY.REGISTRATION_PIPELINE);
      expect(crmActions.matches).not.toHaveBeenCalled();
    });
  });
});
