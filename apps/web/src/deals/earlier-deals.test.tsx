// @vitest-environment jsdom
import type { CustomerMatches } from '@partner-desk/commands';
import type { Deal, DealBook } from '@partner-desk/core';
import { COPY } from '@partner-desk/copy';
import type { Snapshot } from '@partner-desk/storage';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LITWARE, northwindDeal, TAILSPIN } from './registration-fixtures';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));
const { EarlierDeals } = await import('./earlier-deals');
type Props = Parameters<typeof EarlierDeals>[0];

type Match = CustomerMatches['deals'][number];
const match = (id: string, name: string, partner: Match['partner']): Match => ({ id, name, stageLabel: 'Meeting', ownerName: 'Ruth Meyer', partner });
const FREE = match('opp-free', 'Northwind rollout', { kind: 'none' });
const THIS = match('opp-lit', 'Northwind expansion', { kind: 'this', dealId: null });
const LISTED = match('opp-listed', 'Northwind support', { kind: 'this', dealId: 'd_list01' });
const OTHER = match('opp-contoso', 'Northwind pilot', { kind: 'other', name: 'Contoso Partners' });
const NORTHWIND = { id: 'crm-nw', name: 'Northwind', website: 'northwind.example' };
const at = (deals: Match[]): CustomerMatches => ({ lookedUp: true, companies: [NORTHWIND], deals });
const NONE: CustomerMatches = { lookedUp: true, companies: [], deals: [] };

const open = (over: Partial<Deal>) => northwindDeal({ status: 'open', closedOn: null, partnerId: LITWARE.id, ...over });
/** Two open deals only here (Northwind, Contoso), one open deal from Twenty, one won deal only here. */
const DEALS: Deal[] = [
  open({ id: 'd_ear001', customer: 'Northwind', name: 'Rollout' }),
  open({ id: 'd_ear002', customer: 'Contoso', customerWebsite: 'contoso.example', partnerId: TAILSPIN.id }),
  open({ id: 'd_crm001', customer: 'Fabrikam', crmId: 'opp-fab' }),
  northwindDeal({ id: 'd_won001', customer: 'Tailspin Toys', status: 'won' }),
];
const book = (deals: Deal[]): Snapshot<DealBook> => ({ value: { companyId: 'co_abcdefghij', deals, registrations: [], dealFlows: [], crm: [] }, issues: [] });
/** The file after a link or create: the deal shows its CRM deal now. */
const linked = (deals: Deal[], id: string, crmId: string) => book(deals.map((d) => (d.id === id ? { ...d, crmId } : d)));

function Page({ start, ...props }: Omit<Props, 'deals' | 'onChanged'> & { start: Deal[]; onChanged?: Props['onChanged'] }) {
  const [deals, setDeals] = useState(start);
  return <EarlierDeals {...props} deals={deals} onChanged={(snapshot) => { setDeals(snapshot.value.deals); props.onChanged?.(snapshot); }} />;
}

function setup(over: Partial<Pick<Props, 'load' | 'link' | 'create'>> & { deals?: Deal[] } = {}) {
  const deals = over.deals ?? DEALS;
  const load = over.load ?? vi.fn(async () => ({
    ok: true as const, more: false,
    // The answer may still name a deal the page has since seen linked: it isn't listed.
    deals: [{ dealId: 'd_ear001', matches: at([FREE, THIS, LISTED, OTHER]) }, { dealId: 'd_ear002', matches: NONE }, { dealId: 'd_crm001', matches: NONE }],
  }));
  const link = over.link ?? vi.fn(async ({ dealId, crmDealId }: { dealId: string; crmDealId: string }) => ({ ok: true as const, snapshot: linked(deals, dealId, crmDealId) }));
  const create = over.create ?? vi.fn(async ({ dealId }: { dealId: string }) => ({ ok: true as const, snapshot: linked(deals, dealId, 'opp-new') }));
  const onChanged = vi.fn();
  render(<Page start={deals} crm="Twenty" partners={[LITWARE, TAILSPIN]} load={load} link={link} create={create} onChanged={onChanged} />);
  return { load, link, create, onChanged, user: userEvent.setup() };
}
const region = () => screen.findByRole('region', { name: COPY.EARLIER_TITLE('Twenty') });
/** The panel's rows, one per Desk deal (each holds a list of its own: what Twenty has). */
const rows = async () => {
  await screen.findByRole('list', { name: COPY.EARLIER_TITLE('Twenty') });
  return screen.getAllByTestId('earlier-deal');
};
const rowOf = async (customer: string) => {
  const found = (await rows()).find((item) => within(item).queryByText(customer) !== null);
  if (!found) throw new Error(`no row for ${customer}`);
  return found;
};

beforeEach(() => {
  toast.error.mockClear();
});

describe('EarlierDeals: the open deals that were here before Twenty', () => {
  it('shows nothing, and asks Twenty nothing, without an open deal that is only here', () => {
    const { load } = setup({ deals: [DEALS[2]!, DEALS[3]!] });
    expect(screen.queryByRole('region')).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('lists only the open deals that are only here, each with what Twenty has at its customer', async () => {
    const { load } = setup();
    const panel = await region();
    expect(panel).toHaveTextContent(COPY.EARLIER_INTRO('Twenty'));
    expect(load).toHaveBeenCalledWith({});
    expect(await rows()).toHaveLength(2);
    const northwind = await rowOf('Northwind');
    expect(northwind).toHaveTextContent('Rollout');
    expect(northwind).toHaveTextContent('Litware Group');
    expect(northwind).toHaveTextContent('Northwind rollout');
    expect(northwind).toHaveTextContent('Meeting · Ruth Meyer');
    expect(northwind).toHaveTextContent(COPY.REGISTRATION_CRM_NO_PARTNER);
    expect(northwind).toHaveTextContent(COPY.REGISTRATION_CRM_THIS);
    expect(northwind).toHaveTextContent(COPY.REGISTRATION_CRM_ON_LIST);
    expect(northwind).toHaveTextContent(COPY.REGISTRATION_CRM_OTHER('Contoso Partners'));
    // A Link for the deal with no partner and the one naming this partner; none for one on the list or another partner’s.
    expect(within(northwind).getAllByRole('button', { name: COPY.EARLIER_LINK })).toHaveLength(2);
    expect(within(northwind).getByRole('button', { name: COPY.EARLIER_CREATE('Twenty') })).toBeInTheDocument();
    const contoso = await rowOf('Contoso');
    expect(contoso).toHaveTextContent(COPY.EARLIER_NO_MATCH('Twenty'));
    expect(within(contoso).queryByRole('button', { name: COPY.EARLIER_LINK })).toBeNull();
    expect(within(contoso).getByRole('button', { name: COPY.EARLIER_CREATE('Twenty') })).toBeInTheDocument();
    expect(screen.queryByText('Fabrikam')).toBeNull();
    expect(screen.queryByText('Tailspin Toys')).toBeNull();
    expect(screen.queryByRole('button', { name: COPY.EARLIER_MORE })).toBeNull();
  });

  it('links a deal to the deal in Twenty picked, hands over the new file, and the row leaves', async () => {
    const { link, onChanged, user } = setup();
    const northwind = await rowOf('Northwind');
    const line = within(northwind).getByText('Northwind expansion').closest('li')!;
    await user.click(within(line).getByRole('button', { name: COPY.EARLIER_LINK }));
    expect(link).toHaveBeenCalledWith({ dealId: 'd_ear001', crmDealId: 'opp-lit' });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(screen.queryByText('Rollout')).toBeNull();
  });

  it('creates a deal in Twenty, and the row leaves; the panel goes with the last one', async () => {
    const { create, user } = setup({ deals: [DEALS[1]!] });
    const contoso = await rowOf('Contoso');
    await user.click(within(contoso).getByRole('button', { name: COPY.EARLIER_CREATE('Twenty') }));
    expect(create).toHaveBeenCalledWith({ dealId: 'd_ear002' });
    await waitFor(() => expect(screen.queryByRole('region', { name: COPY.EARLIER_TITLE('Twenty') })).toBeNull());
  });

  it('a refused link says why and keeps the row, ready for another try', async () => {
    const link = vi.fn(async () => ({ ok: false as const, error: 'invalid' as const, message: COPY.CRM_LINK_OTHER('Twenty', 'Contoso Partners') }));
    const { onChanged, user } = setup({ link });
    const northwind = await rowOf('Northwind');
    await user.click(within(northwind).getAllByRole('button', { name: COPY.EARLIER_LINK })[0]!);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.CRM_LINK_OTHER('Twenty', 'Contoso Partners')));
    expect(onChanged).not.toHaveBeenCalled();
    expect(within(northwind).getAllByRole('button', { name: COPY.EARLIER_LINK })[0]).toBeEnabled();
    expect(await rows()).toHaveLength(2);
  });

  it('a write that throws says it failed', async () => {
    const create = vi.fn(async () => { throw new Error('network'); });
    const { user } = setup({ create });
    await user.click(within(await rowOf('Contoso')).getByRole('button', { name: COPY.EARLIER_CREATE('Twenty') }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(COPY.ACTION_FAILED));
  });

  it('while a row’s write is on its way, its buttons wait', async () => {
    const create = vi.fn(() => new Promise<never>(() => {}));
    const { user } = setup({ create });
    const contoso = await rowOf('Contoso');
    await user.click(within(contoso).getByRole('button', { name: COPY.EARLIER_CREATE('Twenty') }));
    expect(within(contoso).getByRole('button', { name: COPY.EARLIER_CREATE('Twenty') })).toBeDisabled();
    await user.click(within(contoso).getByRole('button', { name: COPY.EARLIER_CREATE('Twenty') }));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('looks up 20 at a time: Look up more deals asks for those after the last one shown', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce({ ok: true, more: true, deals: [{ dealId: 'd_ear002', matches: NONE }] })
      .mockResolvedValueOnce({ ok: true, more: false, deals: [{ dealId: 'd_ear001', matches: at([FREE]) }] });
    const { user } = setup({ load });
    expect(await rows()).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: COPY.EARLIER_MORE }));
    expect(load).toHaveBeenLastCalledWith({ after: 'd_ear002' });
    await waitFor(async () => expect(await rows()).toHaveLength(2));
    expect(screen.queryByRole('button', { name: COPY.EARLIER_MORE })).toBeNull();
  });

  it('a page Twenty was too slow for says so, and asks again from the same place', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce({ ok: true, more: true, deals: [] })
      .mockResolvedValueOnce({ ok: true, more: false, deals: [{ dealId: 'd_ear002', matches: NONE }] });
    const { user } = setup({ load });
    expect(await screen.findByText(COPY.CRM_TOO_SLOW('Twenty'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: COPY.EARLIER_MORE }));
    expect(load).toHaveBeenLastCalledWith({});
    expect(await rowOf('Contoso')).toBeInTheDocument();
    expect(screen.queryByText(COPY.CRM_TOO_SLOW('Twenty'))).toBeNull();
  });

  it('a lookup that fails says why', async () => {
    const load = vi.fn(async () => ({ ok: false as const, error: 'unavailable' as const, message: COPY.CRM_UNREACHABLE('Twenty') }));
    setup({ load });
    expect(await screen.findByText(COPY.CRM_UNREACHABLE('Twenty'))).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: COPY.EARLIER_TITLE('Twenty') })).toBeNull();
  });

  it('says it is looking while Twenty is asked', async () => {
    setup({ load: vi.fn(() => new Promise<never>(() => {})) });
    expect(await region()).toHaveTextContent(COPY.CRM_LOADING);
  });
});
