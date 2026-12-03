// @vitest-environment jsdom
import type { OverviewRead } from '@partner-desk/commands';
import { COPY } from '@partner-desk/copy';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RemoteOutcome } from '@/editor/remote';
import { build, CLOCK, crmSample, deal, dealBook, HUBSPOT, QUARTER, signed, totalsRows } from './overview-fixtures';

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const { CrmBlock } = await import('./crm-block');

type Outcome = RemoteOutcome<{ read: boolean }>;
/** 20 minutes after the sample's read at 06:12: past HubSpot's limit of 15. */
const LATER = '2026-11-28T05:32:00.000Z';
const block = () => screen.getByRole('region', { name: 'In HubSpot' });
const status = () => within(block()).getByRole('status');
/** Each line of the table: its name, then its cells. */
const lines = () => within(block()).getAllByRole('row').filter((row) => within(row).queryByRole('rowheader')).map((row) => [
  within(row).getByRole('rowheader').textContent, ...within(row).getAllByRole('cell').map((cell) => cell.textContent),
]);
/** The read as the owner gets it: they may read the CRM's totals now. */
const owner = (read: OverviewRead): OverviewRead => ({ ...read, canRefresh: true });
/** A read of the totals that answers only when told to. */
function waiting() {
  let resolveRead: (out: Outcome) => void = () => undefined;
  const readTotals = vi.fn(() => new Promise<Outcome>((resolve) => { resolveRead = resolve; }));
  return { readTotals, answer: (out: Outcome) => act(async () => resolveRead(out)) };
}

function show(read: OverviewRead, readTotals: () => Promise<Outcome> = vi.fn(async (): Promise<Outcome> => ({ ok: true, read: true }))) {
  const view = render(<CrmBlock read={read} clock={CLOCK} readTotals={readTotals} />);
  return { readTotals, ...view };
}

beforeEach(() => router.refresh.mockReset());

describe('CrmBlock', () => {
  it('shows the CRM’s totals and Desk’s partner deals beside them, with their shares', () => {
    const { readTotals } = show(crmSample());
    expect(status()).toHaveTextContent(/^totals of 06:12$/);
    expect(within(block()).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Number', 'Deals', 'Value', 'Share']);
    expect(lines()).toEqual([
      ['Won in HubSpot', '65', '€1,100,000', ''],
      ['Brought by partners', '12', '€240,000', '22%'],
      ['Brought by us, with a partner', '5', '€90,000', '8%'],
      ['Not set yet', '3', '€40,000', ''],
      ['Open in HubSpot today', '140', '€3,200,000', ''],
      ['Brought by partners', '30', '€610,000', '19%'],
      ['Brought by us, with a partner', '11', '€150,000', '5%'],
      ['Not set yet', '4', '€60,000', ''],
    ]);
    // The won deals with no close date, or a later one: one line under Won (Ruling 5), before Open.
    const undated = within(block()).getByText('3 won deals in HubSpot have no close date, or a later one, and are left out.');
    const open = within(block()).getByRole('row', { name: /^Open in HubSpot today/ });
    expect(undated.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(block()).getByText('3 deals in other currencies are left out of the values.')).toBeInTheDocument();
    // Read 8 minutes ago, HubSpot's limit 15: nothing is read.
    expect(readTotals).not.toHaveBeenCalled();
    expect(screen.queryByText(COPY.OVERVIEW_CRM_CONNECT)).not.toBeInTheDocument();
  });

  it('opens the partner deals behind a count', async () => {
    const user = userEvent.setup();
    show(crmSample());
    const count = within(block()).getByRole('button', { name: 'Won in HubSpot, Brought by us, with a partner: 5' });
    expect(count).toHaveAttribute('aria-expanded', 'false');
    await user.click(count);
    const list = within(block()).getByRole('list', { name: 'Deals behind this number' });
    expect(count).toHaveAttribute('aria-controls', list.id);
    // In the Overview's order, by the partner's company name, each opening its partner type.
    const deals = within(list).getAllByRole('link');
    expect(deals.map((a) => a.textContent?.match(/^Customer wu\d/)?.[0])).toEqual(['Customer wu1', 'Customer wu3', 'Customer wu5', 'Customer wu2', 'Customer wu4']);
    expect(deals[0]).toHaveAttribute('href', '/partners/a_c?type=reseller');
    // In a row of its own right below the line, across the table.
    const row = within(block()).getAllByRole('row', { name: /^Brought by us, with a partner/ })[0]!;
    expect(row.nextElementSibling).toContainElement(list);
    expect(within(row.nextElementSibling as HTMLElement).getByRole('cell')).toHaveAttribute('colspan', '4');
    // The CRM's own totals open nothing: Desk holds no deal of them. Six partner lines, six numbers that open.
    expect(within(block()).getAllByRole('button')).toHaveLength(6);
    expect(within(within(block()).getByRole('row', { name: /^Won in HubSpot/ })).queryByRole('button')).not.toBeInTheDocument();
    expect(within(within(block()).getByRole('row', { name: /^Open in HubSpot today/ })).queryByRole('button')).not.toBeInTheDocument();
    await user.click(count);
    expect(within(block()).queryByRole('list')).not.toBeInTheDocument();
  });

  it('reads in the background only for the owner and when stale', async () => {
    // The owner, the totals past HubSpot's 15 minutes: one read, with the kept totals and "Reading HubSpot…" meanwhile.
    // In StrictMode too, which runs each effect twice.
    const { readTotals, answer } = waiting();
    const { rerender: rerenderStrict } = render(
      <StrictMode><CrmBlock read={owner(crmSample({ crm: { now: LATER } }))} clock={CLOCK} readTotals={readTotals} /></StrictMode>,
    );
    const rerender = (ui: ReactElement) => rerenderStrict(<StrictMode>{ui}</StrictMode>);
    expect(status()).toHaveTextContent(/^Reading HubSpot…$/);
    expect(lines()).toHaveLength(8);
    expect(readTotals).toHaveBeenCalledTimes(1);
    expect(readTotals).toHaveBeenCalledWith();
    await answer({ ok: true, read: true });
    // Then the page reads again, and takes the new totals.
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // A limit of 0 leaves the new read stale too: the refresh starts no second read.
    const again = owner(crmSample({ crm: { now: '2026-11-28T05:33:00.000Z', freshMs: 0 }, totals: totalsRows(
      { deals: 141, value: 3210000, otherCurrency: 1 }, 3, { [QUARTER]: { deals: 66, value: 1110000, otherCurrency: 2 } }, '2026-11-28T05:32:30.000Z',
    ) }));
    expect(again.overview.crm?.stale).toBe(true);
    rerender(<CrmBlock read={again} clock={CLOCK} readTotals={readTotals} />);
    expect(status()).toHaveTextContent(/^totals of 06:32$/);
    expect(lines()[0]).toEqual(['Won in HubSpot', '66', '€1,110,000', '']);
    expect(readTotals).toHaveBeenCalledTimes(1);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // Fresh in a later read, then stale again in the one after: still this opening's one read.
    rerender(<CrmBlock read={owner(crmSample({ crm: { now: LATER }, totals: totalsRows(
      { deals: 141, value: 3210000, otherCurrency: 1 }, 3, { [QUARTER]: { deals: 66, value: 1110000, otherCurrency: 2 } }, '2026-11-28T05:31:00.000Z',
    ) }))} clock={CLOCK} readTotals={readTotals} />);
    rerender(<CrmBlock read={again} clock={CLOCK} readTotals={readTotals} />);
    expect(readTotals).toHaveBeenCalledTimes(1);
    cleanup();

    // Fresh: nothing is read.
    expect(show(owner(crmSample())).readTotals).not.toHaveBeenCalled();
    cleanup();

    // Stale, for someone who may not read the CRM now (a viewer, an agent's grant): the kept totals and their time.
    const viewer = show(crmSample({ crm: { now: LATER } }));
    expect(viewer.readTotals).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent(/^totals of 06:12$/);
    expect(lines()).toHaveLength(8);
    cleanup();

    // Another read was running (`read: false`): the page just reads again.
    show(owner(crmSample({ crm: { now: LATER } })), vi.fn(async (): Promise<Outcome> => ({ ok: true, read: false })));
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(2));
  });

  it('keeps the kept totals with the failure line', async () => {
    const tooSlow = vi.fn(async (): Promise<Outcome> => ({ ok: false, error: 'unavailable', message: COPY.CRM_TOO_SLOW('HubSpot') }));
    show(owner(crmSample({ crm: { now: LATER } })), tooSlow);
    expect(await within(block()).findByText('HubSpot couldn’t be read; these are the totals of 06:12.')).toBeInTheDocument();
    expect(lines()).toHaveLength(8);
    expect(tooSlow).toHaveBeenCalledTimes(1);
    expect(router.refresh).not.toHaveBeenCalled();
    cleanup();

    // A read that didn't reach the server: the same line.
    show(owner(crmSample({ crm: { now: LATER } })), vi.fn(async (): Promise<Outcome> => { throw new Error('offline'); }));
    expect(await within(block()).findByText('HubSpot couldn’t be read; these are the totals of 06:12.')).toBeInTheDocument();
    cleanup();

    // Nothing kept yet, so no time to name: the command's own words, or that the server wasn't reached.
    show(owner(crmSample({ totals: [] })), tooSlow);
    await waitFor(() => expect(status()).toHaveTextContent(/^HubSpot answered too slowly\. Try again in a minute\.$/));
    cleanup();
    show(owner(crmSample({ totals: [] })), vi.fn(async (): Promise<Outcome> => { throw new Error('offline'); }));
    await waitFor(() => expect(status()).toHaveTextContent(COPY.ACTION_FAILED));
  });

  it('names no totals the block doesn’t show: a failed read on a new day says only what went wrong (final wave F4)', async () => {
    // Read yesterday: today's quarter isn't kept, so the block shows no totals; the failure line can't point at any.
    const yesterday = totalsRows({ deals: 10, value: 1000, otherCurrency: 0 }, 2, {
      'won:2026-10-01:2026-11-27': { deals: 5, value: 1000, otherCurrency: 0 }, 'won:2026-07-01:2026-09-30': { deals: 4, value: 800, otherCurrency: 0 },
    }, '2026-11-27T05:12:00.000Z');
    const tooSlow = vi.fn(async (): Promise<Outcome> => ({ ok: false, error: 'unavailable', message: COPY.CRM_TOO_SLOW('HubSpot') }));
    show(owner(crmSample({ totals: yesterday })), tooSlow);
    await waitFor(() => expect(status()).toHaveTextContent(/^HubSpot answered too slowly\. Try again in a minute\.$/));
    expect(within(block()).queryByText(/these are the totals/)).not.toBeInTheDocument();
    expect(within(block()).queryByRole('table')).not.toBeInTheDocument();
  });

  it('a key refused during the background read says so, with the way to Integrations, beside the kept totals (final wave S6)', async () => {
    const refused = vi.fn(async (): Promise<Outcome> => ({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('HubSpot') }));
    show(owner(crmSample({ crm: { now: LATER } })), refused);
    await waitFor(() => expect(status()).toHaveTextContent(COPY.CRM_KEY_REFUSED('HubSpot')));
    expect(within(block()).getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
    expect(within(block()).queryByText(/couldn’t be read/)).not.toBeInTheDocument();
    expect(lines()).toHaveLength(8);
    expect(refused).toHaveBeenCalledTimes(1);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('shows the connect line without a CRM', () => {
    const { readTotals } = show(build());
    const link = screen.getByRole('link', { name: 'Connect your CRM to see the share partners bring.' });
    expect(link).toHaveAttribute('href', '/integrations#crm');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(readTotals).not.toHaveBeenCalled();
  });

  it('says it reads the CRM’s totals the first time, and the page takes them when done', async () => {
    const { readTotals, answer } = waiting();
    show(owner(crmSample({ totals: [] })), readTotals);
    expect(status()).toHaveTextContent(/^PartnerStandard Desk reads HubSpot’s totals now\.$/);
    expect(within(block()).queryByRole('table')).not.toBeInTheDocument();
    await answer({ ok: true, read: true });
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();
    // Someone who may not read them is told there are none yet: the owner's visit or the daily read brings them (final
    // wave S6), never that Desk reads them now.
    expect(show(crmSample({ totals: [] })).readTotals).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent(/^No totals from HubSpot yet\.$/);
  });

  it('never shows another day’s range: the owner reads, someone else sees the kept time and no lines (Review Focus 1)', () => {
    // Read yesterday: yesterday's quarter is kept, today's isn't.
    const yesterday = totalsRows({ deals: 10, value: 1000, otherCurrency: 0 }, 2, {
      'won:2026-10-01:2026-11-27': { deals: 5, value: 1000, otherCurrency: 0 }, 'won:2026-07-01:2026-09-30': { deals: 4, value: 800, otherCurrency: 0 },
    }, '2026-11-27T05:12:00.000Z');
    expect(show(crmSample({ totals: yesterday })).readTotals).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent(/^totals of 27 Nov, 06:12$/);
    expect(within(block()).queryByRole('table')).not.toBeInTheDocument();
    cleanup();

    const { readTotals } = waiting();
    show(owner(crmSample({ totals: yesterday })), readTotals);
    expect(status()).toHaveTextContent(/^Reading HubSpot…$/);
    expect(within(block()).queryByRole('table')).not.toBeInTheDocument();
    expect(readTotals).toHaveBeenCalledTimes(1);
    cleanup();

    // Last quarter's range is kept: its totals show, with the time they were read.
    show(crmSample({ totals: yesterday, period: 'last-quarter' }));
    expect(lines()[0]).toEqual(['Won in HubSpot', '4', '€800', '']);
    expect(status()).toHaveTextContent(/^totals of 27 Nov, 06:12$/);
  });

  it('shows a share above 100% as 100%, one below 1% as under 1%, and none when the CRM’s value is 0 (Ruling O)', () => {
    const won = { status: 'won' as const, closedOn: '2026-11-03' };
    const deals = [
      // More than HubSpot's own won value: Desk's deals ran ahead of the kept totals.
      deal('d_big', 'p_c', { ...won, value: 1500, crmId: 'c_big' }),
      deal('d_tiny', 'p_c', { ...won, value: 5, broughtBy: 'us', crmId: 'c_tiny' }),
      deal('d_open', 'p_c', { value: 300, crmId: 'c_open' }),
    ];
    const read = (open: number) => build({
      rows: [signed('c', 'Contoso')], crm: HUBSPOT,
      deals: { ...dealBook(deals), crm: totalsRows({ deals: 2, value: open, otherCurrency: 0 }, 0, { [QUARTER]: { deals: 4, value: 1000, otherCurrency: 0 } }) },
    });
    const { unmount } = show(read(2000));
    expect(lines()).toEqual([
      ['Won in HubSpot', '4', '€1,000', ''],
      ['Brought by partners', '1', '€1,500', '100%'],
      ['Brought by us, with a partner', '1', '€5', 'under 1%'],
      ['Not set yet', '0', '', ''],
      ['Open in HubSpot today', '2', '€2,000', ''],
      ['Brought by partners', '1', '€300', '15%'],
      ['Brought by us, with a partner', '0', '', '0%'],
      ['Not set yet', '0', '', ''],
    ]);
    // None left out: no line says so.
    expect(within(block()).queryByText(/left out/)).not.toBeInTheDocument();
    unmount();
    // HubSpot's open deals add up to 0: no value and no share beside them.
    show(read(0));
    expect(lines().slice(4)).toEqual([
      ['Open in HubSpot today', '2', '', ''],
      ['Brought by partners', '1', '€300', ''],
      ['Brought by us, with a partner', '0', '', ''],
      ['Not set yet', '0', '', ''],
    ]);
  });

  it('says the key was refused beside the kept totals, reads nothing and never asks to connect (Ruling R)', () => {
    // The command gives no refresh while the key is refused.
    const { readTotals } = show(crmSample({ crm: { refused: true, now: LATER } }));
    expect(status()).toHaveTextContent(COPY.CRM_KEY_REFUSED('HubSpot'));
    expect(within(block()).getByRole('link', { name: COPY.NAV_INTEGRATIONS })).toHaveAttribute('href', '/integrations#crm');
    expect(screen.queryByText(/totals of/)).not.toBeInTheDocument();
    expect(lines()).toHaveLength(8);
    expect(screen.queryByText(COPY.OVERVIEW_CRM_CONNECT)).not.toBeInTheDocument();
    expect(readTotals).not.toHaveBeenCalled();
    cleanup();
    // Nor would it read were it asked to.
    expect(show(owner(crmSample({ crm: { refused: true, now: LATER } }))).readTotals).not.toHaveBeenCalled();
    expect(status()).toHaveTextContent(COPY.CRM_KEY_REFUSED('HubSpot'));
  });
});
