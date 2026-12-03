// @vitest-environment jsdom
import {
  applyDealChange, applyRegistrationChange, proposalViews, type Deal, type DealBook, type DealBookChange, type DealChange, type DealFlow, type DealFlowLeads,
  type PartnerBook, type ProposalHead, type Registration,
} from '@partner-desk/core';
import { aPartner, person, proposalItem, sampleBook, anAccount } from '@partner-desk/core/test-builders';
import { COPY, CRM_BIN_WORDS, CRM_NAMES, copyFor } from '@partner-desk/copy';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PersonLinkView } from '@partner-desk/commands';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DealsCrm } from '@/deals/crm-info';
import { registration } from '@/deals/registration-fixtures';
import type { PartnerProposals } from './partner-context';

const mocks = vi.hoisted(() => ({ toastError: vi.fn(), toastSuccess: vi.fn(), accessRead: vi.fn() }));
vi.mock('@/app/(signed-in)/actions/partner-access', () => ({ partnerAccessRead: mocks.accessRead }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: mocks.toastError, success: mocks.toastSuccess }) }));
import { toast } from 'sonner';

const { DealsArea, checkDealPatch } = await import('./deals-area');
const { AccessProvider } = await import('./access-context');
const { renderPartner } = await import('./test-harness');
const { StorageProvider } = await import('@/storage-context');
const { PreviewProvider } = await import('@/ui/preview');

const SERVER_TODAY = '2026-11-27';
const signed = sampleBook({ partners: [aPartner({ signedDate: '2026-09-15', stage: 'onboarding', step: null })] });
const unsigned = sampleBook();
const area = () => screen.queryByRole('region', { name: COPY.DEALS_AREA_TITLE });

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_abc123', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open',
    stage: 'registered', stageSince: '2026-11-20', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '',
    lead: null, crmId: null, updatedAt: '2026-11-20T09:00:00.000Z', updatedBy: 'Anna', ...over,
  };
}

/** The server's side, with core's rules: each write is stamped a second later, on the server's today. */
function server(start: Deal[] = [], currency: 'EUR' | null = 'EUR', registrations: Registration[] = [], dealFlows: DealFlow[] = []) {
  let book: DealBook = { companyId: 'co_abcdefghij', deals: start, registrations, dealFlows, crm: [] };
  let second = 0;
  let ids = 0;
  /** The connected CRM the next read answers; none until a test sets one. */
  const crm: { current: DealsCrm | null } = { current: null };
  const write = (change: DealBookChange) => {
    const stamp = { now: `${SERVER_TODAY}T09:00:${String(++second).padStart(2, '0')}.000Z`, actor: 'Anna', newId: () => `d_new00${++ids}` };
    const out = applyDealChange(book, change, stamp);
    if (!out.ok) return { ok: false as const, error: out.error, message: out.message, ...(out.fieldErrors ? { fieldErrors: out.fieldErrors } : {}) };
    book = out.value;
    return { ok: true as const, snapshot: { value: book, issues: [] }, entityId: out.entityId };
  };
  return {
    load: vi.fn(async ({ partnerId }: { partnerId: string }): Promise<Awaited<ReturnType<ComponentProps<typeof DealsArea>['load']>>> => ({
      ok: true as const, deals: book.deals.filter((d) => d.partnerId === partnerId), currency,
      registrations: book.registrations.filter((r) => r.partnerId === partnerId), rules: { protect: 90, extend: 30, answer: 48, conflict: 'first' as const },
      flows: book.dealFlows.filter((f) => f.partnerId === partnerId), ...(crm.current ? { crm: crm.current } : {}),
    })),
    crm,
    extend: vi.fn(async (input: { id: string; expectedUpdatedAt: string | null }) => {
      const stamp = { now: `${SERVER_TODAY}T09:00:${String(++second).padStart(2, '0')}.000Z`, actor: 'Anna' };
      const out = applyRegistrationChange(book, { kind: 'extend', ...input, today: SERVER_TODAY, extendDays: 30 }, stamp);
      if (!out.ok) return { ok: false as const, error: out.error, message: out.message };
      book = out.value;
      return { ok: true as const, snapshot: { value: book, issues: [] } };
    }),
    add: vi.fn(async ({ values }: { values: Record<string, unknown> }) => {
      const out = write({ kind: 'add', values });
      return out.ok ? { ...out, entityId: out.entityId! } : out;
    }),
    change: vi.fn(async (input: { id: string; patch: Record<string, unknown>; expectedUpdatedAt?: string | null }) => write({ kind: 'update', ...input, ...(crm.current ? {} : { crmOff: true as const }) })),
    // A deal from the CRM leaves the file once the CRM took the answer (`inCrm`), or as a Desk deal without a CRM.
    remove: vi.fn(async ({ id, inCrm }: { id: string; inCrm?: 'delete' | 'keep' }) =>
      write({ kind: 'delete', id, ...(inCrm !== undefined || !crm.current?.matched ? { crmOff: true as const } : {}) })),
    setFlow: vi.fn(async (input: { partnerId: string; leads: DealFlowLeads; expectedUpdatedAt: string | null }) => write({ kind: 'setFlow', ...input })),
    importDeals: vi.fn(async ({ changes }: { partnerId: string; changes: DealChange[] }) => {
      for (const change of changes) write(change);
      return { ok: true as const, snapshot: { value: book, issues: [] }, added: changes.length };
    }),
  };
}

type Server = ReturnType<typeof server>;
const ui = (s: Server, recreate: ComponentProps<typeof DealsArea>['recreate'] = vi.fn(), crmRead?: ComponentProps<typeof DealsArea>['crmRead']) => (
  <DealsArea load={s.load} add={s.add} change={s.change} remove={s.remove} importDeals={s.importDeals} recreate={recreate} extend={s.extend} setFlow={s.setFlow}
    crmRead={crmRead} />
);
const rowOf = async (customer: string) => {
  const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
  const items = await within(region).findAllByRole('listitem');
  const found = items.find((item) => within(item).queryByRole('button', { name: `${COPY.DEAL_FIELD_CUSTOMER}: ${customer}` }) ?? within(item).queryByText(customer));
  if (!found) throw new Error(`no row for ${customer}`);
  return found;
};

beforeEach(() => vi.clearAllMocks());

describe('checkDealPatch', () => {
  it('refuses a field the connected CRM holds in that CRM’s name, Twenty when none is given, and changes it when none is connected (fix wave F7)', () => {
    const fromCrm = deal({ crmId: 'hub-1' });
    expect(checkDealPatch(fromCrm, { value: 5 }, false, CRM_NAMES.hubspot)).toEqual({
      ok: false, message: COPY.CRM_HELD(CRM_NAMES.hubspot), fieldErrors: { value: COPY.CRM_HELD(CRM_NAMES.hubspot) },
    });
    expect(checkDealPatch(fromCrm, { value: 5 })).toMatchObject({ ok: false, message: COPY.CRM_HELD(CRM_NAMES.twenty) });
    expect(checkDealPatch(fromCrm, { value: 5 }, true, CRM_NAMES.hubspot)).toMatchObject({ ok: true, deal: { value: 5 } });
  });
});

describe('DealsArea: when it shows', () => {
  it('shows for a signed partner type, even with no deal yet', async () => {
    const s = server();
    renderPartner(ui(s), signed);
    expect(await within(await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE })).findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
    expect(s.load).toHaveBeenCalledWith({ partnerId: 'p_abc123', withCurrency: true, withRules: true, withCrm: true });
  });

  it('shows for an unsigned partner type that already has a deal', async () => {
    renderPartner(ui(server([deal()])), unsigned);
    expect(await rowOf('Northwind')).toBeInTheDocument();
  });

  it('on an unsigned partner type: the loading line while the deals are read, then that deals start at signing once the read finds none', async () => {
    const s = server();
    let answer: (value: Awaited<ReturnType<Server['load']>>) => void = () => {};
    s.load.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    renderPartner(ui(s), unsigned);
    expect(area()).toHaveTextContent(COPY.DEALS_AREA_LOADING);
    expect(area()).not.toHaveTextContent(COPY.DEALS_TAB_EMPTY);
    answer({ ok: true, deals: [], currency: 'EUR' });
    expect(await within(area()!).findByText(COPY.DEALS_TAB_EMPTY)).toBeInTheDocument();
    expect(area()).not.toHaveTextContent(COPY.DEALS_AREA_LOADING);
    expect(within(area()!).queryByRole('button', { name: COPY.ADD_DEAL })).toBeNull();
  });

  it('on an unsigned partner type, deals that can’t be read say why, not that deals start at signing', async () => {
    const s = server();
    s.load.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: 'Not now.' } as never);
    const { unmount } = renderPartner(ui(s), unsigned);
    expect(await within(area()!).findByRole('alert')).toHaveTextContent('Not now.');
    expect(area()).not.toHaveTextContent(COPY.DEALS_TAB_EMPTY);
    unmount();
    s.load.mockResolvedValueOnce({ ok: false, error: 'file_not_found', message: 'The file is gone.' } as never);
    renderPartner(ui(s), unsigned);
    expect(await within(area()!).findByText(COPY.DEALS_PROBLEM_GONE)).toBeInTheDocument();
    expect(area()).not.toHaveTextContent(COPY.DEALS_TAB_EMPTY);
  });

  it('shows nothing and reads nothing in a preview', () => {
    const s = server([deal()]);
    renderPartner(<PreviewProvider pathname="/partners/a_abc123">{ui(s)}</PreviewProvider>, signed);
    expect(area()).toBeNull();
    expect(s.load).not.toHaveBeenCalled();
  });

  it('says why the deals can’t be shown', async () => {
    const s = server();
    s.load.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: 'Not now.' } as never);
    renderPartner(ui(s), signed);
    expect(await within(await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE })).findByRole('alert')).toHaveTextContent('Not now.');
  });
});

describe('DealsArea: a Deals file that is gone', () => {
  const GONE = { ok: false, error: 'file_not_found', message: 'The file is gone.' } as never;
  const start = () => screen.findByRole('button', { name: COPY.START_NEW_DEALS_FILE });

  it('says the file is missing and offers a new one', async () => {
    const s = server();
    s.load.mockResolvedValueOnce(GONE);
    renderPartner(ui(s, vi.fn()), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(region).findByText(COPY.DEALS_PROBLEM_GONE)).toBeInTheDocument();
    expect(within(region).getByText(COPY.DEALS_PROBLEM_GONE_TEXT)).toBeInTheDocument();
    expect(await start()).toBeEnabled();
    expect(within(region).queryByText('The file is gone.')).toBeNull();
  });

  it('presses once, disables the button meanwhile, reads again and shows the empty list', async () => {
    const s = server();
    s.load.mockResolvedValueOnce(GONE);
    let finish: (value: unknown) => void = () => {};
    const recreate = vi.fn(() => new Promise<never>((resolve) => { finish = resolve as (value: unknown) => void; }));
    const user = userEvent.setup();
    renderPartner(ui(s, recreate), signed);
    await user.click(await start());
    expect(await screen.findByRole('button', { name: COPY.STARTING_NEW_DEALS_FILE })).toBeDisabled();
    expect(recreate).toHaveBeenCalledTimes(1);
    expect(s.load).toHaveBeenCalledTimes(1);
    finish({ ok: true });
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(region).findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
    expect(s.load).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: COPY.START_NEW_DEALS_FILE })).toBeNull();
    expect(within(region).getByRole('button', { name: COPY.ADD_DEAL })).toBeInTheDocument();
  });

  it('says why in a toast and gives the button back when it fails', async () => {
    const s = server();
    s.load.mockResolvedValueOnce(GONE);
    const recreate = vi.fn(async () => ({ ok: false as const, error: 'unavailable' as const, message: 'Not now.' }));
    const user = userEvent.setup();
    renderPartner(ui(s, recreate), signed);
    await user.click(await start());
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Not now.'));
    expect(await start()).toBeEnabled();
    expect(s.load).toHaveBeenCalledTimes(1);
  });

  it('gives a viewer and a read-only page the text and no button', async () => {
    const s = server();
    s.load.mockResolvedValue(GONE);
    const { unmount } = renderPartner(<StorageProvider storage="database" viewer>{ui(s, vi.fn())}</StorageProvider>, signed, { readOnly: true });
    expect(await screen.findByText(copyFor('database').DEALS_PROBLEM_GONE_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.START_NEW_DEALS_FILE })).toBeNull();
    unmount();
    renderPartner(ui(s, vi.fn()), signed, { readOnly: true });
    expect(await screen.findByText(COPY.DEALS_PROBLEM_GONE_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.START_NEW_DEALS_FILE })).toBeNull();
  });

  it('shows no button for any other failure, only its message', async () => {
    const s = server();
    s.load.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: 'Not now.' } as never);
    renderPartner(ui(s, vi.fn()), signed);
    expect(await within(await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE })).findByRole('alert')).toHaveTextContent('Not now.');
    expect(screen.queryByRole('button', { name: COPY.START_NEW_DEALS_FILE })).toBeNull();
    expect(screen.queryByText(COPY.DEALS_PROBLEM_GONE)).toBeNull();
  });
});

describe('DealsArea: rows of the Deals file it cannot read', () => {
  const issue = { tab: 'Deals', row: 4, message: 'Status isn’t one of Open, Won, Lost' };

  it('says once that the Deals sheet needs attention, with the row and why', async () => {
    const s = server([deal()]);
    s.load.mockResolvedValueOnce({ ok: true, deals: [deal()], currency: 'EUR', issues: [issue, { ...issue, row: 6 }] } as never);
    renderPartner(ui(s), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    const note = await within(region).findByRole('note');
    expect(note).toHaveTextContent(COPY.DEALS_SHEET_ISSUES);
    expect(note).toHaveTextContent(COPY.NEEDS_ATTENTION_TEXT);
    expect(note).toHaveTextContent(`${COPY.ISSUE_WHERE('Deals', 4)}: ${issue.message}`);
    expect(note).toHaveTextContent(COPY.ISSUE_WHERE('Deals', 6));
    expect(within(region).getAllByRole('note')).toHaveLength(1);
    expect(await rowOf('Northwind')).toBeInTheDocument();
  });

  it('says nothing when the read has no issue, or only one outside the Deals tab', async () => {
    const s = server([deal()]);
    const { unmount } = renderPartner(ui(s), signed);
    await rowOf('Northwind');
    expect(within(screen.getByRole('region', { name: COPY.DEALS_AREA_TITLE })).queryByRole('note')).toBeNull();
    unmount();
    s.load.mockResolvedValueOnce({ ok: true, deals: [deal()], currency: 'EUR', issues: [{ ...issue, tab: 'Start here' }] } as never);
    renderPartner(ui(s), signed);
    await rowOf('Northwind');
    expect(screen.queryByText(COPY.DEALS_SHEET_ISSUES)).toBeNull();
  });
});

describe('DealsArea: the deals', () => {
  it('with no Deals file shows the empty state and calls nothing that writes', async () => {
    const s = server();
    renderPartner(ui(s), signed);
    expect(await screen.findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
    expect(s.add).not.toHaveBeenCalled();
    expect(s.change).not.toHaveBeenCalled();
    expect(s.remove).not.toHaveBeenCalled();
  });

  it('adds a deal with only a customer, and shows the new row at Registered', async () => {
    const s = server();
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    await user.click(await screen.findByRole('button', { name: COPY.ADD_DEAL }));
    await user.type(screen.getByRole('textbox', { name: COPY.DEAL_FIELD_CUSTOMER }), 'Kestrel Bakery');
    await user.click(screen.getByRole('button', { name: COPY.ADD }));
    const row = await rowOf('Kestrel Bakery');
    expect(s.add).toHaveBeenCalledWith({ values: { partnerId: 'p_abc123', customer: 'Kestrel Bakery' } });
    expect(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toHaveValue('registered');
    expect(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toHaveDisplayValue('Registered');
    expect(screen.queryByText(COPY.DEALS_AREA_EMPTY)).toBeNull();
  });

  it('says at the field why a deal can’t be added', async () => {
    const s = server();
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    await user.click(await screen.findByRole('button', { name: COPY.ADD_DEAL }));
    await user.click(screen.getByRole('button', { name: COPY.ADD }));
    expect(await screen.findByText(COPY.REQUIRED('Customer'))).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: COPY.DEAL_FIELD_CUSTOMER })).toHaveAttribute('aria-invalid', 'true');
  });

  it('shows Closed on with the server’s today once won, and hides it again when open', async () => {
    const s = server([deal()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    expect(within(row).queryByText(COPY.DEAL_FIELD_CLOSED_ON)).toBeNull();
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'won');
    expect(await within(row).findByRole('button', { name: `${COPY.DEAL_FIELD_CLOSED_ON}: 27 Nov 2026` })).toBeInTheDocument();
    expect(s.change).toHaveBeenCalledWith({ id: 'd_aaaaaa', patch: { status: 'won' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' });
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'registered');
    await waitFor(() => expect(within(row).queryByText(COPY.DEAL_FIELD_CLOSED_ON)).toBeNull());
    // The second change was sent with the time of the first one's answer.
    expect(s.change).toHaveBeenLastCalledWith({ id: 'd_aaaaaa', patch: { status: 'open', stage: 'registered' }, expectedUpdatedAt: `${SERVER_TODAY}T09:00:01.000Z` });
  });

  // Rewritten on purpose (operating models, pre-flight finding 7): Who leads this stage is an open row's tenth field, after
  // Next step; a won row keeps that place empty, so no field moves.
  it('keeps every field in the same place for an open and a won deal, Closed on’s place empty while open and Who leads’ once won', async () => {
    renderPartner(ui(server([deal(), deal({ id: 'd_bbbbbb', customer: 'Moss Cafe', status: 'won', closedOn: '2026-11-02' })])), signed);
    const labels = (row: HTMLElement) => [...row.querySelectorAll('dt')].map((dt) => dt.textContent);
    const places = (row: HTMLElement) => row.querySelector('dl')!.children.length;
    const open = await rowOf('Northwind');
    const won = await rowOf('Moss Cafe');
    const order = [
      COPY.DEAL_FIELD_NAME, COPY.DEAL_FIELD_VALUE, COPY.DEAL_FIELD_STAGE,
      COPY.DEAL_FIELD_WEBSITE, COPY.DEAL_FIELD_BROUGHT_BY, COPY.DEAL_FIELD_CLOSED_ON,
      COPY.DEAL_FIELD_OUR_OWNER, COPY.DEAL_FIELD_PARTNER_OWNER, COPY.DEAL_FIELD_NEXT_STEP,
    ];
    expect(labels(won)).toEqual(order);
    expect(labels(open)).toEqual([...order.filter((label) => label !== COPY.DEAL_FIELD_CLOSED_ON), COPY.DEAL_FIELD_LEAD]);
    expect(places(open)).toBe(10);
    expect(places(won)).toBe(10);
    expect(won.querySelector('dl')!.children[9]).toHaveAttribute('aria-hidden');
  });

  it('a won deal without a close date (a hand edit) offers to set one, and saves it', async () => {
    const s = server([deal({ status: 'won', closedOn: null })]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.click(within(row).getByRole('button', { name: `${COPY.DEAL_FIELD_CLOSED_ON}: ${COPY.MAP_NO_DATE}` }));
    const input = within(row).getByLabelText(COPY.DEAL_FIELD_CLOSED_ON);
    fireEvent.change(input, { target: { value: '2026-10-30' } });
    fireEvent.blur(input);
    expect(await within(row).findByRole('button', { name: `${COPY.DEAL_FIELD_CLOSED_ON}: 30 Oct 2026` })).toBeInTheDocument();
    expect(s.change).toHaveBeenCalledWith({ id: 'd_aaaaaa', patch: { closedOn: '2026-10-30' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' });
  });

  it('lets the person change the close date', async () => {
    const s = server([deal({ status: 'won', closedOn: '2026-11-02' })]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.click(within(row).getByRole('button', { name: `${COPY.DEAL_FIELD_CLOSED_ON}: 2 Nov 2026` }));
    const input = within(row).getByLabelText(COPY.DEAL_FIELD_CLOSED_ON);
    fireEvent.change(input, { target: { value: '2026-11-05' } });
    fireEvent.blur(input);
    expect(await within(row).findByRole('button', { name: `${COPY.DEAL_FIELD_CLOSED_ON}: 5 Nov 2026` })).toBeInTheDocument();
    expect(s.change).toHaveBeenCalledWith(expect.objectContaining({ patch: { closedOn: '2026-11-05' } }));
  });

  it('saves a text field on its own, and shows a refused save’s message at its field', async () => {
    const s = server([deal()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.click(within(row).getByRole('button', { name: `${COPY.DEAL_FIELD_NEXT_STEP}: ${COPY.EMPTY_VALUE}` }));
    await user.type(within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP }), 'Demo on Friday{Enter}');
    expect(await within(row).findByRole('button', { name: `${COPY.DEAL_FIELD_NEXT_STEP}: Demo on Friday` })).toBeInTheDocument();
    expect(s.change).toHaveBeenCalledWith({ id: 'd_aaaaaa', patch: { nextStep: 'Demo on Friday' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' });

    s.change.mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { ourOwner: 'Not that one.' } } as never);
    await user.click(within(row).getByRole('button', { name: `${COPY.DEAL_FIELD_OUR_OWNER}: ${COPY.EMPTY_VALUE}` }));
    await user.type(within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_OUR_OWNER }), 'Sam{Enter}');
    expect(await within(row).findByText('Not that one.')).toBeInTheDocument();
    // The refused value is not kept as if it were saved.
    expect(within(row).getByRole('button', { name: `${COPY.DEAL_FIELD_OUR_OWNER}: ${COPY.EMPTY_VALUE}` })).toBeInTheDocument();
  });

  it('shows the value in the Company facts currency, and as a plain number when that is not known', async () => {
    const { unmount } = renderPartner(ui(server([deal({ value: 12000 })])), signed, { readOnly: true });
    expect(await within(await rowOf('Northwind')).findByText('€12,000')).toBeInTheDocument();
    unmount();
    renderPartner(ui(server([deal({ value: 12000 })], null)), signed, { readOnly: true });
    expect(await within(await rowOf('Northwind')).findByText('12,000')).toBeInTheDocument();
  });

  it('saves a value typed in, once the person leaves the field', async () => {
    const s = server([deal()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.type(within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE }), '12,000');
    expect(s.change).not.toHaveBeenCalled();
    await user.tab();
    await waitFor(() => expect(s.change).toHaveBeenCalledWith(expect.objectContaining({ patch: { value: 12000 } })));
  });

  it('with no CRM connected (disconnected), the value of a deal that came from one can be changed, and the change is sent', async () => {
    const s = server([deal({ crmId: 'crm-1', value: 5000 })]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    const box = within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE });
    await user.clear(box);
    await user.type(box, '9,000');
    await user.tab();
    expect(screen.queryByText(COPY.CRM_HELD('Twenty'))).toBeNull();
    await waitFor(() => expect(s.change).toHaveBeenCalledWith(expect.objectContaining({ patch: { value: 9000 } })));
  });

  it('after a refused value, the field shows the last saved value again and the refusal’s message', async () => {
    const s = server([deal({ value: 5000 })]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    const field = within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE });
    expect(field).toHaveValue('5,000');
    s.change.mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { value: 'Too big for one deal.' } } as never);
    await user.clear(field);
    await user.type(field, '12,000');
    await user.tab();
    expect(await within(row).findByText('Too big for one deal.')).toBeInTheDocument();
    expect(within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE })).toHaveValue('5,000');
    expect(within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE })).toHaveAttribute('aria-invalid', 'true');

    // A refusal for no field: the value goes back too, and the message is said.
    s.change.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: 'Google isn’t answering.' } as never);
    await user.clear(field);
    await user.type(field, '7000');
    await user.tab();
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith('Google isn’t answering.'));
    expect(within(row).getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE })).toHaveValue('5,000');
  });

  it('offers as partner’s owner the people of this partner’s company and Nobody; an owner deleted since shows Nobody', async () => {
    const book = sampleBook({
      partners: [aPartner({ signedDate: '2026-09-15', stage: 'onboarding', step: null })],
      accounts: [anAccount(), anAccount({ id: 'a_other1', company: 'Other AG' })],
      people: [person(), person({ id: 'e_other1', accountId: 'a_other1', name: 'Olaf Other' })],
    });
    const s = server([deal(), deal({ id: 'd_bbbbbb', customer: 'Moss Cafe', partnerOwnerId: 'e_gone00' })]);
    const user = userEvent.setup();
    renderPartner(ui(s), book);
    const row = await rowOf('Northwind');
    const owner = within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_PARTNER_OWNER });
    expect(within(owner).getAllByRole('option').map((o) => o.textContent)).toEqual([COPY.DEAL_NOBODY, 'Eva Roth']);
    expect(owner).toHaveDisplayValue(COPY.DEAL_NOBODY);
    expect(within(await rowOf('Moss Cafe')).getByRole('combobox', { name: COPY.DEAL_FIELD_PARTNER_OWNER })).toHaveDisplayValue(COPY.DEAL_NOBODY);
    await user.selectOptions(owner, 'e_abc123');
    await waitFor(() => expect(s.change).toHaveBeenCalledWith(expect.objectContaining({ id: 'd_aaaaaa', patch: { partnerOwnerId: 'e_abc123' } })));
    await user.selectOptions(owner, '');
    await waitFor(() => expect(s.change).toHaveBeenLastCalledWith(expect.objectContaining({ patch: { partnerOwnerId: null } })));
  });

  it('a save that fails on the page says something went wrong, and the saves after it still go', async () => {
    const s = server([deal()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    // An answer the page can't use: the step throws.
    s.change.mockResolvedValueOnce({ ok: true } as never);
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_BROUGHT_BY }), 'us');
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.SOMETHING_WRONG));
    await user.click(within(await rowOf('Northwind')).getByRole('button', { name: `${COPY.DEAL_FIELD_NEXT_STEP}: ${COPY.EMPTY_VALUE}` }));
    await user.type(within(await rowOf('Northwind')).getByRole('textbox', { name: COPY.DEAL_FIELD_NEXT_STEP }), 'Demo on Friday{Enter}');
    await waitFor(() => expect(s.change).toHaveBeenCalledTimes(2));
    expect(s.change).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'd_aaaaaa', patch: { nextStep: 'Demo on Friday' } }));
  });

  it('on a conflict says so with the shared message and reads the list again', async () => {
    const s = server([deal()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    s.load.mockResolvedValueOnce({ ok: true, deals: [deal({ status: 'lost', closedOn: '2026-11-21', updatedAt: '2026-11-21T09:00:00.000Z' })], currency: 'EUR' });
    s.change.mockResolvedValueOnce({ ok: false, error: 'conflict', message: COPY.CONFLICT } as never);
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'won');
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.CONFLICT));
    expect(s.load).toHaveBeenCalledTimes(2);
    await waitFor(async () => expect(within(await rowOf('Northwind')).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toHaveValue('lost'));
  });

  it('after a stage pick the row shows the saved deal’s since', async () => {
    const s = server([deal()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    expect(within(row).getByText('since 20 Nov 2026')).toBeInTheDocument();
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'demo');
    expect(s.change).toHaveBeenCalledWith({ id: 'd_aaaaaa', patch: { status: 'open', stage: 'demo' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' });
    expect(await within(row).findByText('since 27 Nov 2026')).toBeInTheDocument();
    expect(within(row).queryByText('since 20 Nov 2026')).toBeNull();
  });

  it('removes a deal once the person confirms', async () => {
    const s = server([deal()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.click(within(row).getByRole('button', { name: COPY.REMOVE }));
    const dialog = await screen.findByRole('dialog', { name: COPY.DEAL_REMOVE_TITLE });
    expect(dialog).toHaveTextContent(COPY.DEAL_REMOVE_TEXT);
    await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE }));
    expect(await screen.findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
    expect(s.remove).toHaveBeenCalledWith({ id: 'd_aaaaaa' });
  });
});

describe('DealsArea: the deal-flow agreement', () => {
  const NONE: DealFlowLeads = { registered: null, first_call: null, demo: null, negotiation: null };
  const flow = (over: Partial<DealFlow> = {}): DealFlow => ({
    id: 'df_aaaaaa', partnerId: 'p_abc123', ...NONE, registered: 'partner', demo: 'together', updatedAt: '2026-11-20T09:00:00.000Z', updatedBy: 'Anna', ...over,
  });
  const TITLE = COPY.DEAL_FLOW_TITLE('Acme GmbH');
  const leadOf = (row: HTMLElement) => within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_LEAD });
  const choice = (stage: string) => screen.getByRole('combobox', { name: COPY.DEAL_FLOW_STAGE(stage) });
  const AT_DEMO = deal({ stage: 'demo' });

  it('the agreement first, each row its stage’s lead', async () => {
    const s = server([
      AT_DEMO,
      deal({ id: 'd_bbbbbb', customer: 'Moss Cafe', stage: 'registered', lead: 'us' }),
      deal({ id: 'd_cccccc', customer: 'Fabrikam', status: 'won', closedOn: '2026-11-02' }),
      // Another partner type's agreement is not this one's.
    ], 'EUR', [], [flow(), flow({ id: 'df_bbbbbb', partnerId: 'p_other1', demo: 'us' })]);
    renderPartner(ui(s), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    const line = await within(region).findByRole('group', { name: TITLE });
    expect(line.compareDocumentPosition(within(region).getAllByRole('listitem')[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(line).getByText('Demo', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Together');
    expect(leadOf(await rowOf('Northwind'))).toHaveDisplayValue('As agreed (Together)');
    const moss = await rowOf('Moss Cafe');
    expect(leadOf(moss)).toHaveDisplayValue('We lead');
    expect(within(moss).getByText(COPY.DEAL_LEAD_CHANGED)).toBeInTheDocument();
    expect(within(moss).getByRole('option', { name: 'As agreed (Partner leads)' })).toBeInTheDocument();
    expect(within(await rowOf('Fabrikam')).queryByRole('combobox', { name: COPY.DEAL_FIELD_LEAD })).toBeNull();
  });

  it('a set’s answer replaces the agreement and the rows follow', async () => {
    const s = server([AT_DEMO], 'EUR', [], [flow()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.click(await screen.findByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    await user.selectOptions(choice('Demo'), 'partner');
    await waitFor(() => expect(leadOf(row)).toHaveDisplayValue('As agreed (Partner leads)'));
    expect(s.setFlow).toHaveBeenCalledWith({
      partnerId: 'p_abc123', leads: { registered: 'partner', first_call: null, demo: 'partner', negotiation: null }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z',
    });
    // The next pick is sent with the time the server answered.
    await user.selectOptions(choice('Demo'), '');
    await waitFor(() => expect(leadOf(row)).toHaveDisplayValue('As agreed (not set)'));
    expect(s.setFlow).toHaveBeenLastCalledWith(expect.objectContaining({ leads: { ...NONE, registered: 'partner' }, expectedUpdatedAt: `${SERVER_TODAY}T09:00:01.000Z` }));
    await user.click(screen.getByRole('button', { name: COPY.DONE }));
    const line = screen.getByRole('group', { name: TITLE });
    expect(within(line).getByText('Demo', { selector: 'dt' }).nextElementSibling).toHaveTextContent(COPY.DEAL_FLOW_NOT_SET);
  });

  it('a deal change’s answer brings the agreement as it is now', async () => {
    const s = server([AT_DEMO], 'EUR', [], [flow()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    // Set elsewhere meanwhile: the next answer this page gets carries it.
    await s.setFlow({ partnerId: 'p_abc123', leads: { ...NONE, demo: 'us' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' });
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_BROUGHT_BY }), 'us');
    await waitFor(() => expect(leadOf(row)).toHaveDisplayValue('As agreed (We lead)'));
  });

  it('a lead picked on a row saves the deal’s own; As agreed clears it', async () => {
    const s = server([AT_DEMO], 'EUR', [], [flow()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.selectOptions(leadOf(row), 'us');
    expect(await within(row).findByText(COPY.DEAL_LEAD_CHANGED)).toBeInTheDocument();
    expect(s.change).toHaveBeenCalledWith({ id: 'd_aaaaaa', patch: { lead: 'us' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' });
    await user.selectOptions(leadOf(row), '');
    await waitFor(() => expect(within(row).queryByText(COPY.DEAL_LEAD_CHANGED)).toBeNull());
    expect(s.change).toHaveBeenLastCalledWith(expect.objectContaining({ patch: { lead: null } }));
  });

  it('a stage picked on a changed row shows the agreement once saved', async () => {
    const s = server([deal({ stage: 'registered', lead: 'us' })], 'EUR', [], [flow()]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    expect(within(row).getByText(COPY.DEAL_LEAD_CHANGED)).toBeInTheDocument();
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'demo');
    await waitFor(() => expect(leadOf(row)).toHaveDisplayValue('As agreed (Together)'));
    expect(within(row).queryByText(COPY.DEAL_LEAD_CHANGED)).toBeNull();
    expect(s.change).toHaveBeenCalledWith({ id: 'd_aaaaaa', patch: { status: 'open', stage: 'demo' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' });
  });

  it('a stage picked on a changed row shows the agreement at once, while the save is on its way (final review C5)', async () => {
    const s = server([deal({ stage: 'registered', lead: 'us' })], 'EUR', [], [flow()]);
    const real = s.change.getMockImplementation()!;
    let answer: () => void = () => {};
    s.change.mockImplementationOnce((input) => new Promise((resolve) => { answer = () => resolve(real(input)); }));
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'demo');
    expect(s.change).toHaveBeenCalledTimes(1);
    // Core's outcome, not the patch laid over the deal: the move clears the deal's own lead, so no flash of "changed".
    expect(leadOf(row)).toHaveDisplayValue('As agreed (Together)');
    expect(within(row).queryByText(COPY.DEAL_LEAD_CHANGED)).toBeNull();
    answer();
    await waitFor(() => expect(within(row).getByText('since 27 Nov 2026')).toBeInTheDocument());
    expect(leadOf(row)).toHaveDisplayValue('As agreed (Together)');
  });

  it('a refused stage pick puts back what core changed with it, the deal’s own lead too', async () => {
    const s = server([deal({ stage: 'registered', lead: 'us' })], 'EUR', [], [flow()]);
    s.change.mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { stage: 'Not that stage.' } });
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'demo');
    expect(await within(row).findByText('Not that stage.')).toBeInTheDocument();
    expect(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE })).toHaveValue('registered');
    expect(leadOf(row)).toHaveDisplayValue('We lead');
    expect(within(row).getByText(COPY.DEAL_LEAD_CHANGED)).toBeInTheDocument();
  });

  // Carried from Task 7's review, as the coordinator ruled: an unreadable cell shows once, in the section's note.
  it('an unreadable Who leads cell: its issue in the note, kept after a save; the row reads As agreed and nothing says it was cleared', async () => {
    const s = server([AT_DEMO], 'EUR', [], [flow()]);
    const unreadable = { tab: 'Deals', row: 2, message: 'Who leads must be one of We lead, Partner leads, Together' };
    const dealFlowIssue = { tab: 'Deal flow', row: 3, message: 'Demo must be one of We lead, Partner leads, Together' };
    s.load.mockImplementationOnce(async () => ({ ok: true, deals: [AT_DEMO], currency: 'EUR', flows: [flow()], issues: [unreadable, dealFlowIssue] }) as never);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    const row = await rowOf('Northwind');
    const note = within(screen.getByRole('region', { name: COPY.DEALS_AREA_TITLE })).getByRole('note');
    expect(note).toHaveTextContent(`${COPY.ISSUE_WHERE('Deals', 2)}: ${unreadable.message}`);
    // [builder's call] The Deal flow tab's issues show in the same note.
    expect(note).toHaveTextContent(`${COPY.ISSUE_WHERE('Deal flow', 3)}: ${dealFlowIssue.message}`);
    expect(leadOf(row)).toHaveDisplayValue('As agreed (Together)');
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_STAGE }), 'negotiation');
    await waitFor(() => expect(s.change).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(leadOf(row)).toHaveDisplayValue('As agreed (not set)'));
    expect(note).toHaveTextContent(`${COPY.ISSUE_WHERE('Deals', 2)}: ${unreadable.message}`);
    expect(vi.mocked(toast)).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('before signing with no deal yet: the agreement, then that deals start at signing', async () => {
    renderPartner(ui(server([], 'EUR', [], [flow()])), unsigned);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    const line = await within(region).findByRole('group', { name: TITLE });
    expect(within(region).getByText(COPY.DEALS_TAB_EMPTY)).toBeInTheDocument();
    expect(line.compareDocumentPosition(within(region).getByText(COPY.DEALS_TAB_EMPTY)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(line).getByRole('button', { name: COPY.DEAL_FLOW_EDIT })).toBeInTheDocument();
  });

  it('a viewer, or a page that needs a new sign-in, reads the agreement and the leads as text', async () => {
    const s = server([deal({ stage: 'demo', lead: 'partner' })], 'EUR', [], [flow()]);
    renderPartner(<StorageProvider storage="database" viewer>{ui(s)}</StorageProvider>, signed, { readOnly: true });
    const row = await rowOf('Northwind');
    const line = screen.getByRole('group', { name: TITLE });
    expect(within(line).getByText('Registered', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Partner leads');
    expect(within(row).getByText('Partner leads · changed for this deal')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: COPY.DEALS_AREA_TITLE })).queryAllByRole('button')).toEqual([]);
  });
});

describe('DealsArea for a company server’s viewer (owner, 2026-11-14)', () => {
  it('shows a viewer the rows and no control that changes them', async () => {
    const s = server([deal({ name: 'Rollout', value: 5000, status: 'won', closedOn: '2026-11-02', ourOwner: 'Sam', partnerOwnerId: 'e_abc123', nextStep: 'Invoice' })]);
    renderPartner(<StorageProvider storage="database" viewer>{ui(s)}</StorageProvider>, signed, { readOnly: true });
    const row = await rowOf('Northwind');
    for (const text of ['Northwind', 'Rollout', '€5,000', 'Won', '2 Nov 2026', 'The partner', 'Sam', 'Eva Roth', 'Invoice']) {
      expect(within(row).getByText(text)).toBeInTheDocument();
    }
    const region = screen.getByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(within(region).queryAllByRole('button')).toEqual([]);
    expect(within(region).queryAllByRole('combobox')).toEqual([]);
    expect(within(region).queryAllByRole('textbox')).toEqual([]);
    expect(within(region).queryByRole('button', { name: COPY.DEALS_PASTE })).toBeNull();
  });
});

describe('DealsArea: Paste a table', () => {
  it('is not offered when the section is read-only', async () => {
    renderPartner(ui(server()), signed, { readOnly: true });
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    await within(region).findByText(COPY.DEALS_AREA_EMPTY);
    expect(within(region).queryByRole('button', { name: COPY.DEALS_PASTE })).toBeNull();
  });

  it('adds the pasted deals, says how many, and reads the list again', async () => {
    const s = server();
    renderPartner(ui(s), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    await userEvent.click(await within(region).findByRole('button', { name: COPY.DEALS_PASTE }));
    const dialog = await screen.findByRole('dialog', { name: COPY.DEALS_IMPORT_TITLE });
    fireEvent.change(within(dialog).getByRole('textbox', { name: COPY.DEALS_IMPORT_PASTE }), { target: { value: 'Customer,Deal\nContoso,Rollout\nFabrikam,Pilot' } });
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.SHOW_PREVIEW }));
    await userEvent.click(within(dialog).getByRole('button', { name: COPY.DEALS_IMPORT_ADD(2) }));
    expect(s.importDeals).toHaveBeenCalledTimes(1);
    expect(s.importDeals.mock.calls[0]![0].partnerId).toBe('p_abc123');
    expect(await rowOf('Contoso')).toBeInTheDocument();
    expect(await rowOf('Fabrikam')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(vi.mocked(toast)).toHaveBeenCalledWith(COPY.DEALS_IMPORTED(2));
    expect(s.load).toHaveBeenCalledTimes(2);
  });
});

describe('DealsArea: a deal that came from a registration', () => {
  const lena = person({ id: 'e_lena01', name: 'Lena Ortiz' });
  const withLena = sampleBook({ partners: [aPartner({ signedDate: '2026-09-15', stage: 'onboarding', step: null })], people: [lena] });
  const accepted = (over: Partial<Registration> = {}) => registration({
    partnerId: 'p_abc123', state: 'accepted', dealId: 'd_aaaaaa', answeredOn: '2026-11-28', protectedUntil: '2027-02-25', ...over,
  });
  const LINE = 'Registered by Lena Ortiz on 27 Nov 2026. Protected until 25 Feb 2027.';

  it('says who registered it and until when, and Extend by 30 days adds the days once', async () => {
    const s = server([deal()], 'EUR', [accepted()]);
    const user = userEvent.setup();
    renderPartner(ui(s), withLena, { today: '2026-12-01' });
    const row = await rowOf('Northwind');
    expect(within(row).getByText(LINE)).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Extend by 30 days' }));
    expect(s.extend).toHaveBeenCalledWith({ id: 'dr_a00001', expectedUpdatedAt: '2026-11-27T09:30:00.000Z' });
    expect(await within(row).findByText('Registered by Lena Ortiz on 27 Nov 2026. Protected until 27 Mar 2027, extended once.')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /Extend/ })).toBeNull();
    expect(mocks.toastSuccess).toHaveBeenCalledWith(COPY.REGISTRATION_EXTENDED('27 Mar 2027'));
  });

  it('sends one extension for two quick presses', async () => {
    const s = server([deal()], 'EUR', [accepted()]);
    const user = userEvent.setup();
    renderPartner(ui(s), withLena, { today: '2026-12-01' });
    const button = within(await rowOf('Northwind')).getByRole('button', { name: 'Extend by 30 days' });
    await user.dblClick(button);
    await waitFor(() => expect(s.extend).toHaveBeenCalledTimes(1));
  });

  it('says the protection ended, and keeps Extend while the deal is open but not once it is won', async () => {
    const s = server([deal(), deal({ id: 'd_bbbbbb', customer: 'Moss Cafe', status: 'won', closedOn: '2026-12-01' })], 'EUR',
      [accepted(), accepted({ id: 'dr_a00002', dealId: 'd_bbbbbb', customer: 'Moss Cafe' })]);
    renderPartner(ui(s), withLena, { today: '2027-03-01' });
    const open = await rowOf('Northwind');
    expect(within(open).getByText(/Protection ended on 25 Feb 2027/)).toBeInTheDocument();
    expect(within(open).getByRole('button', { name: 'Extend by 30 days' })).toBeInTheDocument();
    const won = await rowOf('Moss Cafe');
    expect(within(won).queryByText(/Protect/)).toBeNull();
    expect(within(won).queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('says an ended, extended protection was extended, with no button', async () => {
    renderPartner(ui(server([deal()], 'EUR', [accepted({ protectedUntil: '2027-03-27', extendedOn: '2027-02-20' })])), withLena, { today: '2027-04-01' });
    const row = await rowOf('Northwind');
    expect(within(row).getByText('Registered by Lena Ortiz on 27 Nov 2026. Protection ended on 27 Mar 2027, extended once.')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('shows no such line on a deal added by hand', async () => {
    renderPartner(ui(server([deal()], 'EUR', [accepted({ dealId: 'd_other1' })])), withLena, { today: '2026-12-01' });
    const row = await rowOf('Northwind');
    expect(within(row).queryByText(/Registered (by|on) /)).toBeNull();
    expect(within(row).queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('shows a viewer the line and no button', async () => {
    renderPartner(<StorageProvider storage="database" viewer>{ui(server([deal()], 'EUR', [accepted()]))}</StorageProvider>, withLena, { readOnly: true, today: '2026-12-01' });
    const row = await rowOf('Northwind');
    expect(within(row).getByText(LINE)).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: /Extend/ })).toBeNull();
  });

  it('reads sensibly when the person who registered is gone from People', async () => {
    renderPartner(ui(server([deal()], 'EUR', [accepted()])), signed, { today: '2026-12-01' });
    const row = await rowOf('Northwind');
    expect(within(row).getByText(`${COPY.REGISTERED_BY_GONE('27 Nov 2026')}. Protected until 25 Feb 2027.`)).toBeInTheDocument();
  });

  it('on a stale screen says so and reads again', async () => {
    const s = server([deal()], 'EUR', [accepted()]);
    s.extend.mockResolvedValueOnce({ ok: false, error: 'conflict', message: COPY.CONFLICT } as never);
    const user = userEvent.setup();
    renderPartner(ui(s), withLena, { today: '2026-12-01' });
    await user.click(within(await rowOf('Northwind')).getByRole('button', { name: 'Extend by 30 days' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.CONFLICT));
    await waitFor(() => expect(s.load).toHaveBeenCalledTimes(2));
  });
});

describe('DealsArea: who can see the list', () => {
  // People order: Lena, Ben, Omar, of this company; Sara is another company's.
  const lena = person({ id: 'e_lena01', name: 'Lena Ortiz', email: 'lena.ortiz@example.com' });
  const ben = person({ id: 'e_benk01', name: 'Ben Kim', role: 'contact', email: 'ben.kim@example.com' });
  const omar = person({ id: 'e_omar01', name: 'Omar Haddad', role: 'contact', email: 'omar.haddad@example.com' });
  const sara = person({ id: 'e_sara01', accountId: 'a_other1', name: 'Sara Diaz', email: 'sara.diaz@example.com' });
  const team = { ...signed, accounts: [...signed.accounts, anAccount({ id: 'a_other1', company: 'Fabrikam' })], people: [lena, ben, omar, sara] };
  const link = (personId: string, over: Partial<PersonLinkView> = {}): PersonLinkView => ({
    personId, linkId: `pl_${personId}`, access: ['sharedDeals'], state: 'active', opens: true, issuedAt: '2026-11-27T09:30:00.000Z', lastUsedAt: null, ...over,
  });
  const showWith = (links: PersonLinkView[]) => {
    mocks.accessRead.mockResolvedValue({ ok: true, links, mailConfigured: true });
    renderPartner(<AccessProvider>{ui(server())}</AccessProvider>, team);
  };
  const region = async () => {
    const found = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    await within(found).findByText(COPY.DEALS_AREA_EMPTY);
    return found;
  };

  it('one person: their name, and where to change it', async () => {
    showWith([link('e_benk01'), link('e_lena01', { access: ['registerDeals'] })]);
    const found = await region();
    expect(await within(found).findByText('Ben Kim can see this list on their own page.')).toBeInTheDocument();
    expect(within(found).getByText(COPY.DEALS_SEEN_WHERE)).toBeInTheDocument();
  });

  it('two people, in People order', async () => {
    showWith([link('e_benk01'), link('e_lena01', { access: ['registerDeals', 'sharedDeals'] })]);
    expect(await within(await region()).findByText('Lena Ortiz and Ben Kim can see this list on their own pages.')).toBeInTheDocument();
  });

  it('three people', async () => {
    showWith([link('e_omar01'), link('e_benk01'), link('e_lena01')]);
    expect(await within(await region()).findByText('Lena Ortiz, Ben Kim and Omar Haddad can see this list on their own pages.')).toBeInTheDocument();
  });

  it('nobody: no such line, also not for another company’s person', async () => {
    showWith([link('e_lena01', { access: ['registerDeals'] }), link('e_sara01')]);
    const found = await region();
    await waitFor(() => expect(mocks.accessRead).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(within(found).queryByText(/can see this list/)).toBeNull();
    expect(within(found).queryByText(COPY.DEALS_SEEN_WHERE)).toBeNull();
  });

  it('a link that does not open their page (made for another address) names nobody; an idle one that opens is named', async () => {
    showWith([link('e_benk01', { state: 'expired', opens: true }), link('e_lena01', { opens: false })]);
    const found = await region();
    expect(await within(found).findByText('Ben Kim can see this list on their own page.')).toBeInTheDocument();
    expect(within(found).queryByText(/Lena Ortiz/)).toBeNull();
  });

  it('a viewer, or a page that needs a new sign-in, sees the names but not where to change them', async () => {
    mocks.accessRead.mockResolvedValue({ ok: true, links: [link('e_benk01')], mailConfigured: true });
    const { unmount } = renderPartner(<StorageProvider storage="database" viewer><AccessProvider>{ui(server())}</AccessProvider></StorageProvider>, team);
    let found = await region();
    expect(await within(found).findByText('Ben Kim can see this list on their own page.')).toBeInTheDocument();
    expect(within(found).queryByText(COPY.DEALS_SEEN_WHERE)).toBeNull();
    unmount();
    renderPartner(<AccessProvider>{ui(server())}</AccessProvider>, team, { readOnly: true });
    found = await region();
    expect(await within(found).findByText('Ben Kim can see this list on their own page.')).toBeInTheDocument();
    expect(within(found).queryByText(COPY.DEALS_SEEN_WHERE)).toBeNull();
  });

  it('while the access read loads or when it fails: no line', async () => {
    mocks.accessRead.mockReturnValue(new Promise(() => {}));
    const { unmount } = renderPartner(<AccessProvider>{ui(server())}</AccessProvider>, team);
    expect(within(await region()).queryByText(/can see this list/)).toBeNull();
    unmount();
    mocks.accessRead.mockResolvedValue({ ok: false, error: 'unavailable', message: 'x' });
    renderPartner(<AccessProvider>{ui(server())}</AccessProvider>, team);
    const found = await region();
    await waitFor(() => expect(mocks.accessRead).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(within(found).queryByText(/can see this list/)).toBeNull();
  });
});

describe('DealsArea with a connected CRM', () => {
  const NOW = '2026-11-27T09:30:00.000Z';
  const CRM: DealsCrm = {
    kind: 'twenty', name: 'Twenty', status: 'active', matched: true, lastReadAt: '2026-11-27T09:29:00.000Z', openUrl: 'https://crm.example.com/object/opportunity/{id}', problems: [],
    stageLabels: {}, timeZone: 'Europe/Berlin', made: [],
  };
  const read = () => vi.fn(async () => ({ ok: true as const, changed: 0, more: false }));

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(NOW));
  });
  afterEach(() => vi.useRealTimers());

  it('replaces Add deal and Paste a table with where new deals start, and shows when the CRM was last read', async () => {
    const s = server([deal()]);
    s.crm.current = CRM;
    renderPartner(ui(s, vi.fn(), read()), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(region).findByText(COPY.CRM_ADD_THERE('Twenty'))).toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: COPY.ADD_DEAL })).toBeNull();
    expect(within(region).queryByRole('button', { name: COPY.DEALS_PASTE })).toBeNull();
    expect(within(region).getByText('Stages and values come from Twenty, last read 27 Nov, 10:29.')).toBeInTheDocument();
  });

  it('connected but not matched: keeps Add deal and Paste a table, and says to finish connecting on Integrations', async () => {
    const s = server([deal()]);
    s.crm.current = { ...CRM, matched: false, lastReadAt: null };
    renderPartner(ui(s, vi.fn(), read()), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(region).findByRole('button', { name: COPY.ADD_DEAL })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: COPY.DEALS_PASTE })).toBeInTheDocument();
    expect(within(region).queryByText(COPY.CRM_ADD_THERE('Twenty'))).toBeNull();
    expect(within(region).getByText(COPY.CRM_FINISH('Twenty'))).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
    expect(within(region).queryByRole('button', { name: COPY.CRM_READ_NOW })).toBeNull();
  });

  it('keeps Add deal and Paste a table without a CRM', async () => {
    const s = server([deal()]);
    renderPartner(ui(s), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(region).findByRole('button', { name: COPY.ADD_DEAL })).toBeInTheDocument();
    expect(within(region).getByRole('button', { name: COPY.DEALS_PASTE })).toBeInTheDocument();
    expect(within(region).queryByText(/Stages and values come from/)).toBeNull();
  });

  it('shows a deal from the CRM with its value as text and a link there, and a deal only here with its tag and its controls', async () => {
    const s = server([
      deal({ id: 'd_crm001', customer: 'Fabrikam', crmId: 'crm-1', value: 5000, broughtBy: 'unset' }),
      deal({ id: 'd_here01', customer: 'Northwind', value: 1000 }),
    ]);
    s.crm.current = CRM;
    renderPartner(ui(s, vi.fn(), read()), signed);
    const fabrikam = await rowOf('Fabrikam');
    expect(within(fabrikam).getByText(COPY.CRM_HELD('Twenty'))).toBeInTheDocument();
    expect(within(fabrikam).getByRole('link', { name: COPY.CRM_OPEN('Twenty') })).toHaveAttribute('href', 'https://crm.example.com/object/opportunity/crm-1');
    expect(within(fabrikam).queryByRole('textbox', { name: COPY.DEAL_FIELD_VALUE })).toBeNull();
    expect((within(fabrikam).getByRole('combobox', { name: COPY.DEAL_FIELD_BROUGHT_BY }) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe('Not set yet');
    const northwind = await rowOf('Northwind');
    expect(within(northwind).getByText(COPY.CRM_NOT_IN('Twenty'))).toBeInTheDocument();
    expect(within(northwind).getByRole('textbox', { name: COPY.DEAL_FIELD_VALUE })).toBeInTheDocument();
  });

  it('lists the problems of this partner type’s own deals, and leaves out those of other deals', async () => {
    const s = server([
      deal({ id: 'd_crm001', customer: 'Fabrikam', crmId: 'crm-1' }), deal({ id: 'd_crm002', customer: 'Tailspin', crmId: 'crm-2', broughtBy: 'unset' }),
      deal({ id: 'd_here01', customer: 'Northwind', name: 'Support plan' }),
    ]);
    s.crm.current = {
      ...CRM,
      problems: [
        { crmDealId: 'crm-1', dealName: 'Fabrikam rollout', kind: 'stage', detail: 'HAGGLE' }, { crmDealId: 'crm-1', dealName: 'Fabrikam rollout', kind: 'currency', detail: 'USD' },
        { crmDealId: 'crm-8', dealName: 'Elsewhere', kind: 'currency', detail: 'USD' }, { crmDealId: 'crm-9', dealName: 'Support again', kind: 'same', detail: 'd_here01' },
        { crmDealId: 'crm-7', dealName: 'Unplaced', kind: 'partner', detail: 'x' },
      ],
    };
    renderPartner(ui(s, vi.fn(), read()), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(region).findByText(COPY.CRM_PROBLEM_STAGE('Fabrikam rollout', 'HAGGLE'))).toBeInTheDocument();
    expect(within(region).getByText(COPY.CRM_PROBLEM_CURRENCY(CRM_NAMES.twenty, 'Fabrikam rollout', 'USD'))).toBeInTheDocument();
    expect(within(region).getByText(COPY.CRM_PROBLEM_SAME('Support again', 'Support plan'))).toBeInTheDocument();
    expect(within(region).getByText(COPY.CRM_PROBLEM_BROUGHT_BY('Tailspin'))).toBeInTheDocument();
    expect(within(region).queryByText(/Elsewhere|Unplaced/)).toBeNull();
  });

  it('reads the CRM when the last read is old, then reads the deals again', async () => {
    const s = server([deal()]);
    s.crm.current = { ...CRM, lastReadAt: '2026-11-27T08:00:00.000Z' };
    const crmRead = read();
    renderPartner(ui(s, vi.fn(), crmRead), signed);
    await waitFor(() => expect(crmRead).toHaveBeenCalledTimes(1));
    // The read on opening asks for no totals (Ruling Q).
    expect(crmRead).toHaveBeenCalledWith();
    await waitFor(() => expect(s.load).toHaveBeenCalledTimes(2));
  });

  it('shows the refused key in place of the time, with a link to Integrations', async () => {
    const s = server([deal()]);
    s.crm.current = { ...CRM, status: 'needs_key' };
    renderPartner(ui(s, vi.fn(), read()), signed);
    const region = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(region).findByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeInTheDocument();
    expect(within(region).getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
  });

  describe('Remove on a deal from Twenty asks every time whether to delete it there too (the owner, 2026-11-29)', () => {
    const FROM_TWENTY = deal({ id: 'd_crm001', customer: 'Fabrikam', name: 'Fabrikam rollout', crmId: 'crm-1' });
    const ask = async (s: Server, user: ReturnType<typeof userEvent.setup>) => {
      renderPartner(ui(s, vi.fn(), read()), signed);
      await user.click(within(await rowOf('Fabrikam')).getByRole('button', { name: COPY.REMOVE }));
      return screen.findByRole('dialog', { name: COPY.REMOVE_CRM_TITLE('Fabrikam rollout') });
    };

    it('asks with both answers and no line about Desk for a deal Desk didn’t add; Also delete sends delete, and the deal goes', async () => {
      const s = server([FROM_TWENTY]);
      s.crm.current = CRM;
      const user = userEvent.setup();
      const dialog = await ask(s, user);
      expect(dialog).toHaveTextContent(COPY.REMOVE_CRM_TRASH(CRM_NAMES.twenty, CRM_BIN_WORDS.twenty));
      expect(dialog).not.toHaveTextContent(COPY.REMOVE_CRM_MADE('Twenty'));
      expect(screen.queryByRole('dialog', { name: COPY.DEAL_REMOVE_TITLE })).toBeNull();
      expect(within(dialog).getByRole('button', { name: COPY.REMOVE_CRM_KEEP('Twenty') })).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE_CRM_DELETE('Twenty') }));
      expect(s.remove).toHaveBeenCalledWith({ id: 'd_crm001', inCrm: 'delete' });
      expect(await screen.findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a deal from HubSpot: the question names HubSpot and its recycling bin', async () => {
      const s = server([FROM_TWENTY]);
      s.crm.current = { ...CRM, kind: 'hubspot', name: CRM_NAMES.hubspot, openUrl: 'https://app-eu1.hubspot.com/contacts/1234567/record/0-3/{id}' };
      const user = userEvent.setup();
      const dialog = await ask(s, user);
      expect(dialog).toHaveTextContent(COPY.REMOVE_CRM_TRASH('HubSpot', CRM_BIN_WORDS.hubspot));
      expect(dialog).not.toHaveTextContent(/Twenty|trash/);
      await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE_CRM_DELETE('HubSpot') }));
      expect(s.remove).toHaveBeenCalledWith({ id: 'd_crm001', inCrm: 'delete' });
    });

    it('Keep sends keep', async () => {
      const s = server([FROM_TWENTY]);
      s.crm.current = CRM;
      const user = userEvent.setup();
      const dialog = await ask(s, user);
      await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE_CRM_KEEP('Twenty') }));
      expect(s.remove).toHaveBeenCalledWith({ id: 'd_crm001', inCrm: 'keep' });
      expect(await screen.findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
    });

    it('Cancel sends nothing and keeps the deal', async () => {
      const s = server([FROM_TWENTY]);
      s.crm.current = CRM;
      const user = userEvent.setup();
      const dialog = await ask(s, user);
      await user.click(within(dialog).getByRole('button', { name: COPY.CANCEL }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(s.remove).not.toHaveBeenCalled();
      expect(await rowOf('Fabrikam')).toBeInTheDocument();
    });

    it('says PartnerStandard Desk added the deal to Twenty, for a deal it added', async () => {
      const s = server([FROM_TWENTY]);
      s.crm.current = { ...CRM, made: ['crm-1'] };
      const dialog = await ask(s, userEvent.setup());
      expect(dialog).toHaveTextContent(COPY.REMOVE_CRM_MADE('Twenty'));
    });

    it('a refusal (Twenty refused the key) says why and keeps the deal', async () => {
      const s = server([FROM_TWENTY]);
      s.crm.current = CRM;
      s.remove.mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty') } as never);
      const user = userEvent.setup();
      const dialog = await ask(s, user);
      await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE_CRM_DELETE('Twenty') }));
      await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.CRM_KEY_REFUSED('Twenty')));
      expect(await rowOf('Fabrikam')).toBeInTheDocument();
    });

    it('a deal only here is asked about as before, and sends no answer about Twenty', async () => {
      const s = server([deal()]);
      s.crm.current = CRM;
      const user = userEvent.setup();
      renderPartner(ui(s, vi.fn(), read()), signed);
      await user.click(within(await rowOf('Northwind')).getByRole('button', { name: COPY.REMOVE }));
      const dialog = await screen.findByRole('dialog', { name: COPY.DEAL_REMOVE_TITLE });
      await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE }));
      expect(s.remove).toHaveBeenCalledWith({ id: 'd_aaaaaa' });
    });

    it('not connected yet (not matched), a deal from Twenty is removed with today’s confirmation, and nothing about Twenty is sent', async () => {
      const s = server([FROM_TWENTY]);
      s.crm.current = { ...CRM, matched: false, lastReadAt: null };
      const user = userEvent.setup();
      renderPartner(ui(s, vi.fn(), read()), signed);
      await user.click(within(await rowOf('Fabrikam')).getByRole('button', { name: COPY.REMOVE }));
      const dialog = await screen.findByRole('dialog', { name: COPY.DEAL_REMOVE_TITLE });
      expect(screen.queryByRole('dialog', { name: COPY.REMOVE_CRM_TITLE('Fabrikam rollout') })).toBeNull();
      await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE }));
      expect(s.remove).toHaveBeenCalledWith({ id: 'd_crm001' });
      expect(await screen.findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
    });
  });
});

describe('DealsArea: a deal from a CRM while disconnected', () => {
  it('is removed with today’s confirmation, and nothing about the CRM is sent', async () => {
    const s = server([deal({ crmId: 'crm-1' })]);
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    await user.click(within(await rowOf('Northwind')).getByRole('button', { name: COPY.REMOVE }));
    const dialog = await screen.findByRole('dialog', { name: COPY.DEAL_REMOVE_TITLE });
    await user.click(within(dialog).getByRole('button', { name: COPY.REMOVE }));
    expect(s.remove).toHaveBeenCalledWith({ id: 'd_aaaaaa' });
    expect(await screen.findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
  });
});

describe('DealsArea: an agent’s deals proposal', () => {
  const NOW = '2026-11-27T09:30:00.000Z';
  const item = (id: string, customer: string, details = '') => proposalItem({
    id, proposalId: 'prp_deals', kind: 'deals', what: 'deal', proposed: customer, details, evidence: 'Read from Pipedrive', targetUpdated: null,
    proposedOn: NOW, expiresOn: '2026-12-27T09:30:00.000Z',
  });
  const head: ProposalHead = {
    id: 'prp_deals', kind: 'deals', status: 'waiting', createdAt: NOW, answeredAt: null, expiresAt: '2026-12-27T09:30:00.000Z', agentName: 'Claude', makerOn: true,
  };
  const withProposal = sampleBook({
    partners: [aPartner({ signedDate: '2026-09-15', stage: 'onboarding', step: null })],
    proposalItems: [item('r_1', 'Contoso', 'Deal: Rollout\nValue: 12000'), item('r_2', 'Fabrikam', 'Status: Won'), item('r_3', 'Tailspin')],
  });
  const proposalsOf = (book: PartnerBook) => {
    const proposals = {
      views: proposalViews([head], { book, markets: {} }, NOW), timeZone: 'Europe/Berlin', now: NOW,
      accept: vi.fn(() => ({ ok: true as const })), reject: vi.fn(() => ({ ok: true as const })),
      acceptDeals: vi.fn(async () => ({ ok: true as const })),
    } satisfies PartnerProposals;
    return proposals;
  };
  const card = () => screen.findByRole('region', { name: 'Desk Agent proposes 3 deals' });

  it('Review opens the paste preview filled in', async () => {
    const s = server();
    const proposals = proposalsOf(withProposal);
    const user = userEvent.setup();
    renderPartner(ui(s), withProposal, { proposals });
    const found = await card();
    expect(within(found).getByText('Read from Pipedrive')).toBeInTheDocument();
    await user.click(within(found).getByRole('button', { name: COPY.PROPOSAL_REVIEW_DEALS }));

    const dialog = await screen.findByRole('dialog', { name: COPY.PROPOSAL_REVIEW_DEALS });
    // The proposal's deals, in the paste's preview, with its rules: a won deal without a date can't be added.
    expect(within(dialog).getByRole('checkbox', { name: COPY.IMPORT_ROW('Contoso') })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: COPY.IMPORT_ROW('Fabrikam') })).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: COPY.IMPORT_ROW('Tailspin') })).toBeChecked();
    expect(within(dialog).getByText('12,000')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: COPY.DEALS_IMPORT_ADD(2) }));

    expect(proposals.acceptDeals).toHaveBeenCalledWith(proposals.views[0], [0, 2]);
    expect(s.importDeals).not.toHaveBeenCalled();
    await waitFor(() => expect(vi.mocked(toast)).toHaveBeenCalledWith(COPY.DEALS_IMPORTED(2)));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(s.load).toHaveBeenCalledTimes(2));
  });

  it('shows only this partner type’s proposal, also before signing, and Reject sends the note', async () => {
    const book = sampleBook({ proposalItems: withProposal.proposalItems });
    const proposals = proposalsOf(book);
    const user = userEvent.setup();
    renderPartner(ui(server()), book, { proposals });
    const found = await card();
    expect(await screen.findByText(COPY.DEALS_TAB_EMPTY)).toBeInTheDocument();
    await user.click(within(found).getByRole('button', { name: COPY.PROPOSAL_REJECT }));
    await user.type(within(found).getByRole('textbox', { name: COPY.PROPOSAL_REJECT_ASK }), 'Not ours');
    await user.click(within(found).getByRole('button', { name: COPY.PROPOSAL_REJECT }));
    expect(proposals.reject).toHaveBeenCalledWith(proposals.views[0], 'Not ours');
    // Another partner type's page shows none.
    const other = sampleBook({ partners: [aPartner({ id: 'p_other' })], proposalItems: withProposal.proposalItems });
    renderPartner(ui(server()), other, { partnerId: 'p_other', proposals: proposalsOf(other) });
    await waitFor(() => expect(screen.getAllByRole('region', { name: 'Desk Agent proposes 3 deals' })).toHaveLength(1));
  });

  it('while a CRM is connected, the card says the CRM fills the deals and offers Reject only', async () => {
    const s = server();
    s.crm.current = {
      kind: 'hubspot', name: 'HubSpot', status: 'active', matched: true, lastReadAt: NOW, openUrl: 'https://app.hubspot.com/{id}', problems: [],
      stageLabels: {}, timeZone: 'Europe/Berlin', made: [],
    };
    renderPartner(ui(s, vi.fn(), vi.fn(async () => ({ ok: true as const, changed: 0, more: false }))), withProposal, { proposals: proposalsOf(withProposal) });
    const found = await card();
    expect(await within(found).findByText(COPY.PROPOSAL_DEALS_IN_CRM('HubSpot'))).toBeInTheDocument();
    expect(within(found).queryByRole('button', { name: COPY.PROPOSAL_REVIEW_DEALS })).toBeNull();
    expect(within(found).getByRole('button', { name: COPY.PROPOSAL_REJECT })).toBeInTheDocument();
  });

  it('a viewer, or a page that needs a new sign-in, sees the card without buttons', async () => {
    renderPartner(ui(server()), withProposal, { proposals: proposalsOf(withProposal), readOnly: true });
    const found = await card();
    expect(within(found).queryByRole('button')).toBeNull();
  });
});
