// @vitest-environment jsdom
// The whole partner page with its real editor: only the server actions are mocked.
import {
  applyPartnerChange, applyPartnerChanges, deleteSectionChanges, type PartnerBook, type PartnerChange, type ProposalHead, type ProposalItem,
} from '@partner-desk/core';
import { aPartner, EARLIER, person, proposalItem, sampleBook } from '@partner-desk/core/test-builders';
import { COPY } from '@partner-desk/copy';
import { PARTNER_TYPE_LABELS } from '@partner-desk/method';
import { screen, render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const actions = vi.hoisted(() => ({
  partnerChange: vi.fn(), partnerImport: vi.fn(), partnerRemoveType: vi.fn(), marketRead: vi.fn(), proposalAccept: vi.fn(), proposalReject: vi.fn(),
  dealsRead: vi.fn(), crmReadNow: vi.fn(), dealsRecreate: vi.fn(), dealAdd: vi.fn(), dealChange: vi.fn(), dealRemove: vi.fn(), caseList: vi.fn(), caseRows: vi.fn(), caseCreate: vi.fn(), mapList: vi.fn(), mapArea: vi.fn(), mapStart: vi.fn(), reviewArea: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
/** The address's query: a test sets it to open the page as that address would. */
const address = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => address.params,
}));
const sonner = vi.hoisted(() => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('sonner', () => sonner);
vi.mock('@/app/(signed-in)/actions/partners', () => ({
  partnerChange: actions.partnerChange, partnerImport: actions.partnerImport, partnerRemoveType: actions.partnerRemoveType,
}));
vi.mock('@/app/(signed-in)/actions/proposals', () => ({ proposalAccept: actions.proposalAccept, proposalReject: actions.proposalReject }));
vi.mock('@/app/(signed-in)/actions/markets', () => ({
  marketRead: actions.marketRead, marketChange: vi.fn(), marketExclusionsImport: vi.fn(),
}));
vi.mock('@/app/(signed-in)/actions/cases', () => ({ caseList: actions.caseList, caseRows: actions.caseRows, caseCreate: actions.caseCreate }));
vi.mock('@/app/(signed-in)/actions/deals', () => ({
  dealsRead: actions.dealsRead, crmReadNow: actions.crmReadNow, dealsRecreate: actions.dealsRecreate, dealAdd: actions.dealAdd, dealChange: actions.dealChange, dealRemove: actions.dealRemove,
}));
vi.mock('@/app/(signed-in)/actions/maps', () => ({ mapList: actions.mapList, mapArea: actions.mapArea, mapStart: actions.mapStart }));
const accessRead = vi.hoisted(() => vi.fn());
vi.mock('@/app/(signed-in)/actions/partner-access', () => ({ partnerAccessRead: accessRead }));
vi.mock('@/app/(signed-in)/actions/reviews', () => ({ reviewArea: actions.reviewArea }));
vi.mock('@/app/sign-in/actions', () => ({ continueWithGoogle: vi.fn() }));

import { PartnerPage } from './partner-page';
import { PARTNER_TAB_LABELS } from './partner-model';

const none = { customerBase: null, credibility: null, capability: null, commitment: null };
const initial = { value: sampleBook({ partners: [aPartner({ desk: none })], people: [], calls: [], qualifications: [], marketLinks: [] }), issues: [] };

beforeEach(() => {
  vi.clearAllMocks();
  address.params = new URLSearchParams();
  actions.caseList.mockResolvedValue({ ok: true, cases: [] });
  actions.caseRows.mockResolvedValue({ ok: true, rows: [] });
  actions.mapList.mockResolvedValue({ ok: true, maps: [] });
  actions.dealsRead.mockResolvedValue({ ok: true, deals: [] });
  actions.mapArea.mockResolvedValue({ ok: true, state: { kind: 'none' } });
  actions.reviewArea.mockResolvedValue({ ok: true, state: { kind: 'none' } });
  accessRead.mockResolvedValue({ ok: true, links: [], mailConfigured: false });
});

describe('the partner page when Google needs reconnecting', () => {
  it('shows the Reconnect banner, rolls the change back and turns the page read-only', async () => {
    actions.partnerChange.mockResolvedValue({ ok: false, error: 'auth', message: COPY.AUTH_MESSAGE });
    const user = userEvent.setup();
    render(<PartnerPage initial={initial} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="google" />);
    expect(screen.getByRole('button', { name: 'Log a call' })).toBeEnabled();
    const credibility = () => within(screen.getAllByRole('group', { name: 'Credibility' })[0]!).getByRole('button', { name: /^2:/ });
    await user.click(credibility());
    expect(actions.partnerChange).toHaveBeenCalledTimes(1);

    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Reconnect Google to keep working.');
    expect(banner).toHaveTextContent('Your last change wasn’t saved.');
    expect(within(banner).getByRole('button', { name: 'Reconnect Google' })).toBeInTheDocument();
    // The score went back, and nothing on the page can be changed.
    await waitFor(() => expect(credibility()).toHaveAttribute('aria-pressed', 'false'));
    expect(credibility()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Log a call' })).toBeNull();
  });
});

/** The server: the change applied to the book it holds now, as changePartner would. */
function serverFor(start: PartnerBook) {
  let book = start;
  const stamp = () => ({ now: '2026-10-30T10:00:00.000Z', actor: 'Anna' });
  actions.partnerChange.mockImplementation(async (change: PartnerChange) => {
    const out = applyPartnerChange(book, change, stamp());
    if (!out.ok) return { ok: false, error: out.error, message: out.message };
    book = out.value;
    return { ok: true, snapshot: { value: book, issues: [] }, entityId: out.entityId };
  });
  actions.partnerRemoveType.mockImplementation(async ({ partnerId, expected }: { partnerId: string; expected: string[] }) => {
    // As the command: only what the screen showed going, else a conflict.
    const changes = deleteSectionChanges(book, partnerId);
    if (JSON.stringify(changes.map((c) => ('id' in c ? c.id : '')).sort()) !== JSON.stringify([...expected].sort())) {
      return { ok: false, error: 'conflict', message: COPY.SAVE_CONFLICT };
    }
    const out = applyPartnerChanges(book, changes, stamp());
    if (!out.ok) return { ok: false, error: out.error, message: out.message };
    book = out.value;
    return { ok: true, snapshot: { value: book, issues: [] }, entityIds: out.entityIds };
  });
  return { book: () => book };
}

/** The Undo button of the last undo toast. */
function clickUndo() {
  const call = [...sonner.toast.mock.calls].reverse().find(([, options]) => (options as { action?: { label: string } })?.action?.label === COPY.UNDO);
  if (!call) throw new Error('no undo toast');
  (call[1] as { action: { onClick: () => void } }).action.onClick();
}

describe('removing a partner type', () => {
  const lastOnly = sampleBook({ partners: [aPartner({ desk: none })], people: [person()], calls: [], qualifications: [], marketLinks: [] });

  it('asks first, saying the company and its contacts go too, then sends one batch; Undo brings back the company, the contact and the type', async () => {
    const server = serverFor(lastOnly);
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).toHaveTextContent(COPY.REMOVE_LAST_TYPE_TEXT('Acme GmbH'));
    expect(actions.caseList).toHaveBeenCalledWith({ partnerId: 'p_abc123' });
    expect(actions.partnerRemoveType).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(server.book().accounts).toEqual([]));
    expect(actions.partnerRemoveType).toHaveBeenCalledTimes(1);
    expect(actions.partnerRemoveType).toHaveBeenCalledWith({ partnerId: 'p_abc123', expected: ['p_abc123', 'e_abc123', 'a_abc123'] });
    expect(actions.partnerChange).not.toHaveBeenCalled();
    expect(server.book()).toMatchObject({ accounts: [], partners: [], people: [] });
    expect(await screen.findByText(COPY.PARTNER_GONE)).toBeInTheDocument();

    clickUndo();
    await waitFor(() => expect(server.book().partners).toHaveLength(1));
    const sent = actions.partnerChange.mock.calls.map(([change]) => change as PartnerChange);
    expect(sent.map((c) => (c.kind === 'add' ? c.entity : c.kind))).toEqual(['account', 'person', 'partner']);
    expect(server.book().accounts).toMatchObject([{ id: 'a_abc123', company: 'Acme GmbH' }]);
    expect(server.book().people).toMatchObject([{ id: 'e_abc123', accountId: 'a_abc123' }]);
    expect(server.book().partners).toMatchObject([{ id: 'p_abc123', accountId: 'a_abc123', partnerType: 'reseller' }]);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Acme GmbH');
  });

  it('removes nothing when the file has a contact the page didn’t show, and keeps the company on screen', async () => {
    const server = serverFor({ ...lastOnly, people: [...lastOnly.people, person({ id: 'e_new', name: 'Max Neu' })] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(actions.partnerRemoveType).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(server.book().people).toHaveLength(2);
    expect(server.book().accounts).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Acme GmbH');
    expect(sonner.toast).toHaveBeenCalledWith(COPY.SAVE_CONFLICT, expect.anything());
  });

  it('keeps the company when it has another type, and sends one batch however often Remove is pressed', async () => {
    const two = { ...lastOnly, partners: [...lastOnly.partners, aPartner({ id: 'p_tech', partnerType: 'technology', desk: none })] };
    let release: () => void = () => {};
    const server = serverFor(two);
    const answer = actions.partnerRemoveType.getMockImplementation()!;
    actions.partnerRemoveType.mockImplementation((input: { partnerId: string; expected: string[] }) => new Promise((resolve) => { release = () => resolve(answer(input)); }));
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: two, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).toHaveTextContent(COPY.REMOVE_TYPE_TEXT('Acme GmbH'));
    const confirm = within(dialog).getByRole('button', { name: 'Remove' });
    await user.click(confirm);
    await user.click(confirm).catch(() => {});
    release();
    await waitFor(() => expect(server.book().partners.map((p) => p.id)).toEqual(['p_tech']));
    expect(actions.partnerRemoveType).toHaveBeenCalledTimes(1);
    expect(server.book().accounts).toHaveLength(1);
    expect(server.book().people).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Acme GmbH');
    expect(screen.getByRole('tab', { name: 'Technology Partner' })).toHaveAttribute('aria-selected', 'true');
  });

  it('with business cases says how many and that closing keeps everything, then sends the choice, with no undo', async () => {
    const two = { ...lastOnly, partners: [...lastOnly.partners, aPartner({ id: 'p_tech', partnerType: 'technology', desk: none })] };
    const server = serverFor(two);
    actions.caseList.mockResolvedValue({ ok: true, cases: [{ caseId: 'case_1' }, { caseId: 'case_2' }] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: two, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).toHaveTextContent('Acme GmbH has 2 business cases as a reseller.');
    expect(dialog).toHaveTextContent(COPY.CLOSE_KEEPS_EVERYTHING);
    expect(dialog).toHaveTextContent('What happens to the cases?');
    expect(within(dialog).queryByRole('button', { name: 'Remove' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Move the files to the Drive trash' }));
    await waitFor(() => expect(server.book().partners.map((p) => p.id)).toEqual(['p_tech']));
    expect(actions.partnerRemoveType).toHaveBeenCalledWith({ partnerId: 'p_abc123', expected: ['p_abc123'], items: 'trash' });
    // The cases don't come back with an undo, so none is offered.
    expect(sonner.toast).toHaveBeenCalledWith(COPY.PARTNER_TYPE_REMOVED);
    expect(sonner.toast.mock.calls.some(([, options]) => (options as { action?: unknown } | undefined)?.action)).toBe(false);
  });

  it('keeps the files of the company’s last partner type when asked, saying the company goes too', async () => {
    const server = serverFor(lastOnly);
    actions.caseList.mockResolvedValue({ ok: true, cases: [{ caseId: 'case_1' }] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).toHaveTextContent(COPY.REMOVE_LAST_TYPE_CASES_TEXT('Acme GmbH'));
    expect(dialog).toHaveTextContent('Acme GmbH has 1 business case as a reseller.');
    await user.click(within(dialog).getByRole('button', { name: 'Keep the file in Drive' }));
    await waitFor(() => expect(server.book().accounts).toEqual([]));
    expect(actions.partnerRemoveType).toHaveBeenCalledWith({ partnerId: 'p_abc123', expected: ['p_abc123', 'e_abc123', 'a_abc123'], items: 'keep' });
  });

  it('with a MAP names it with the cases, and sends the choice for both', async () => {
    const server = serverFor(lastOnly);
    actions.caseList.mockResolvedValue({ ok: true, cases: [{ caseId: 'case_1' }] });
    actions.mapList.mockResolvedValue({ ok: true, maps: [{ mapId: 'map_aaaaaaaaaa' }] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(actions.mapList).toHaveBeenCalledWith({ partnerId: 'p_abc123' });
    expect(dialog).toHaveTextContent('Acme GmbH has 1 business case and a MAP as a reseller.');
    expect(dialog).toHaveTextContent('What happens to the case and the MAP?');
    expect(dialog).toHaveTextContent('Either way, their links stop working.');
    await user.click(within(dialog).getByRole('button', { name: 'Move the files to the Drive trash' }));
    await waitFor(() => expect(server.book().accounts).toEqual([]));
    expect(actions.partnerRemoveType).toHaveBeenCalledWith({ partnerId: 'p_abc123', expected: ['p_abc123', 'e_abc123', 'a_abc123'], items: 'trash' });
  });

  it('with only a MAP asks about the MAP', async () => {
    serverFor(lastOnly);
    actions.mapList.mockResolvedValue({ ok: true, maps: [{ mapId: 'map_aaaaaaaaaa' }] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).toHaveTextContent('Acme GmbH has a MAP as a reseller.');
    expect(dialog).toHaveTextContent('What happens to the MAP?');
    expect(within(dialog).getByRole('button', { name: 'Move the file to the Drive trash' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep the file in Drive' })).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Either way, its links stop working.');
  });

  it('with only deals names them in the plain dialog, says they go with it, and offers no undo', async () => {
    const two = { ...lastOnly, partners: [...lastOnly.partners, aPartner({ id: 'p_tech', partnerType: 'technology', desk: none })] };
    const server = serverFor(two);
    actions.dealsRead.mockResolvedValue({ ok: true, deals: [{ id: 'd_aaaaaa' }, { id: 'd_bbbbbb' }] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: two, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(actions.dealsRead).toHaveBeenCalledWith({ partnerId: 'p_abc123' });
    expect(dialog).toHaveTextContent('Acme GmbH has 2 deals as a reseller.');
    expect(dialog).toHaveTextContent(COPY.DEALS_REMOVED_WITH_TYPE(2));
    expect(dialog).toHaveTextContent(COPY.REMOVE_TYPE_TEXT('Acme GmbH'));
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(server.book().partners.map((p) => p.id)).toEqual(['p_tech']));
    expect(actions.partnerRemoveType).toHaveBeenCalledWith({ partnerId: 'p_abc123', expected: ['p_abc123'] });
    // The deals don't come back with an undo, so none is offered.
    expect(sonner.toast).toHaveBeenCalledWith(COPY.PARTNER_TYPE_REMOVED);
    expect(sonner.toast.mock.calls.some(([, options]) => (options as { action?: unknown } | undefined)?.action)).toBe(false);
  });

  it('with one deal on the company’s last type says so without an undo promise', async () => {
    serverFor(lastOnly);
    actions.dealsRead.mockResolvedValue({ ok: true, deals: [{ id: 'd_aaaaaa' }] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).toHaveTextContent('Acme GmbH has 1 deal as a reseller.');
    expect(dialog).toHaveTextContent(COPY.REMOVE_LAST_TYPE_CASES_TEXT('Acme GmbH'));
    expect(dialog).not.toHaveTextContent('undo');
  });

  it('with cases, a MAP and deals names all three, and the choice is still about the files', async () => {
    const server = serverFor(lastOnly);
    actions.caseList.mockResolvedValue({ ok: true, cases: [{ caseId: 'case_1' }] });
    actions.mapList.mockResolvedValue({ ok: true, maps: [{ mapId: 'map_aaaaaaaaaa' }] });
    actions.dealsRead.mockResolvedValue({ ok: true, deals: [{ id: 'd_aaaaaa' }, { id: 'd_bbbbbb' }, { id: 'd_cccccc' }] });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).toHaveTextContent('Acme GmbH has 1 business case, a MAP and 3 deals as a reseller.');
    expect(dialog).toHaveTextContent('What happens to the case and the MAP?');
    await user.click(within(dialog).getByRole('button', { name: 'Move the files to the Drive trash' }));
    await waitFor(() => expect(server.book().accounts).toEqual([]));
    expect(actions.partnerRemoveType).toHaveBeenCalledWith({ partnerId: 'p_abc123', expected: ['p_abc123', 'e_abc123', 'a_abc123'], items: 'trash' });
  });

  it('says why and opens nothing when the deals can’t be counted', async () => {
    serverFor(lastOnly);
    actions.dealsRead.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Not now.' });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    await waitFor(() => expect(sonner.toast.error).toHaveBeenCalledWith('Not now.'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.partnerRemoveType).not.toHaveBeenCalled();
  });

  it('a Deals file that is gone counts as no deals, and the partner type can be removed', async () => {
    const two = { ...lastOnly, partners: [...lastOnly.partners, aPartner({ id: 'p_tech', partnerType: 'technology', desk: none })] };
    const server = serverFor(two);
    actions.dealsRead.mockResolvedValue({ ok: false, error: 'file_not_found', message: 'The Deals file is gone.' });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: two, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remove Acme GmbH as a reseller?' });
    expect(dialog).not.toHaveTextContent('deal');
    expect(sonner.toast.error).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(server.book().partners.map((p) => p.id)).toEqual(['p_tech']));
  });

  it('says why and opens nothing when the cases can’t be counted', async () => {
    serverFor(lastOnly);
    actions.caseList.mockResolvedValue({ ok: false, error: 'unavailable', message: 'Not now.' });
    const user = userEvent.setup();
    render(<PartnerPage initial={{ value: lastOnly, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    await user.click(screen.getByRole('button', { name: 'Remove Reseller' }));
    await waitFor(() => expect(sonner.toast.error).toHaveBeenCalledWith('Not now.'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.partnerRemoveType).not.toHaveBeenCalled();
  });
});

describe('proposals on the partner page', () => {
  const PROPOSED = '2026-10-27T09:00:00.000Z';
  const head = (over: Partial<ProposalHead> = {}): ProposalHead => ({
    id: 'prp_abc123', kind: 'stage', status: 'waiting', createdAt: PROPOSED, answeredAt: null, expiresAt: '2026-11-26T09:00:00.000Z',
    agentName: 'Claude', makerOn: true, ...over,
  });
  const item = (over: Partial<ProposalItem>) => proposalItem({
    kind: 'stage', what: 'step', proposedOn: PROPOSED, expiresOn: '2026-11-26T09:00:00.000Z', targetUpdated: EARLIER, ...over,
  });
  const bookWith = (partner: Parameters<typeof aPartner>[0], items: ProposalItem[]) =>
    sampleBook({ partners: [aPartner({ desk: none, updatedAt: EARLIER, ...partner })], people: [], calls: [], qualifications: [], marketLinks: [], proposalItems: items });
  /** The page with the open partner type's proposals, read with the page; NOW is the server's time when it was read. */
  const page = (book: PartnerBook, heads: ProposalHead[], storage: 'google' | 'memory' = 'memory') => render(
    <PartnerPage initial={{ value: book, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna"
      today="2026-10-28" storage={storage} proposals={heads} timeZone="Europe/Berlin" now="2026-10-28T10:00:00.000Z" />,
  );
  const card = () => screen.getByRole('region', { name: 'Desk Agent proposes' });
  /** The server's answer to an accept: the book with the proposal's rows answered, as acceptProposal writes it. */
  const accepted = (book: PartnerBook, patch: Partial<PartnerBook['partners'][number]> = {}) => ({
    ok: true, status: 'accepted', entityIds: [],
    snapshot: { value: { ...book, partners: book.partners.map((p) => ({ ...p, ...patch })), proposalItems: book.proposalItems.map((i) => ({ ...i, status: 'accepted', answeredOn: '2026-10-28T10:00:00.000Z' })) }, issues: [] },
  });

  it('a step proposal into Qualification without a hypothesis that holds shows the stepper’s advice; Cancel changes nothing', async () => {
    const book = bookWith({ step: 'discovery_call' }, [item({ proposed: 'Qualification', evidence: 'The call went well' })]);
    const user = userEvent.setup();
    page(book, [head()]);
    expect(card()).toHaveTextContent('Qualification');
    expect(card()).toHaveTextContent('The call went well');
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    const advice = screen.getByRole('alert');
    expect(advice).toHaveTextContent(COPY.HYPOTHESIS_FIRST);
    await user.click(within(advice).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(actions.proposalAccept).not.toHaveBeenCalled();
    expect(actions.partnerChange).not.toHaveBeenCalled();
    expect(within(card()).getByRole('button', { name: 'Accept' })).toBeEnabled();
    expect(within(screen.getByRole('group', { name: 'Recruitment step' })).getByRole('button', { name: 'Discovery call' })).toHaveAttribute('aria-current', 'step');

    // Go ahead anyway accepts it, with the updatedAt the card showed.
    actions.proposalAccept.mockResolvedValue(accepted(book, { step: 'qualification' }));
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Go ahead anyway' }));
    await waitFor(() => expect(actions.proposalAccept).toHaveBeenCalledWith({ proposalId: 'prp_abc123', expectedUpdatedAt: EARLIER }));
    expect(await within(card()).findByText('Accepted')).toBeInTheDocument();
  });

  it('a step proposal without advice accepts in one click', async () => {
    const book = bookWith({ step: 'researched' }, [item({ proposed: 'Discovery call' })]);
    actions.proposalAccept.mockResolvedValue(accepted(book, { step: 'discovery_call' }));
    const user = userEvent.setup();
    page(book, [head()]);
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    expect(screen.queryByRole('alert')).toBeNull();
    // On screen at once: the step moved and the card is one line.
    expect(within(screen.getByRole('group', { name: 'Recruitment step' })).getByRole('button', { name: 'Discovery call' })).toHaveAttribute('aria-current', 'step');
    expect(card()).toHaveTextContent('Accepted');
    await waitFor(() => expect(actions.proposalAccept).toHaveBeenCalledTimes(1));
    expect(actions.proposalAccept).toHaveBeenCalledWith({ proposalId: 'prp_abc123', expectedUpdatedAt: EARLIER });
    expect(actions.partnerChange).not.toHaveBeenCalled();
  });

  it('a signed proposal opens the sign dialog with the date filled in and the MAP question asked', async () => {
    actions.mapArea.mockResolvedValue({ ok: true, state: { kind: 'unread', mapId: 'map_aaaaaaaaaa', displayName: 'Acme GmbH as reseller', plannedStart: '2026-10-01', today: '2026-10-28', health: null, nextMilestone: null, message: 'Not now.', deletable: false } });
    const book = bookWith({ step: 'map', mapFilled: true }, [item({ kind: 'signed', what: 'signedDate', proposed: '2026-10-11', evidence: 'Signed on Friday' })]);
    actions.proposalAccept.mockResolvedValue({ ...accepted(book, { stage: 'onboarding', step: null, signedDate: '2026-10-11' }), mapDates: { moved: true, days: 10 } });
    const user = userEvent.setup();
    page(book, [head({ kind: 'signed' })]);
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark Acme GmbH signed' });
    expect(within(dialog).getByLabelText('Date signed')).toHaveValue('2026-10-11');
    const box = await within(dialog).findByRole('checkbox', {
      name: 'Move the dates of the MAP’s open activities and milestones by 10 days so the agreed schedule keeps its timing',
    });
    expect(box).toBeChecked();
    expect(actions.proposalAccept).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Mark signed' }));
    await waitFor(() => expect(actions.proposalAccept).toHaveBeenCalledWith({
      proposalId: 'prp_abc123', expectedUpdatedAt: EARLIER, signedDate: '2026-10-11', shiftMapDates: true,
    }));
    expect(actions.partnerChange).not.toHaveBeenCalled();
    expect(sonner.toast.error).not.toHaveBeenCalled();
  });

  it('a signed proposal with a program picked in the dialog: the accept first, then the program the partner joins', async () => {
    const book = bookWith({ step: 'map', mapFilled: true }, [item({ kind: 'signed', what: 'signedDate', proposed: '2026-10-20', evidence: 'Signed' })]);
    const signedBook = accepted(book, { stage: 'onboarding', step: null, signedDate: '2026-10-20', updatedAt: '2026-10-28T10:00:00.000Z' });
    actions.proposalAccept.mockResolvedValue(signedBook);
    actions.partnerChange.mockImplementation(async (change: PartnerChange) => {
      const out = applyPartnerChange(signedBook.snapshot.value as PartnerBook, change, { now: '2026-10-28T10:01:00.000Z', actor: 'Anna' });
      return out.ok ? { ok: true, snapshot: { value: out.value, issues: [] }, entityId: out.entityId } : { ok: false, error: out.error, message: out.message };
    });
    const programs = [{ programId: 'pg_reseller1', label: 'Reseller', partnerType: 'reseller' as const, title: 'Reseller' }];
    const user = userEvent.setup();
    render(
      <PartnerPage initial={{ value: book, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={programs}
        levels={{ pg_reseller1: { status: 'ready', reg: 'Member', pref: 'Gold', prefOn: true } }} actor="Anna" today="2026-10-28" storage="memory"
        proposals={[head({ kind: 'signed' })]} timeZone="Europe/Berlin" now="2026-10-28T10:00:00.000Z" />,
    );
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark Acme GmbH signed' });
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Program' }), 'Reseller');
    await user.click(within(dialog).getByRole('button', { name: 'Mark signed' }));
    await waitFor(() => expect(actions.partnerChange).toHaveBeenCalledTimes(1));
    expect(actions.proposalAccept).toHaveBeenCalledWith({ proposalId: 'prp_abc123', expectedUpdatedAt: EARLIER, signedDate: '2026-10-20' });
    expect(actions.partnerChange.mock.calls[0]![0]).toMatchObject({
      kind: 'update', entity: 'partner', id: 'p_abc123', patch: { programId: 'pg_reseller1', level: 'reg' },
    });
    expect(actions.proposalAccept.mock.invocationCallOrder[0]).toBeLessThan(actions.partnerChange.mock.invocationCallOrder[0]!);
    expect(sonner.toast.error).not.toHaveBeenCalled();
  });

  it('a close proposal opens the close dialog with its reason', async () => {
    const book = bookWith({ step: 'discovery_call' }, [item({ kind: 'close', what: 'closed', proposed: 'No', evidence: 'They sell a rival product' })]);
    actions.proposalAccept.mockResolvedValue(accepted(book, { closed: 'no', closedReason: 'They sell a rival product, sadly' }));
    const user = userEvent.setup();
    page(book, [head({ kind: 'close' })]);
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    const dialog = await screen.findByRole('dialog', { name: /Close Acme GmbH/ });
    expect(within(dialog).getByRole('radio', { name: 'No' })).toBeChecked();
    const reason = within(dialog).getByLabelText('Reason');
    expect(reason).toHaveValue('They sell a rival product');
    await user.type(reason, ', sadly');
    await user.click(within(dialog).getByRole('button', { name: 'Close partner' }));
    await waitFor(() => expect(actions.proposalAccept).toHaveBeenCalledWith({
      proposalId: 'prp_abc123', expectedUpdatedAt: EARLIER, as: 'no', reason: 'They sell a rival product, sadly',
    }));
    expect(actions.partnerChange).not.toHaveBeenCalled();
  });

  it('an accept answered auth shows the Reconnect Google banner and leaves the proposal waiting', async () => {
    const book = bookWith({ step: 'researched' }, [item({ proposed: 'Discovery call' })]);
    actions.proposalAccept.mockResolvedValue({ ok: false, error: 'auth', message: COPY.AUTH_MESSAGE });
    const user = userEvent.setup();
    page(book, [head()], 'google');
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Reconnect Google to keep working.');
    expect(within(banner).getByRole('button', { name: 'Reconnect Google' })).toBeInTheDocument();
    // The card waits again, without buttons while the page is read-only; the step is back.
    await waitFor(() => expect(card()).not.toHaveTextContent('Accepted'));
    expect(within(card()).queryByRole('button')).toBeNull();
    expect(within(screen.getByRole('group', { name: 'Recruitment step' })).getByRole('button', { name: 'Researched' })).toHaveAttribute('aria-current', 'step');
  });

  it('a conflict says the partner changed and reads the page again', async () => {
    const book = bookWith({ step: 'researched' }, [item({ proposed: 'Discovery call' })]);
    actions.proposalAccept.mockResolvedValue({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    const user = userEvent.setup();
    page(book, [head()]);
    await user.click(within(card()).getByRole('button', { name: 'Accept' }));
    await waitFor(() => expect(sonner.toast.error).toHaveBeenCalledWith(COPY.PROPOSAL_PARTNER_CHANGED));
    expect(router.refresh).toHaveBeenCalled();
    await waitFor(() => expect(within(card()).getByRole('button', { name: 'Accept' })).toBeEnabled());
  });

  it('a 4C proposal sits in the desk check; Reject sends the note and the card is one line', async () => {
    const book = bookWith({}, [item({ kind: 'fourC', what: 'desk.credibility', proposed: '3', evidence: 'Known brand' })]);
    actions.proposalReject.mockResolvedValue({
      ok: true, entityId: null,
      snapshot: { value: { ...book, proposalItems: book.proposalItems.map((i) => ({ ...i, status: 'rejected', answerNote: 'Not yet', answeredOn: '2026-10-28T10:00:00.000Z' })) }, issues: [] },
    });
    const user = userEvent.setup();
    page(book, [head({ kind: 'fourC' })]);
    const desk = screen.getByRole('region', { name: COPY.DESK_TITLE });
    const proposal = within(desk).getByRole('region', { name: 'Desk Agent proposes' });
    await user.click(within(proposal).getByRole('button', { name: 'Reject' }));
    await user.type(within(proposal).getByLabelText('Why not? (optional)'), 'Not yet');
    await user.click(within(proposal).getByRole('button', { name: 'Reject' }));
    expect(proposal).toHaveTextContent('Rejected');
    await waitFor(() => expect(actions.proposalReject).toHaveBeenCalledWith({ proposalId: 'prp_abc123', note: 'Not yet' }));
  });

  it('a proposal for a partner type removed since sits at the top of the page, Reject only, with why', async () => {
    // The company is a reseller still; the proposal was for its VAR partner type, removed since.
    const book = bookWith({}, [item({ partnerId: 'p_gone01', proposed: 'Discovery call' })]);
    actions.proposalReject.mockResolvedValue({
      ok: true, entityId: null,
      snapshot: { value: { ...book, proposalItems: book.proposalItems.map((i) => ({ ...i, status: 'rejected', answeredOn: '2026-10-28T10:00:00.000Z' })) }, issues: [] },
    });
    const user = userEvent.setup();
    page(book, [head()]);
    const proposal = card();
    // Above the company's header, not under a partner type's stepper.
    expect(proposal.compareDocumentPosition(screen.getByRole('heading', { level: 1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(proposal).toHaveTextContent(COPY.GONE);
    expect(within(proposal).queryByRole('button', { name: 'Accept' })).toBeNull();
    await user.click(within(proposal).getByRole('button', { name: 'Reject' }));
    await user.click(within(proposal).getByRole('button', { name: 'Reject' }));
    expect(card()).toHaveTextContent('Rejected');
    await waitFor(() => expect(actions.proposalReject).toHaveBeenCalledWith({ proposalId: 'prp_abc123' }));
  });
});

describe('the deals on the partner page', () => {
  it('shows a signed partner type’s deals in the tab Deals, read with their currency', async () => {
    address.params = new URLSearchParams('tab=deals');
    const signed = { value: { ...initial.value, partners: [aPartner({ desk: none, signedDate: '2026-09-15', stage: 'onboarding', step: null })] }, issues: [] };
    render(<PartnerPage initial={signed} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    const deals = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(deals).findByText(COPY.DEALS_AREA_EMPTY)).toBeInTheDocument();
    expect(actions.dealsRead).toHaveBeenCalledWith({ partnerId: 'p_abc123', withCurrency: true, withRules: true, withCrm: true });
    // The other parts are in their own tabs, so none of them is on the page now.
    expect(screen.queryByRole('region', { name: COPY.MAP_TITLE })).toBeNull();
    expect(screen.queryByRole('region', { name: COPY.REVIEW_AREA_TITLE })).toBeNull();
    expect(screen.getByRole('tab', { name: COPY.NAV_DEALS })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('the work tabs on the partner page', () => {
  const show = (partner: Parameters<typeof aPartner>[0] = {}, props: { storage?: 'google' | 'memory'; proposals?: ProposalHead[]; book?: PartnerBook } = {}) => {
    const book = props.book ?? sampleBook({ partners: [aPartner({ desk: none, ...partner })], people: [], calls: [], qualifications: [], marketLinks: [] });
    return render(
      <PartnerPage initial={{ value: book, issues: [] }} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna"
        today="2026-10-28" storage={props.storage ?? 'memory'} proposals={props.proposals ?? []} timeZone="Europe/Berlin" now="2026-10-28T10:00:00.000Z" />,
    );
  };
  const signedType = { signedDate: '2026-09-15', stage: 'onboarding', step: null } as const;
  // The page pushes an address only when it differs from the current one, and jsdom keeps the last push: start from the root.
  const pushState = () => {
    window.history.replaceState(null, '', '/');
    return vi.spyOn(window.history, 'pushState');
  };

  it('opens a type at step researched on Recruitment: Calls, not the Mutual Action Plan’s section', () => {
    show({ step: 'researched' });
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment, selected: true })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: COPY.CALLS_TITLE })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: COPY.MAP_TITLE })).toBeNull();
  });

  it('?tab=deals opens Deals we work on together on a signed type', async () => {
    address.params = new URLSearchParams('tab=deals');
    show(signedType);
    expect(await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE })).toBeInTheDocument();
  });

  it('a click on Business cases puts the tab in the address, with the type', async () => {
    const push = pushState();
    const user = userEvent.setup();
    show({ step: 'researched' });
    await user.click(screen.getByRole('tab', { name: COPY.NAV_BUSINESS_CASES }));
    expect(push).toHaveBeenCalledWith(null, '', '/partners/a_abc123?type=reseller&tab=cases');
    push.mockRestore();
  });

  it('marking signed from the header keeps Recruitment open and writes no tab into the address (Review Focus 1)', async () => {
    const book = sampleBook({ partners: [aPartner({ desk: none, step: 'qualification', mapFilled: true })], people: [], calls: [], qualifications: [], marketLinks: [] });
    serverFor(book);
    const push = pushState();
    const user = userEvent.setup();
    show({}, { book });
    const header = screen.getByTestId('type-header');
    await user.click(within(header).getByRole('button', { name: 'Mark signed' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark Acme GmbH signed' });
    await user.click(within(dialog).getByRole('button', { name: 'Mark signed' }));
    await waitFor(() => expect(within(screen.getByTestId('type-header')).getByText(/^Signed on/)).toBeInTheDocument());
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment, selected: true })).toBeInTheDocument();
    expect(push.mock.calls.filter(([, , url]) => String(url).includes('tab='))).toEqual([]);
    push.mockRestore();
  });

  it('an address that names no tab of this type opens the first tab, with no extra history entry (Review Focus 2)', () => {
    const push = pushState();
    address.params = new URLSearchParams('tab=nothing');
    const { unmount } = show({ step: 'researched' });
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment, selected: true })).toBeInTheDocument();
    unmount();
    // Program on a type with no program is no tab.
    address.params = new URLSearchParams('tab=program');
    show({ step: 'researched', partnerType: 'data' });
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment, selected: true })).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it('a technology partner’s tab row has Program; a data partner’s does not', () => {
    const { unmount } = show({ step: 'researched', partnerType: 'technology' });
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.program })).toBeInTheDocument();
    unmount();
    show({ step: 'researched', partnerType: 'data' });
    expect(screen.queryByRole('tab', { name: PARTNER_TAB_LABELS.program })).toBeNull();
  });

  it('puts Remove partner type inside the type’s header', () => {
    show({});
    expect(within(screen.getByTestId('type-header')).getByRole('button', { name: 'Remove Reseller' })).toBeInTheDocument();
  });

  it('read only: no Remove partner type, and the tabs still switch (Review Focus 4)', async () => {
    actions.partnerChange.mockResolvedValue({ ok: false, error: 'auth', message: COPY.AUTH_MESSAGE });
    const push = pushState();
    const user = userEvent.setup();
    show({ step: 'researched' }, { storage: 'google' });
    await user.click(within(screen.getAllByRole('group', { name: 'Credibility' })[0]!).getByRole('button', { name: /^2:/ }));
    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Remove Reseller' })).toBeNull();
    await user.click(screen.getByRole('tab', { name: COPY.NAV_BUSINESS_CASES }));
    expect(push).toHaveBeenCalledWith(null, '', '/partners/a_abc123?type=reseller&tab=cases');
    push.mockRestore();
  });

  it('a 4C proposal waiting puts its count on Recruitment while Deals is open', async () => {
    address.params = new URLSearchParams('tab=deals');
    const book = sampleBook({
      partners: [aPartner({ desk: none, ...signedType, updatedAt: EARLIER })], people: [], calls: [], qualifications: [], marketLinks: [],
      proposalItems: [proposalItem({ kind: 'fourC', what: 'desk.credibility', proposed: '3', evidence: 'Known brand', proposedOn: '2026-10-27T09:00:00.000Z', expiresOn: '2026-11-26T09:00:00.000Z', targetUpdated: EARLIER })],
    });
    show({}, { book, proposals: [{
      id: 'prp_abc123', kind: 'fourC', status: 'waiting', createdAt: '2026-10-27T09:00:00.000Z', answeredAt: null, expiresAt: '2026-11-26T09:00:00.000Z', agentName: 'Claude', makerOn: true,
    }] });
    expect(await screen.findByRole('tab', { name: new RegExp(COPY.PARTNER_TAB_WAITING(1)) })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: COPY.NAV_DEALS, selected: true })).toBeInTheDocument();
  });

  const fourC = (status: 'waiting' | 'accepted' = 'waiting') => sampleBook({
    partners: [aPartner({ desk: none, updatedAt: EARLIER })], people: [], calls: [], qualifications: [], marketLinks: [],
    proposalItems: [{ ...proposalItem({ kind: 'fourC', what: 'desk.credibility', proposed: '3', evidence: 'Known brand', proposedOn: '2026-10-27T09:00:00.000Z', expiresOn: '2026-11-26T09:00:00.000Z', targetUpdated: EARLIER }),
      ...(status === 'accepted' ? { status: 'accepted' as const, answeredOn: '2026-10-28T09:00:00.000Z' } : {}) }],
  });
  const fourCHead = (over: Partial<ProposalHead> = {}): ProposalHead => ({
    id: 'prp_abc123', kind: 'fourC', status: 'waiting', createdAt: '2026-10-27T09:00:00.000Z', answeredAt: null, expiresAt: '2026-11-26T09:00:00.000Z', agentName: 'Claude', makerOn: true, ...over,
  });

  it('the count goes at once when the 4C proposal is rejected', async () => {
    const book = fourC();
    actions.proposalReject.mockResolvedValue({
      ok: true, entityId: null,
      snapshot: { value: { ...book, proposalItems: book.proposalItems.map((i) => ({ ...i, status: 'rejected', answeredOn: '2026-10-28T10:00:00.000Z' })) }, issues: [] },
    });
    const user = userEvent.setup();
    show({}, { book, proposals: [fourCHead()] });
    expect(screen.getByRole('tab', { name: new RegExp(COPY.PARTNER_TAB_WAITING(1)) })).toBeInTheDocument();
    const proposal = within(screen.getByRole('region', { name: COPY.DESK_TITLE })).getByRole('region', { name: 'Desk Agent proposes' });
    await user.click(within(proposal).getByRole('button', { name: 'Reject' }));
    await user.click(within(proposal).getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment }).textContent).toBe(PARTNER_TAB_LABELS.recruitment));
    expect(screen.queryByRole('tab', { name: new RegExp(COPY.PARTNER_TAB_WAITING(1)) })).toBeNull();
  });

  it('an already answered 4C proposal adds no count', () => {
    show({}, { book: fourC('accepted'), proposals: [fourCHead({ status: 'accepted', answeredAt: '2026-10-28T09:00:00.000Z' })] });
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment }).textContent).toBe(PARTNER_TAB_LABELS.recruitment);
  });

  it('switching the partner type chooses its first tab again, also when coming back after a signing', async () => {
    const reseller = aPartner({ desk: none, step: 'qualification', mapFilled: true });
    const referral = aPartner({ id: 'p_ref001', desk: none, partnerType: 'referral', ...signedType });
    const book = sampleBook({ partners: [reseller, referral], people: [], calls: [], qualifications: [], marketLinks: [] });
    serverFor(book);
    const user = userEvent.setup();
    const snapshot = { value: book, issues: [] };
    const page = () => <PartnerPage initial={snapshot} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />;
    const view = render(page());
    await user.click(within(screen.getByTestId('type-header')).getByRole('button', { name: 'Mark signed' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Mark Acme GmbH signed' })).getByRole('button', { name: 'Mark signed' }));
    await waitFor(() => expect(within(screen.getByTestId('type-header')).getByText(/^Signed on/)).toBeInTheDocument());
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment, selected: true })).toBeInTheDocument();
    address.params = new URLSearchParams('type=referral');
    view.rerender(page());
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.plan, selected: true })).toBeInTheDocument();
    address.params = new URLSearchParams('type=reseller');
    view.rerender(page());
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.plan, selected: true })).toBeInTheDocument();
  });

  /** The page on `book`, and a click on a tab followed into the address, as Next's useSearchParams follows pushState. */
  const followed = (book: PartnerBook, props: { storage?: 'google' | 'memory' } = {}) => {
    window.history.replaceState(null, '', '/');
    const snapshot = { value: book, issues: [] };
    const page = () => (
      <PartnerPage initial={snapshot} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28"
        storage={props.storage ?? 'memory'} />
    );
    const view = render(page());
    const user = userEvent.setup();
    const follow = () => {
      address.params = new URLSearchParams(window.location.search);
      view.rerender(page());
    };
    const openTab = async (name: string) => {
      await user.click(screen.getByRole('tab', { name }));
      follow();
      expect(screen.getByRole('tab', { name, selected: true })).toBeInTheDocument();
    };
    return { user, openTab, follow };
  };

  it('keeps a call being written when Deals opens and Recruitment opens again', async () => {
    const book = sampleBook({ partners: [aPartner({ desk: none, step: 'researched' })], people: [], calls: [], qualifications: [], marketLinks: [] });
    const { user, openTab } = followed(book);
    await user.click(screen.getByRole('button', { name: COPY.LOG_CALL }));
    await user.type(screen.getByRole('textbox', { name: COPY.OTHER_NOTES }), 'They sell to hospitals.');
    await openTab(COPY.NAV_DEALS);
    expect(await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE })).toBeInTheDocument();
    // The form is kept, hidden: not on screen and not read out while Deals is open.
    expect(screen.queryByRole('form', { name: COPY.NEW_CALL })).toBeNull();
    await openTab(PARTNER_TAB_LABELS.recruitment);
    expect(screen.getByRole('form', { name: COPY.NEW_CALL })).toBeVisible();
    expect(screen.getByRole('textbox', { name: COPY.OTHER_NOTES })).toHaveValue('They sell to hospitals.');
  });

  it('switching the partner type drops what its tabs kept', async () => {
    const reseller = aPartner({ desk: none, step: 'researched' });
    const referral = aPartner({ id: 'p_ref001', desk: none, partnerType: 'referral', step: 'researched' });
    const book = sampleBook({ partners: [reseller, referral], people: [], calls: [], qualifications: [], marketLinks: [] });
    const { user, openTab, follow } = followed(book);
    await user.click(screen.getByRole('button', { name: COPY.LOG_CALL }));
    await user.type(screen.getByRole('textbox', { name: COPY.OTHER_NOTES }), 'They sell to hospitals.');
    await openTab(COPY.NAV_DEALS);
    await user.click(screen.getByRole('tab', { name: PARTNER_TYPE_LABELS.referral }));
    follow();
    await user.click(screen.getByRole('tab', { name: PARTNER_TYPE_LABELS.reseller }));
    follow();
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.recruitment, selected: true })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: COPY.NEW_CALL, hidden: true })).toBeNull();
    expect(screen.getByRole('button', { name: COPY.LOG_CALL })).toBeInTheDocument();
  });

  it('keeps Program open when No program is picked on it for a type no program covers; the tab goes once another opens', async () => {
    const book = sampleBook({
      partners: [aPartner({ desk: none, partnerType: 'data', programId: 'pg_old000001', level: 'reg', step: 'researched' })],
      people: [], calls: [], qualifications: [], marketLinks: [],
    });
    serverFor(book);
    address.params = new URLSearchParams('type=data&tab=program');
    const { user, openTab } = followed(book);
    const program = () => screen.getByRole('combobox', { name: COPY.FIELD_PROGRAM });
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.program, selected: true })).toBeInTheDocument();
    await user.selectOptions(program(), COPY.NO_PROGRAM);
    await waitFor(() => expect(actions.partnerChange).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('tab', { name: PARTNER_TAB_LABELS.program, selected: true })).toBeInTheDocument();
    expect(program()).toHaveValue('');
    await openTab(PARTNER_TAB_LABELS.recruitment);
    expect(screen.queryByRole('tab', { name: PARTNER_TAB_LABELS.program })).toBeNull();
    expect(screen.queryByRole('combobox', { name: COPY.FIELD_PROGRAM, hidden: true })).toBeNull();
  });

  it('Reconnect Google brings the person back to the open tab: its next carries the tab, also after another opens', async () => {
    actions.partnerChange.mockResolvedValue({ ok: false, error: 'auth', message: COPY.AUTH_MESSAGE });
    const book = sampleBook({ partners: [aPartner({ desk: none, step: 'researched' })], people: [], calls: [], qualifications: [], marketLinks: [] });
    const { user, openTab } = followed(book, { storage: 'google' });
    await user.click(within(screen.getAllByRole('group', { name: 'Credibility' })[0]!).getByRole('button', { name: /^2:/ }));
    const next = async () => (await screen.findByRole('alert')).querySelector('input[type="hidden"][name="next"]');
    expect(await next()).toHaveValue('/partners/a_abc123?type=reseller&tab=recruitment');
    await openTab(COPY.NAV_BUSINESS_CASES);
    expect(await next()).toHaveValue('/partners/a_abc123?type=reseller&tab=cases');
  });
});

describe('who can see the shared deals, on the partner page', () => {
  it('People and the Deals section share one access read: the Deals section names who sees the list', async () => {
    address.params = new URLSearchParams('tab=deals');
    const ben = person({ id: 'e_benk01', name: 'Ben Kim', role: 'contact', email: 'ben.kim@example.com' });
    accessRead.mockResolvedValue({
      ok: true, mailConfigured: false,
      links: [{ personId: 'e_benk01', linkId: 'pl_ben1', access: ['sharedDeals'], state: 'active', opens: true, issuedAt: '2026-10-28T09:00:00.000Z', lastUsedAt: null }],
    });
    const signed = { value: { ...initial.value, people: [ben], partners: [aPartner({ desk: none, signedDate: '2026-09-15', stage: 'onboarding', step: null })] }, issues: [] };
    render(<PartnerPage initial={signed} accountId="a_abc123" markets={[]} linkedMarkets={{}} programs={[]} levels={{}} actor="Anna" today="2026-10-28" storage="memory" />);
    const deals = await screen.findByRole('region', { name: COPY.DEALS_AREA_TITLE });
    expect(await within(deals).findByText(COPY.DEALS_SEEN_BY(['Ben Kim']))).toBeInTheDocument();
    // The Access button sits in the opened list: Change opens it (People is one line until then).
    await userEvent.setup().click(screen.getByRole('button', { name: COPY.CHANGE_PEOPLE }));
    expect(await screen.findByRole('button', { name: 'Access for Ben Kim' })).toBeInTheDocument();
    expect(accessRead).toHaveBeenCalledTimes(1);
    expect(accessRead).toHaveBeenCalledWith({ accountId: 'a_abc123' });
  });
});
