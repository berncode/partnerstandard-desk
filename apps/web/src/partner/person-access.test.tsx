// @vitest-environment jsdom
import { OFFERED_ACCESS } from '@partner-desk/core';
import { person, sampleBook } from '@partner-desk/core/test-builders';
import { COPY, PARTNER_ACCESS_LABELS } from '@partner-desk/copy';
import type { PersonLinkView } from '@partner-desk/commands';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  partnerAccessRead: vi.fn(), partnerAccessSet: vi.fn(), partnerAccessSend: vi.fn(), partnerAccessCopy: vi.fn(), partnerAccessTurnOff: vi.fn(),
}));
vi.mock('@/app/(signed-in)/actions/partner-access', () => actions);
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }) }));

import { AccessProvider } from './access-context';
import { People } from './people';
import { PersonAccess } from './person-access';
import { usePartner, type PartnerContextValue } from './partner-context';
import { renderPartner } from './test-harness';

const lena = person({ id: 'e_lena01', accountId: 'a_abc123', name: 'Lena Ortiz', role: 'seller', email: 'lena.ortiz@example.com' });
const sponsor = person({ id: 'e_sara01', accountId: 'a_abc123', name: 'Sara Diaz', role: 'sponsor', email: 'sara.diaz@example.com' });
const ben = person({ id: 'e_benk01', accountId: 'a_abc123', name: 'Ben Kim', role: 'contact', email: null });
const link = (over: Partial<PersonLinkView> = {}): PersonLinkView => ({
  personId: 'e_lena01', linkId: 'pl_1', access: ['registerDeals'], state: 'active', opens: true, issuedAt: '2026-11-27T09:30:00.000Z', lastUsedAt: null, ...over,
});

function Panel({ who = lena, initial = null, mail = true, readOnly = false, changed, timeZone }: {
  who?: typeof lena; initial?: PersonLinkView | null; mail?: boolean; readOnly?: boolean; changed?: (link: PersonLinkView | null) => void; timeZone?: string;
}) {
  const [current, setCurrent] = useState(initial);
  return <PersonAccess person={who} link={current} mail={mail} readOnly={readOnly} timeZone={timeZone} onChanged={(next) => { setCurrent(next); changed?.(next); }} />;
}

beforeEach(() => {
  Object.values(actions).forEach((fn) => fn.mockReset());
  actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [], mailConfigured: true });
});

const registerBox = () => screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.registerDeals });
/** The labels of the ticked boxes, in the order on screen. */
const checked = () => screen.getAllByRole('checkbox').filter((box) => (box as HTMLInputElement).checked).map((box) => (box as HTMLInputElement).labels?.[0]?.textContent);

describe('PARTNER_ACCESS_LABELS', () => {
  it('has a label for every kind, in the spec’s words', () => {
    for (const kind of OFFERED_ACCESS) expect(PARTNER_ACCESS_LABELS[kind]).toBeTruthy();
    expect(PARTNER_ACCESS_LABELS).toEqual({
      registerDeals: 'Register deals', sharedDeals: 'See all shared deals', businessCase: 'Business case', reviewSummaries: 'Review summaries',
    });
  });
});

describe('People: the Access button', () => {
  it('is on a person with an email and not on one without', async () => {
    renderPartner(<AccessProvider><People /></AccessProvider>, sampleBook({ people: [lena, ben] }));
    expect(await screen.findByRole('button', { name: 'Access for Lena Ortiz' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Access for Ben Kim' })).toBeNull();
    expect(screen.getByText(COPY.ACCESS_NO_EMAIL)).toBeInTheDocument();
  });

  it('opens the panel of that person with the links read once, and shows the state of a live link', async () => {
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link()], mailConfigured: false });
    const user = userEvent.setup();
    renderPartner(<AccessProvider><People /></AccessProvider>, sampleBook({ people: [lena] }));
    await user.click(await screen.findByRole('button', { name: 'Access for Lena Ortiz' }));
    expect(screen.getByText(COPY.ACCESS_SENT_ON('27 Nov 2026'))).toBeInTheDocument();
    expect(screen.getByText(COPY.ACCESS_NO_MAIL)).toBeInTheDocument();
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1);
    expect(actions.partnerAccessRead).toHaveBeenCalledWith({ accountId: 'a_abc123' });
  });

  it('says so when the links cannot be read, and offers no Access button that could replace a link by mistake', async () => {
    actions.partnerAccessRead.mockResolvedValue({ ok: false, error: 'unavailable', message: 'x' });
    renderPartner(<AccessProvider><People /></AccessProvider>, sampleBook({ people: [lena] }));
    expect(await screen.findByText(COPY.ACCESS_LOAD_FAILED)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Access for Lena Ortiz' })).toBeNull();
  });
});

describe('People: the access is read again when what it depends on changed', () => {
  /** People whose page says whether its changes are saved yet, with the page's editor at hand. */
  const page: { settled: (value: boolean) => void; editor: PartnerContextValue | null } = { settled: () => {}, editor: null };
  function Saving() {
    const [settled, setSettled] = useState(true);
    const editor = usePartner();
    useEffect(() => {
      page.settled = setSettled;
      page.editor = editor;
    }, [editor]);
    return <AccessProvider settled={settled}><People /></AccessProvider>;
  }
  const openPanel = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('button', { name: 'Access for Lena Ortiz' }));
    return screen.getByRole('group', { name: 'Access for Lena Ortiz' });
  };

  it('after an email change has saved: the link the sweep turned off is no longer shown', async () => {
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link()], mailConfigured: true });
    const user = userEvent.setup();
    renderPartner(<Saving />, sampleBook({ people: [lena] }));
    const panel = await openPanel(user);
    expect(within(panel).getByText(COPY.ACCESS_SENT_ON('27 Nov 2026'))).toBeInTheDocument();
    // The change is on screen at once and saving.
    act(() => page.settled(false));
    await user.click(screen.getByRole('button', { name: 'Email: lena.ortiz@example.com' }));
    await user.clear(screen.getByRole('textbox', { name: 'Email' }));
    await user.keyboard('lena@litware.example{Enter}');
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [], mailConfigured: true });
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1);
    // Saved: read again, and the panel says what the server holds.
    act(() => page.settled(true));
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalledTimes(2));
    expect(await within(screen.getByRole('group', { name: 'Access for Lena Ortiz' })).findByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.ACCESS_TURN_OFF })).toBeNull();
  });

  it('hands the owner’s time zone to the panel', async () => {
    // 20:00 UTC on 27 Nov: 21:00 that day in Berlin, already 05:00 on 28 Nov in Tokyo.
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link({ issuedAt: '2026-11-27T20:00:00.000Z' })], mailConfigured: true });
    const user = userEvent.setup();
    renderPartner(<AccessProvider><People timeZone="Asia/Tokyo" /></AccessProvider>, sampleBook({ people: [lena] }));
    const panel = await openPanel(user);
    expect(within(panel).getByText(COPY.ACCESS_SENT_ON('28 Nov 2026'))).toBeInTheDocument();
  });

  it('only the case of the address changed: nothing to read again', async () => {
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link()], mailConfigured: true });
    const user = userEvent.setup();
    renderPartner(<Saving />, sampleBook({ people: [lena] }));
    await openPanel(user);
    await user.click(screen.getByRole('button', { name: 'Email: lena.ortiz@example.com' }));
    await user.clear(screen.getByRole('textbox', { name: 'Email' }));
    await user.keyboard('Lena.Ortiz@Example.com{Enter}');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(1);
  });

  it('after a removal and after the person comes back (Undo): read again each time it has saved', async () => {
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link()], mailConfigured: true });
    const user = userEvent.setup();
    renderPartner(<Saving />, sampleBook({ people: [lena] }));
    await openPanel(user);
    act(() => page.settled(false));
    await user.click(screen.getByRole('button', { name: 'Delete Lena Ortiz' }));
    act(() => page.settled(true));
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalledTimes(2));
    // Undo puts the row back; the sweep turned the link off on the removal's save.
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [], mailConfigured: true });
    act(() => page.settled(false));
    act(() => { page.editor!.dispatch({ kind: 'add', entity: 'person', values: { ...lena } } as never); });
    expect(actions.partnerAccessRead).toHaveBeenCalledTimes(2);
    act(() => page.settled(true));
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalledTimes(3));
    const panel = await openPanel(user);
    expect(await within(panel).findByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
  });
});

describe('PersonAccess: before a link', () => {
  it('starts a seller with Register deals only, sends nothing, and says No link yet', () => {
    render(<Panel />);
    expect(checked()).toEqual([PARTNER_ACCESS_LABELS.registerDeals]);
    expect(screen.getByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
    expect(screen.queryByText(COPY.ACCESS_REPLACES)).toBeNull();
    for (const fn of Object.values(actions)) expect(fn).not.toHaveBeenCalled();
  });

  it('starts a contact without a link with all four ticked, and a sponsor with the last two', () => {
    const { unmount } = render(<Panel who={ben} />);
    expect(screen.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).labels?.[0]?.textContent)).toEqual(Object.values(PARTNER_ACCESS_LABELS));
    expect(checked()).toEqual(Object.values(PARTNER_ACCESS_LABELS));
    unmount();
    render(<Panel who={sponsor} />);
    expect(checked()).toEqual([PARTNER_ACCESS_LABELS.businessCase, PARTNER_ACCESS_LABELS.reviewSummaries]);
  });

  it('shows the ticks a part 1 link holds, and nothing else, without a call to the server', () => {
    render(<Panel who={ben} initial={link({ personId: 'e_benk01', access: ['registerDeals'] })} />);
    expect(checked()).toEqual([PARTNER_ACCESS_LABELS.registerDeals]);
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    for (const fn of Object.values(actions)) expect(fn).not.toHaveBeenCalled();
  });

  it('says what each kind opens, and what stays when it is unticked, once', () => {
    render(<Panel />);
    for (const hint of [COPY.ACCESS_REGISTER_HINT, COPY.ACCESS_SHARED_DEALS_HINT, COPY.ACCESS_CASE_HINT, COPY.ACCESS_REVIEWS_HINT]) {
      expect(screen.getByText(hint)).toBeInTheDocument();
    }
    expect(screen.getAllByText(COPY.ACCESS_LINKS_STAY)).toHaveLength(1);
  });

  it('leaves nothing ticked when a sponsor unticks both, and Send link and Copy link ask for a tick without calling the server', async () => {
    const user = userEvent.setup();
    render(<Panel who={sponsor} />);
    await user.click(screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.businessCase }));
    await user.click(screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.reviewSummaries }));
    expect(checked()).toEqual([]);
    await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
    expect(screen.getByRole('alert')).toHaveTextContent(COPY.ACCESS_TICK_ONE);
    await user.click(screen.getByRole('button', { name: COPY.MAP_COPY_LINK }));
    expect(screen.getByRole('alert')).toHaveTextContent(COPY.ACCESS_TICK_ONE);
    expect(actions.partnerAccessSend).not.toHaveBeenCalled();
    expect(actions.partnerAccessCopy).not.toHaveBeenCalled();
    expect(actions.partnerAccessSet).not.toHaveBeenCalled();
  });
});

describe('PersonAccess: Send link and Copy link', () => {
  it('sends with the ticks on screen, says where it went, and then shows the note about a new link', async () => {
    actions.partnerAccessSend.mockResolvedValue({ ok: true, link: link(), message: COPY.MAP_LINK_SENT_TO('lena.ortiz@example.com') });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Panel changed={changed} />);
    await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
    expect(actions.partnerAccessSend).toHaveBeenCalledWith({ accountId: 'a_abc123', personId: 'e_lena01', access: ['registerDeals'] });
    expect(await screen.findByText('Link sent to lena.ortiz@example.com.')).toBeInTheDocument();
    expect(changed).toHaveBeenCalledWith(link());
    expect(screen.getByText(COPY.ACCESS_REPLACES)).toBeInTheDocument();
  });

  it('offers no Send link without email, says why, and keeps Copy link', () => {
    render(<Panel mail={false} />);
    expect(screen.queryByRole('button', { name: COPY.MAP_SEND_LINK })).toBeNull();
    expect(screen.getByText(COPY.ACCESS_NO_MAIL)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: COPY.MAP_COPY_LINK })).toBeInTheDocument();
  });

  it('a failed send says so, and the panel reads the link that was made', async () => {
    actions.partnerAccessSend.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.MAP_LINK_NOT_SENT });
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link()], mailConfigured: true });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Panel changed={changed} />);
    await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.MAP_LINK_NOT_SENT);
    await waitFor(() => expect(changed).toHaveBeenCalledWith(link()));
  });

  it('never names a link: Send link and Copy link carry the person and the ticks on screen only', async () => {
    actions.partnerAccessCopy.mockResolvedValue({ ok: true, link: link(), url: 'https://desk.example/p/t' });
    actions.partnerAccessSend.mockResolvedValue({ ok: true, link: link(), message: 'ok' });
    const user = userEvent.setup();
    const { unmount } = render(<Panel />);
    await user.click(screen.getByRole('button', { name: COPY.MAP_COPY_LINK }));
    expect(actions.partnerAccessCopy).toHaveBeenLastCalledWith({ accountId: 'a_abc123', personId: 'e_lena01', access: ['registerDeals'] });
    unmount();
    render(<Panel initial={link({ linkId: 'pl_seen' })} />);
    await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
    expect(actions.partnerAccessSend).toHaveBeenLastCalledWith({ accountId: 'a_abc123', personId: 'e_lena01', access: ['registerDeals'] });
    await user.click(screen.getByRole('button', { name: COPY.MAP_COPY_LINK }));
    expect(actions.partnerAccessCopy).toHaveBeenLastCalledWith({ accountId: 'a_abc123', personId: 'e_lena01', access: ['registerDeals'] });
  });

  it.each(['send', 'copy'] as const)('a live link shown with four ticks, three stored: after %s the panel shows the three from the answer', async (which) => {
    const three = ['registerDeals', 'businessCase', 'reviewSummaries'] as const;
    const stored = link({ personId: 'e_benk01', access: [...three] });
    actions.partnerAccessSend.mockResolvedValue({ ok: true, link: stored, message: 'ok' });
    actions.partnerAccessCopy.mockResolvedValue({ ok: true, link: stored, url: 'https://desk.example/p/t' });
    const user = userEvent.setup();
    render(<Panel who={ben} mail initial={link({ personId: 'e_benk01', access: [...OFFERED_ACCESS] })} />);
    expect(checked()).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: which === 'send' ? COPY.MAP_SEND_LINK : COPY.MAP_COPY_LINK }));
    await waitFor(() => expect(checked()).toEqual(three.map((kind) => PARTNER_ACCESS_LABELS[kind])));
  });

  it('shows the stored ticks when the server kept the link it had (a panel opened before the link existed)', async () => {
    actions.partnerAccessSend.mockResolvedValue({ ok: true, link: link({ personId: 'e_benk01', access: ['registerDeals'] }), message: 'ok' });
    const user = userEvent.setup();
    render(<Panel who={ben} />);
    expect(checked()).toHaveLength(4);
    await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
    await waitFor(() => expect(checked()).toEqual([PARTNER_ACCESS_LABELS.registerDeals]));
  });

  it('copies the address to the clipboard and keeps it nowhere on the page', async () => {
    actions.partnerAccessCopy.mockResolvedValue({ ok: true, link: link(), url: 'https://desk.example/p/secret-token' });
    const user = userEvent.setup();
    render(<Panel />);
    await user.click(screen.getByRole('button', { name: COPY.MAP_COPY_LINK }));
    expect(actions.partnerAccessCopy).toHaveBeenCalledWith({ accountId: 'a_abc123', personId: 'e_lena01', access: ['registerDeals'] });
    expect(await screen.findByText(COPY.ACCESS_COPIED)).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe('https://desk.example/p/secret-token');
    expect(document.body.innerHTML).not.toContain('secret-token');
  });

  it('shows the address to copy by hand only when the clipboard is blocked, and drops it on the next action', async () => {
    actions.partnerAccessCopy.mockResolvedValue({ ok: true, link: link(), url: 'https://desk.example/p/secret-token' });
    const user = userEvent.setup();
    render(<Panel />);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('blocked'));
    await user.click(screen.getByRole('button', { name: COPY.MAP_COPY_LINK }));
    expect(await screen.findByDisplayValue('https://desk.example/p/secret-token')).toBeInTheDocument();
    actions.partnerAccessSet.mockResolvedValue({ ok: true, link: link({ access: [] }) });
    await user.click(registerBox());
    expect(screen.queryByDisplayValue('https://desk.example/p/secret-token')).toBeNull();
  });
});

describe('PersonAccess: the ticks of a live link', () => {
  it('saves an untick at once with none left, and keeps both buttons', async () => {
    actions.partnerAccessSet.mockResolvedValue({ ok: true, link: link({ access: [] }) });
    const user = userEvent.setup();
    render(<Panel initial={link()} />);
    await user.click(registerBox());
    expect(actions.partnerAccessSet).toHaveBeenCalledWith({ accountId: 'a_abc123', personId: 'e_lena01', access: [] });
    await waitFor(() => expect(registerBox()).not.toBeChecked());
    expect(screen.getByRole('button', { name: COPY.MAP_SEND_LINK })).toBeEnabled();
    expect(screen.getByRole('button', { name: COPY.MAP_COPY_LINK })).toBeEnabled();
  });

  it('saves a tick of See all shared deals at once', async () => {
    actions.partnerAccessSet.mockResolvedValue({ ok: true, link: link({ access: ['registerDeals', 'sharedDeals'] }) });
    const user = userEvent.setup();
    render(<Panel initial={link()} />);
    await user.click(screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals }));
    expect(actions.partnerAccessSet).toHaveBeenCalledWith({ accountId: 'a_abc123', personId: 'e_lena01', access: ['registerDeals', 'sharedDeals'] });
    await waitFor(() => expect(screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals })).toBeChecked());
  });

  it('puts the tick back and says why when the server refuses', async () => {
    actions.partnerAccessSet.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    const user = userEvent.setup();
    render(<Panel initial={link()} />);
    await user.click(registerBox());
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.ACCESS_NO_LINK);
    expect(registerBox()).toBeChecked();
  });

  it('reads the access again after a refused Set, so a link the sweep turned off shows as none', async () => {
    actions.partnerAccessSet.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [], mailConfigured: true });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Panel initial={link()} changed={changed} />);
    await user.click(registerBox());
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.ACCESS_NO_LINK);
    await waitFor(() => expect(changed).toHaveBeenLastCalledWith(null));
    expect(actions.partnerAccessRead).toHaveBeenCalledWith({ accountId: 'a_abc123' });
    expect(screen.getByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: COPY.ACCESS_TURN_OFF })).toBeNull();
  });

  it('says the day a link was made and last used in the owner’s time zone, not in UTC', () => {
    // 23:30 UTC on 27 Nov is already 28 Nov in Berlin, the owner's zone; still 27 Nov in New York.
    const late = link({ issuedAt: '2026-11-27T23:30:00.000Z', lastUsedAt: '2026-11-27T23:45:00.000Z' });
    const { unmount } = render(<Panel initial={late} timeZone="Europe/Berlin" />);
    expect(screen.getByText(COPY.ACCESS_SENT_ON('28 Nov 2026'))).toBeInTheDocument();
    expect(screen.getByText(COPY.ACCESS_LAST_USED('28 Nov 2026'))).toBeInTheDocument();
    unmount();
    render(<Panel initial={late} timeZone="America/New_York" />);
    expect(screen.getByText(COPY.ACCESS_SENT_ON('27 Nov 2026'))).toBeInTheDocument();
  });

  it('without a zone given, uses the default one (Berlin), as every other day on screen does', () => {
    render(<Panel initial={link({ issuedAt: '2026-11-27T23:30:00.000Z' })} />);
    expect(screen.getByText(COPY.ACCESS_SENT_ON('28 Nov 2026'))).toBeInTheDocument();
  });

  it('says an unused link ended, and when a link was last used', () => {
    const { unmount } = render(<Panel initial={link({ state: 'expired' })} />);
    expect(screen.getByText(COPY.ACCESS_EXPIRED)).toBeInTheDocument();
    unmount();
    render(<Panel initial={link({ lastUsedAt: '2026-11-28T08:00:00.000Z' })} />);
    expect(screen.getByText(new RegExp(COPY.ACCESS_LAST_USED('28 Nov 2026')))).toBeInTheDocument();
  });
});

describe('PersonAccess: Turn off', () => {
  it('asks first, names what ends, then turns off and says No link yet', async () => {
    actions.partnerAccessTurnOff.mockResolvedValue({ ok: true, message: COPY.ACCESS_TURNED_OFF(1) });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Panel initial={link()} changed={changed} />);
    await user.click(screen.getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    const dialog = await screen.findByRole('dialog', { name: 'Turn off access for Lena Ortiz?' });
    expect(within(dialog).getByText(COPY.ACCESS_TURN_OFF_TEXT('Lena Ortiz'))).toBeInTheDocument();
    expect(actions.partnerAccessTurnOff).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    expect(actions.partnerAccessTurnOff).toHaveBeenCalledWith({ accountId: 'a_abc123', personId: 'e_lena01' });
    expect(await screen.findByText('Access turned off, and 1 plan link too.')).toBeInTheDocument();
    expect(changed).toHaveBeenLastCalledWith(null);
    expect(screen.getByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
  });

  it('puts focus on Send link once access is off, never on the page itself (its button is gone)', async () => {
    actions.partnerAccessTurnOff.mockResolvedValue({ ok: true, message: COPY.ACCESS_TURNED_OFF(0) });
    const user = userEvent.setup();
    render(<Panel initial={link()} />);
    await user.click(screen.getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    const dialog = await screen.findByRole('dialog', { name: 'Turn off access for Lena Ortiz?' });
    await user.click(within(dialog).getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    expect(await screen.findByText('Access turned off.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: COPY.MAP_SEND_LINK })).toHaveFocus());
  });

  it('without email set up, puts focus on Copy link once access is off', async () => {
    actions.partnerAccessTurnOff.mockResolvedValue({ ok: true, message: COPY.ACCESS_TURNED_OFF(0) });
    const user = userEvent.setup();
    render(<Panel initial={link()} mail={false} />);
    await user.click(screen.getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    expect(await screen.findByText('Access turned off.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: COPY.MAP_COPY_LINK })).toHaveFocus());
  });

  it('reads the access again after a failed Turn off, so a dead link is never shown as active', async () => {
    actions.partnerAccessTurnOff.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Read failed.' });
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [], mailConfigured: true });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Panel initial={link()} changed={changed} />);
    await user.click(screen.getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    expect(await screen.findByText('Read failed.')).toBeInTheDocument();
    await waitFor(() => expect(changed).toHaveBeenLastCalledWith(null));
    expect(actions.partnerAccessRead).toHaveBeenCalledWith({ accountId: 'a_abc123' });
    expect(screen.getByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
  });
});

describe('PersonAccess: a viewer', () => {
  it('sees the tick closed and the state, and no button that changes anything', () => {
    render(<Panel initial={link()} readOnly />);
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeDisabled();
    expect(screen.getByText(COPY.ACCESS_SENT_ON('27 Nov 2026'))).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('PersonAccess: when an action throws or the read-again fails', () => {
  it('Turn off that throws closes the dialog and shows what the read answers', async () => {
    actions.partnerAccessTurnOff.mockRejectedValue(new Error('timeout'));
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [], mailConfigured: true });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Panel initial={link()} changed={changed} />);
    await user.click(screen.getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(actions.partnerAccessRead).toHaveBeenCalledWith({ accountId: 'a_abc123' });
    await waitFor(() => expect(changed).toHaveBeenLastCalledWith(null));
    expect(screen.getByText(COPY.ACCESS_NO_LINK_YET)).toBeInTheDocument();
  });

  it('Send that throws reads the access again and shows the link the read answers', async () => {
    actions.partnerAccessSend.mockRejectedValue(new Error('timeout'));
    actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link()], mailConfigured: true });
    const changed = vi.fn();
    const user = userEvent.setup();
    render(<Panel changed={changed} />);
    await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
    await waitFor(() => expect(changed).toHaveBeenCalledWith(link()));
    expect(await screen.findByText(COPY.ACCESS_SENT_ON('27 Nov 2026'))).toBeInTheDocument();
  });

  describe('the read after Send link and Copy link shows the stored ticks, not the ones changed on screen', () => {
    /** Ben, no link shown yet: "See all shared deals" unticked on screen, while the server holds a link with Register deals only. */
    const changedThenFailed = async (click: string) => {
      actions.partnerAccessRead.mockResolvedValue({ ok: true, links: [link({ personId: 'e_benk01', access: ['registerDeals'] })], mailConfigured: true });
      const user = userEvent.setup();
      render(<Panel who={ben} />);
      await user.click(screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals }));
      expect(checked()).toHaveLength(3);
      await user.click(screen.getByRole('button', { name: click }));
      await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalled());
      await waitFor(() => expect(checked()).toEqual([PARTNER_ACCESS_LABELS.registerDeals]));
    };

    it('when the email could not be sent', async () => {
      actions.partnerAccessSend.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.MAP_LINK_NOT_SENT });
      await changedThenFailed(COPY.MAP_SEND_LINK);
      expect(screen.getByRole('alert')).toHaveTextContent(COPY.MAP_LINK_NOT_SENT);
    });

    it('when the Send was refused', async () => {
      actions.partnerAccessSend.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
      await changedThenFailed(COPY.MAP_SEND_LINK);
    });

    it('when the Copy was refused', async () => {
      actions.partnerAccessCopy.mockResolvedValue({ ok: false, error: 'not_found', message: COPY.ACCESS_NO_LINK });
      await changedThenFailed(COPY.MAP_COPY_LINK);
      expect(screen.getByRole('alert')).toHaveTextContent(COPY.ACCESS_NO_LINK);
    });

    it('when the Copy threw', async () => {
      actions.partnerAccessCopy.mockRejectedValue(new Error('timeout'));
      await changedThenFailed(COPY.MAP_COPY_LINK);
    });

    it('with no link found, the ticks changed on screen stay', async () => {
      actions.partnerAccessSend.mockResolvedValue({ ok: false, error: 'unavailable', message: 'x' });
      const user = userEvent.setup();
      render(<Panel who={ben} />);
      await user.click(screen.getByRole('checkbox', { name: PARTNER_ACCESS_LABELS.sharedDeals }));
      await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
      await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalled());
      expect(checked()).toHaveLength(3);
    });
  });

  it('keeps the reason of a failed Send when the read-again fails too', async () => {
    actions.partnerAccessSend.mockResolvedValue({ ok: false, error: 'unavailable', message: COPY.MAP_LINK_NOT_SENT });
    actions.partnerAccessRead.mockRejectedValue(new Error('down'));
    const user = userEvent.setup();
    render(<Panel />);
    await user.click(screen.getByRole('button', { name: COPY.MAP_SEND_LINK }));
    expect(await screen.findByRole('alert')).toHaveTextContent(COPY.MAP_LINK_NOT_SENT);
    await waitFor(() => expect(actions.partnerAccessRead).toHaveBeenCalled());
    expect(screen.getByRole('alert')).toHaveTextContent(COPY.MAP_LINK_NOT_SENT);
  });

  it('keeps the reason of a failed Turn off when the read-again fails too, and closes the dialog', async () => {
    actions.partnerAccessTurnOff.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Read failed.' });
    actions.partnerAccessRead.mockRejectedValue(new Error('down'));
    const user = userEvent.setup();
    render(<Panel initial={link()} />);
    await user.click(screen.getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: COPY.ACCESS_TURN_OFF }));
    expect(await screen.findByText('Read failed.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(COPY.SOMETHING_WRONG)).toBeNull();
  });
});

