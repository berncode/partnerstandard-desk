// @vitest-environment jsdom
// The deal-flow agreement atop a partner's Deals section (operating models, point 12): who leads each of the four stages,
// one line, labels beside values; Edit opens four choices, each pick saves all four at once.
import { applyDealChange, type Deal, type DealBook, type DealBookChange, type DealFlow, type DealFlowLeads } from '@partner-desk/core';
import { aPartner, sampleBook } from '@partner-desk/core/test-builders';
import { COPY, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ toastError: vi.fn() }));
vi.mock('@/app/(signed-in)/actions/partner-access', () => ({ partnerAccessRead: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: mocks.toastError, success: vi.fn() }) }));

const { DealFlowLine } = await import('./deal-flow');
const { DealsArea } = await import('./deals-area');
const { renderPartner } = await import('./test-harness');

const NONE: DealFlowLeads = { registered: null, first_call: null, demo: null, negotiation: null };
const flow = (over: Partial<DealFlow> = {}): DealFlow => ({
  id: 'df_aaaaaa', partnerId: 'p_abc123', ...NONE, registered: 'partner', demo: 'together', updatedAt: '2026-11-20T09:00:00.000Z', updatedBy: 'Anna', ...over,
});
type Save = ComponentProps<typeof DealFlowLine>['onSave'];
const okAnswer = (dealFlows: DealFlow[]) => ({ ok: true as const, snapshot: { value: { companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows, crm: [] }, issues: [] } });

function line(over: Partial<ComponentProps<typeof DealFlowLine>> = {}) {
  const onSave = vi.fn<Save>(async () => okAnswer([]));
  render(<DealFlowLine flow={flow()} partnerName="Litware Group" readOnly={false} onSave={onSave} {...over} />);
  return { onSave, user: userEvent.setup() };
}
/** The value beside a stage's label. */
const valueBeside = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling;
const choice = (stage: keyof DealFlowLeads) => screen.getByRole('combobox', { name: COPY.DEAL_FLOW_STAGE(DEAL_STAGE_LABELS[stage]) });

beforeEach(() => vi.clearAllMocks());

describe('DealFlowLine', () => {
  it('the line names the partner and each stage’s lead', () => {
    line();
    expect(screen.getByRole('heading', { name: 'How we work deals with Litware Group' })).toBeInTheDocument();
    expect(valueBeside('Registered')).toHaveTextContent('Partner leads');
    expect(valueBeside('First call')).toHaveTextContent(COPY.DEAL_FLOW_NOT_SET);
    expect(valueBeside('Demo')).toHaveTextContent('Together');
    expect(valueBeside('Negotiation')).toHaveTextContent('Not set');
    expect(screen.getByText(COPY.DEAL_FLOW_TEXT)).toBeInTheDocument();
    expect(screen.queryAllByRole('combobox')).toEqual([]);
    expect(screen.getByRole('button', { name: COPY.DEAL_FLOW_EDIT })).toHaveTextContent(COPY.EDIT);
  });

  it('nothing agreed: one line', () => {
    const { unmount } = render(<DealFlowLine flow={null} partnerName="Litware Group" readOnly={false} onSave={vi.fn()} />);
    const group = screen.getByRole('group', { name: 'How we work deals with Litware Group' });
    expect(within(group).getByText(COPY.DEAL_FLOW_NONE)).toBeInTheDocument();
    expect(within(group).queryByText('Registered')).toBeNull();
    expect(within(group).queryByText(COPY.DEAL_FLOW_TEXT)).toBeNull();
    expect(within(group).getByRole('button', { name: COPY.DEAL_FLOW_EDIT })).toBeInTheDocument();
    unmount();
    // An agreement with all four cleared reads the same.
    render(<DealFlowLine flow={flow({ ...NONE })} partnerName="Litware Group" readOnly={false} onSave={vi.fn()} />);
    expect(screen.getByText(COPY.DEAL_FLOW_NONE)).toBeInTheDocument();
    expect(screen.queryByText('Registered')).toBeNull();
  });

  it('Edit opens four choices; a pick saves all four; the choices wait; Done closes, focus back on Edit', async () => {
    let answer: (value: Awaited<ReturnType<Save>>) => void = () => {};
    const onSave = vi.fn<Save>(() => new Promise((resolve) => { answer = resolve; }));
    const { user } = line({ onSave });
    await user.click(screen.getByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    expect(screen.getAllByRole('combobox')).toHaveLength(4);
    expect([...choice('demo').querySelectorAll('option')].map((o) => o.textContent)).toEqual([COPY.DEAL_FLOW_NOT_SET, 'We lead', 'Partner leads', 'Together']);
    expect(choice('registered')).toHaveValue('partner');
    expect(choice('first_call')).toHaveValue('');
    expect(choice('demo')).toHaveValue('together');
    expect(choice('negotiation')).toHaveValue('');
    // The help line stays with the choices, and the first one has the focus.
    expect(screen.getByText(COPY.DEAL_FLOW_TEXT)).toBeInTheDocument();
    expect(choice('registered')).toHaveFocus();

    await user.selectOptions(choice('demo'), 'us');
    expect(onSave).toHaveBeenCalledTimes(1);
    // With the time of the agreement the four were built from.
    expect(onSave).toHaveBeenCalledWith({ registered: 'partner', first_call: null, demo: 'us', negotiation: null }, '2026-11-20T09:00:00.000Z');
    // While the save is on its way the four wait, the pick shown.
    for (const stage of ['registered', 'first_call', 'demo', 'negotiation'] as const) expect(choice(stage)).toBeDisabled();
    expect(choice('demo')).toHaveValue('us');
    answer(okAnswer([flow({ demo: 'us' })]));
    await waitFor(() => expect(choice('demo')).toBeEnabled());
    // The pick's own choice takes the focus back (it was disabled meanwhile, which dropped it to the page).
    // jsdom cannot make this fail: it keeps the focus on a select while it is disabled, which a browser does not, so
    // it passes without the line's refocus too. operating-models.spec.ts checks it in a browser (final review C10).
    expect(choice('demo')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: COPY.DONE }));
    expect(screen.queryAllByRole('combobox')).toEqual([]);
    expect(screen.getByRole('button', { name: COPY.DEAL_FLOW_EDIT })).toHaveFocus();
  });

  it('after a refused pick the choices show the agreement as it is again, and a stage’s refusal says why at it', async () => {
    const onSave = vi.fn<Save>(async () => ({ ok: false as const, error: 'invalid' as const, message: COPY.FIX_FIELDS, fieldErrors: { demo: 'Not that one.' } }));
    const { user } = line({ onSave });
    await user.click(screen.getByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    await user.selectOptions(choice('demo'), 'us');
    expect(await screen.findByText('Not that one.')).toBeInTheDocument();
    expect(choice('demo')).toHaveValue('together');
    expect(choice('demo')).toBeEnabled();
  });

  it('a refusal that comes after Done is not shown when Edit opens the choices again (final review C7)', async () => {
    let answer: (value: Awaited<ReturnType<Save>>) => void = () => {};
    const onSave = vi.fn<Save>(() => new Promise((resolve) => { answer = resolve; }));
    const { user } = line({ onSave });
    await user.click(screen.getByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    await user.selectOptions(choice('demo'), 'us');
    await user.click(screen.getByRole('button', { name: COPY.DONE }));
    answer({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { demo: 'Not that one.' } });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    await user.click(await screen.findByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    expect(choice('demo')).toHaveValue('together');
    expect(screen.queryByText('Not that one.')).toBeNull();
  });

  it('Escape closes the choices too, focus back on Edit', async () => {
    const { user } = line();
    await user.click(screen.getByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    await user.keyboard('{Escape}');
    expect(screen.queryAllByRole('combobox')).toEqual([]);
    expect(screen.getByRole('button', { name: COPY.DEAL_FLOW_EDIT })).toHaveFocus();
  });

  it('read only: the line, no Edit', () => {
    line({ readOnly: true });
    expect(valueBeside('Registered')).toHaveTextContent('Partner leads');
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('combobox')).toEqual([]);
  });
});

describe('DealFlowLine on the partner’s Deals section', () => {
  const signed = sampleBook({ partners: [aPartner({ signedDate: '2026-09-15', stage: 'onboarding', step: null })] });
  const deal: Deal = {
    id: 'd_aaaaaa', partnerId: 'p_abc123', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: 'demo',
    stageSince: '2026-11-20', closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null, crmId: null,
    updatedAt: '2026-11-20T09:00:00.000Z', updatedBy: 'Anna',
  };

  /** The server's side, with core's rules: each write is stamped a second later. */
  function server() {
    let book: DealBook = { companyId: 'co_abcdefghij', deals: [deal], registrations: [], dealFlows: [flow()], crm: [] };
    let second = 0;
    const write = (change: DealBookChange) => {
      const out = applyDealChange(book, change, { now: `2026-11-27T09:00:${String(++second).padStart(2, '0')}.000Z`, actor: 'Anna', newId: () => 'df_new001' });
      if (!out.ok) return { ok: false as const, error: out.error, message: out.message };
      book = out.value;
      return { ok: true as const, snapshot: { value: book, issues: [] } };
    };
    return {
      load: vi.fn(async () => ({ ok: true as const, deals: book.deals, currency: 'EUR' as const, flows: book.dealFlows })),
      setFlow: vi.fn(async (input: { partnerId: string; leads: DealFlowLeads; expectedUpdatedAt: string | null }) => write({ kind: 'setFlow', ...input })),
      change: vi.fn(async (input: { id: string; patch: Record<string, unknown>; expectedUpdatedAt?: string | null }) => write({ kind: 'update', ...input })),
      edit: (next: DealBook) => { book = next; },
      book: () => book,
      write,
    };
  }
  const ui = (s: ReturnType<typeof server>) => (
    <DealsArea load={s.load} add={vi.fn()} change={s.change} remove={vi.fn()} importDeals={vi.fn()} recreate={vi.fn()} extend={vi.fn()} setFlow={s.setFlow} />
  );

  it('a pick is sent with the agreement’s Updated as last answered; a conflict says so and the section reads again', async () => {
    const s = server();
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    await user.click(await screen.findByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    await user.selectOptions(choice('negotiation'), 'us');
    await waitFor(() => expect(choice('negotiation')).toBeEnabled());
    expect(s.setFlow).toHaveBeenCalledWith({
      partnerId: 'p_abc123', leads: { registered: 'partner', first_call: null, demo: 'together', negotiation: 'us' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z',
    });

    // Meanwhile someone else set Demo: this screen's next pick is from an older read.
    const now = s.book();
    s.edit({ ...now, dealFlows: [{ ...now.dealFlows[0]!, demo: 'partner', updatedAt: '2026-11-27T10:00:00.000Z' }] });
    s.setFlow.mockResolvedValueOnce({ ok: false, error: 'conflict', message: COPY.CONFLICT } as never);
    await user.selectOptions(choice('first_call'), 'together');
    expect(s.setFlow).toHaveBeenLastCalledWith(expect.objectContaining({ expectedUpdatedAt: '2026-11-27T09:00:01.000Z' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.CONFLICT));
    await waitFor(() => expect(s.load).toHaveBeenCalledTimes(2));
    // The section shows the agreement as it is now.
    await waitFor(() => expect(choice('demo')).toHaveValue('partner'));
    expect(choice('first_call')).toHaveValue('');
  });

  // Fix round 1: the agreement's time travels with the leads built from it, so a deal answer that comes in between and
  // brings a newer agreement can't make a stale pick look fresh.
  it('a pick waiting behind a deal save, with the agreement set elsewhere in between, ends in the conflict and keeps the other stages', async () => {
    const s = server();
    const user = userEvent.setup();
    renderPartner(ui(s), signed);
    await user.click(await screen.findByRole('button', { name: COPY.DEAL_FLOW_EDIT }));
    // A deal field's save, on its way: its answer waits.
    let release: () => void = () => {};
    s.change.mockImplementationOnce((input) => new Promise((resolve) => { release = () => resolve(s.write({ kind: 'update', ...input })); }));
    const row = screen.getAllByRole('listitem').find((item) => item.textContent?.includes('Northwind'))!;
    await user.selectOptions(within(row).getByRole('combobox', { name: COPY.DEAL_FIELD_BROUGHT_BY }), 'us');
    await waitFor(() => expect(s.change).toHaveBeenCalledTimes(1));
    // The pick waits behind it, made from the agreement as read (Demo: Together).
    await user.selectOptions(choice('negotiation'), 'us');
    expect(s.setFlow).not.toHaveBeenCalled();
    // Meanwhile another tab sets Demo to Partner leads; the deal's answer then brings that agreement.
    expect(s.write({ kind: 'setFlow', partnerId: 'p_abc123', leads: { ...NONE, registered: 'partner', demo: 'partner' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z' }).ok).toBe(true);
    release();
    await waitFor(() => expect(s.setFlow).toHaveBeenCalledTimes(1));
    // Sent with the time the pick was made from, not the one the deal's answer brought: the server refuses it.
    expect(s.setFlow).toHaveBeenCalledWith({
      partnerId: 'p_abc123', leads: { registered: 'partner', first_call: null, demo: 'together', negotiation: 'us' }, expectedUpdatedAt: '2026-11-20T09:00:00.000Z',
    });
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith(COPY.CONFLICT));
    await waitFor(() => expect(s.load).toHaveBeenCalledTimes(2));
    // The other tab's Demo is kept, in the file and on screen, and the stale pick is not.
    expect(s.book().dealFlows).toEqual([expect.objectContaining({ demo: 'partner', negotiation: null })]);
    await waitFor(() => expect(choice('demo')).toHaveValue('partner'));
    expect(choice('negotiation')).toHaveValue('');
  });
});
