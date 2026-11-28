// @vitest-environment jsdom
// The partner page's one read of its people's personal links, shared by People and Deals we work on together: a tick
// saved in People's panel changes the Deals line at once, without another read; and the read waits for the page's
// saves, as People's did.
import { aPartner, person, sampleBook } from '@partner-desk/core/test-builders';
import { COPY, PARTNER_ACCESS_LABELS } from '@partner-desk/copy';
import type { PersonLinkView } from '@partner-desk/commands';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  partnerAccessRead: vi.fn(), partnerAccessSet: vi.fn(), partnerAccessSend: vi.fn(), partnerAccessCopy: vi.fn(), partnerAccessTurnOff: vi.fn(),
}));
vi.mock('@/app/(signed-in)/actions/partner-access', () => actions);
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() }) }));

const { AccessProvider } = await import('./access-context');
const { DealsArea } = await import('./deals-area');
const { People } = await import('./people');
const { usePartner } = await import('./partner-context');
const { renderPartner } = await import('./test-harness');
type PartnerContextValue = ReturnType<typeof usePartner>;

const ben = person({ id: 'e_benk01', accountId: 'a_abc123', name: 'Ben Kim', role: 'contact', email: 'ben.kim@example.com' });
const book = sampleBook({ partners: [aPartner({ signedDate: '2026-09-15', stage: 'onboarding', step: null })], people: [ben] });
const link = (over: Partial<PersonLinkView> = {}): PersonLinkView => ({
  personId: 'e_benk01', linkId: 'pl_ben1', access: ['registerDeals'], state: 'active', opens: true, issuedAt: '2026-11-27T09:30:00.000Z',
  lastUsedAt: null, ...over,
});
const deals = {
  load: vi.fn(async () => ({ ok: true as const, deals: [], currency: 'EUR' as const, registrations: [] })),
  add: vi.fn(), change: vi.fn(), remove: vi.fn(), importDeals: vi.fn(), recreate: vi.fn(), extend: vi.fn(), setFlow: vi.fn(),
};
const Deals = () => <DealsArea {...deals} />;
const dealsRegion = () => screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
const SEEN = COPY.DEALS_SEEN_BY(['Ben Kim']);

beforeEach(() => {
  Object.values(actions).forEach((fn) => fn.mockReset());
  actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link()], mailConfigured: true });
});

describe('AccessProvider', () => {
  it('a tick saved in People’s panel changes the Deals line, without another read', async () => {
    actions.partnerAccessSet.mockResolvedValue({ ok: true, link: link({ access: ['registerDeals', 'sharedDeals'] }) });
    const user = userEvent.setup();
    renderPartner(<AccessProvider><People /><Deals /></AccessProvider>, book);
    const region = await dealsRegion();
    await user.click(await screen.findByRole('button', { name: 'Access for Ben Kim' }));
    expect(within(region).queryByText(SEEN)).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals }));
    expect(await within(region).findByText(SEEN)).toBeInTheDocument();
    expect(actions.partnerAccessSet).toHaveBeenCalledWith({ accountId: 'a_abc123', personId: 'e_benk01', access: ['registerDeals', 'sharedDeals'] });
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1);
  });

  it('Turn off in People takes the person off the Deals line at once', async () => {
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link({ access: ['sharedDeals'] })], mailConfigured: true });
    actions.partnerAccessTurnOff.mockResolvedValue({ ok: true, turnedOff: true, planLinks: 0, message: COPY.ACCESS_TURNED_OFF(0) });
    const user = userEvent.setup();
    renderPartner(<AccessProvider><People /><Deals /></AccessProvider>, book);
    const region = await dealsRegion();
    expect(await within(region).findByText(SEEN)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Access for Ben Kim' }));
    await user.click(screen.getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    await waitFor(() => expect(within(region).queryByText(SEEN)).toBeNull());
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1);
  });

  it('while the page still saves, a changed address starts no new read; once saved, one', async () => {
    const page: { settled: (value: boolean) => void; editor: PartnerContextValue | null } = { settled: () => {}, editor: null };
    function Saving() {
      const [settled, setSettled] = useState(true);
      const editor = usePartner();
      useEffect(() => {
        page.settled = setSettled;
        page.editor = editor;
      }, [editor]);
      return <AccessProvider settled={settled}><People /><Deals /></AccessProvider>;
    }
    renderPartner(<Saving />, book);
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1));
    act(() => page.settled(false));
    act(() => { page.editor!.dispatch({ kind: 'update', entity: 'person', id: 'e_benk01', patch: { email: 'ben@litware.example' } }); });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1);
    act(() => page.settled(true));
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalledTimes(2));
  });

  it('an address changed before the first read answered starts no read while the page still saves; once saved, the link shows as it is then', async () => {
    // The page opened, and the address was changed before its first read came back (seen in the partner access e2e).
    // Until the save lands the server still holds the old address's link; once it has, the sweep has turned it off.
    let first!: (out: unknown) => void;
    let swept = false;
    actions.partnerAccessRead
      .mockImplementationOnce(() => new Promise((resolve) => { first = resolve; }))
      .mockImplementation(async () => ({ ok: true, links: swept ? [] : [link()], mailConfigured: true }));
    const page: { settled: (value: boolean) => void; editor: PartnerContextValue | null } = { settled: () => {}, editor: null };
    function Saving() {
      const [settled, setSettled] = useState(true);
      const editor = usePartner();
      useEffect(() => {
        page.settled = setSettled;
        page.editor = editor;
      }, [editor]);
      return <AccessProvider settled={settled}><People /><Deals /></AccessProvider>;
    }
    const user = userEvent.setup();
    renderPartner(<Saving />, book);
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1));
    act(() => {
      page.settled(false);
      page.editor!.dispatch({ kind: 'update', entity: 'person', id: 'e_benk01', patch: { email: 'ben@litware.example' } });
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    // A read now would come before the server turned the old address's link off, and would be kept as the new one's.
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1);
    // The first read answers late, with the link as it was: it is the old address's, and is not shown.
    await act(async () => first({ ok: true, links: [link()], mailConfigured: true }));
    // Nothing is shown yet: the panel is still loading, so no Access button and no live link.
    expect(screen.queryByRole('button', { name: 'Access for Ben Kim' })).toBeNull();
    expect(screen.queryByRole('button', { name: COPY.ACCESS_TURN_OFF })).toBeNull();
    swept = true;
    act(() => page.settled(true));
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalledTimes(2));
    await user.click(await screen.findByRole('button', { name: 'Access for Ben Kim' }));
    expect(await screen.findByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.ACCESS_TURN_OFF })).toBeNull();
  });
});
