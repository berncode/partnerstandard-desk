// @vitest-environment jsdom
import { COPY, CRM_NAMES } from '@partner-desk/copy';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./crm-actions', () => ({
  crmConnectAction: vi.fn(), crmSetUpAction: vi.fn(), crmCandidatesAction: vi.fn(), crmMatchAction: vi.fn(), crmSyncAction: vi.fn(),
  crmSearchCompaniesAction: vi.fn(), crmDisconnectAction: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { CrmPanel } = await import('./crm-panel');
const actions = await import('./crm-actions');
const connect = vi.mocked(actions.crmConnectAction);
const setUp = vi.mocked(actions.crmSetUpAction);
const candidates = vi.mocked(actions.crmCandidatesAction);
const match = vi.mocked(actions.crmMatchAction);
const sync = vi.mocked(actions.crmSyncAction);
const search = vi.mocked(actions.crmSearchCompaniesAction);
const disconnect = vi.mocked(actions.crmDisconnectAction);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const ADDRESS = 'https://crm.example.com';
const stages = [{ value: 'NEW', label: 'New', position: 0 }, { value: 'MEETING', label: 'Meeting', position: 1 }, { value: 'CUSTOMER', label: 'Customer', position: 2 }];
const setup = (partnerLink: 'present' | 'missing' | 'wrong_type', lostStage = false) => ({ partnerLink, stages, lostStage, mayChangeModel: null });
const northwind = { id: 'cmp_1', name: 'Northwind Partners Ltd', website: 'northwind.example' };
const found = (over: Partial<{ partners: unknown[]; more: boolean; partnerLink: 'present' | 'missing' | 'wrong_type'; lostStage: boolean; current: { stages: Record<string, string>; partners: Record<string, string> } }> = {}) => ({
  ok: true as const, setup: setup(over.partnerLink ?? 'present', over.lostStage ?? true), stages, pipelines: [], partnerStep: 'companies' as const, choices: [],
  current: (over.current ?? { stages: {}, partners: {}, pipelines: { ticked: [], forNew: null } }) as never,
  proposed: { NEW: 'registered', MEETING: null, CUSTOMER: 'won' } as const as Record<string, 'registered' | 'won' | null>,
  partners: (over.partners ?? [
    { accountId: 'ac_1', company: 'Northwind Partners', website: 'northwind.example', proposal: northwind, candidates: [northwind] },
    { accountId: 'ac_2', company: 'Contoso Group', website: '', proposal: null, candidates: [] },
  ]) as never,
  more: over.more ?? false,
});
const connection = (over: Partial<{ status: 'active' | 'needs_key' | 'off'; matched: boolean }> = {}) => ({
  kind: 'twenty' as const, baseUrl: ADDRESS, keyLast4: 'wxyz', status: 'active' as const, matched: false, ...over,
});
const selected = (name: string) => (screen.getByLabelText(name) as HTMLSelectElement).selectedOptions[0]?.textContent;

async function fillAndConnect(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(COPY.CRM_ADDRESS_LABEL), ADDRESS);
  await user.type(screen.getByLabelText(COPY.CRM_KEY_LABEL), 'secret-key-1234');
  await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT }));
}

describe('CrmPanel', () => {
  it('a member who is not an admin sees who changes it, and nothing to connect', () => {
    render(<CrmPanel admin={false} connection={null} kind="twenty" />);
    expect(screen.getByText(COPY.SETTINGS_ADMIN_ONLY)).toBeTruthy();
    expect(screen.queryByRole('button', { name: COPY.CRM_CONNECT })).toBeNull();
  });

  it('before a connection: the intro and a form, the key as a password', () => {
    render(<CrmPanel admin connection={null} kind="twenty" />);
    expect(screen.getByText(COPY.CRM_INTRO)).toBeTruthy();
    expect(screen.getByLabelText(COPY.CRM_KEY_LABEL).getAttribute('type')).toBe('password');
    expect(screen.getByText(COPY.CRM_ADDRESS_HINT)).toBeTruthy();
    expect(screen.getByText(COPY.CRM_KEY_HINT)).toBeTruthy();
    // The CRM is fixed by the panel: no choice of CRM.
    expect(screen.queryByRole('radio')).toBeNull();
  });

  it('says HubSpot on the matched view, with its home as a link, and Twenty for a Twenty connection', async () => {
    const home = 'https://app-eu1.hubspot.com/contacts/1234567';
    sync.mockResolvedValue({ ok: true, changed: 0, more: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={{ kind: 'hubspot', baseUrl: home, keyLast4: 'h987', status: 'active', matched: true }} kind="hubspot" />);
    expect(screen.getByText(COPY.CRM_CONNECTED('HubSpot'))).toBeTruthy();
    expect(screen.getByRole('link', { name: home }).getAttribute('href')).toBe(home);
    expect(screen.getByText(COPY.CRM_KEY_SHOWN('h987'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: COPY.CRM_READ_NOW }));
    expect(await screen.findByText(COPY.CRM_READ_DONE)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: COPY.CRM_DISCONNECT }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(COPY.CRM_DISCONNECT_TITLE('HubSpot'))).toBeTruthy();
    // The field by the name Desk makes, as no look at HubSpot has said another yet (fix wave F5).
    expect(dialog.getByText(COPY.CRM_DISCONNECT_TEXT('HubSpot', COPY.HUBSPOT_FIELD_LABEL))).toBeTruthy();
    expect(screen.queryByText(/Twenty/)).toBeNull();
    cleanup();

    render(<CrmPanel admin connection={connection({ matched: true })} kind="twenty" />);
    expect(screen.getByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    // Twenty's address stays a line of text, as before.
    expect(screen.getByText(ADDRESS)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/HubSpot/)).toBeNull();
  });

  it('the form refuses an empty address and asks nothing', async () => {
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT }));
    expect(screen.getByText(COPY.CRM_ADDRESS)).toBeTruthy();
    expect(connect).not.toHaveBeenCalled();
  });

  it('a refused key says so at the key and keeps the address', async () => {
    connect.mockResolvedValue({ ok: false, error: 'invalid', message: COPY.CRM_KEY_REFUSED('Twenty'), fieldErrors: { key: COPY.CRM_KEY_REFUSED('Twenty') } });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await fillAndConnect(user);
    expect(await screen.findByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeTruthy();
    expect((screen.getByLabelText(COPY.CRM_ADDRESS_LABEL) as HTMLInputElement).value).toBe(ADDRESS);
    expect(connect).toHaveBeenCalledWith({ kind: 'twenty', baseUrl: ADDRESS, key: 'secret-key-1234' });
  });

  it('a key Twenty no longer accepts: the line, and the form again with the address filled', () => {
    render(<CrmPanel admin connection={connection({ status: 'needs_key' })} kind="twenty" />);
    expect(screen.getByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeTruthy();
    expect((screen.getByLabelText(COPY.CRM_ADDRESS_LABEL) as HTMLInputElement).value).toBe(ADDRESS);
    expect((screen.getByLabelText(COPY.CRM_KEY_LABEL) as HTMLInputElement).value).toBe('');
    expect(candidates).not.toHaveBeenCalled();
  });

  it('the preview shows the field it adds and a Lost box that is not ticked', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('missing'), matched: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await fillAndConnect(user);
    expect(await screen.findByText(COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty))).toBeTruthy();
    expect(screen.getByText(COPY.CRM_PREVIEW_FIELD)).toBeTruthy();
    expect((screen.getByLabelText(COPY.CRM_PREVIEW_LOST) as HTMLInputElement).checked).toBe(false);
    // The key is never shown again, only its last characters.
    expect(screen.queryByDisplayValue('secret-key-1234')).toBeNull();
  });

  it('adds the field, with the Lost stage only when ticked, then goes on to the stages', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('missing'), matched: false });
    setUp.mockResolvedValue({ ok: true, setup: setup('present', true) });
    candidates.mockResolvedValue(found());
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await fillAndConnect(user);
    await user.click(await screen.findByLabelText(COPY.CRM_PREVIEW_LOST));
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP(CRM_NAMES.twenty) }));
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(setUp).toHaveBeenCalledWith({ lostStage: true });
  });

  it('a key that may not change the data model gets the steps to do by hand, and Check again goes on once the field is there', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('missing'), matched: false });
    setUp.mockResolvedValue({ ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED('Twenty') });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await fillAndConnect(user);
    await user.click(await screen.findByRole('button', { name: COPY.CRM_SET_UP(CRM_NAMES.twenty) }));
    expect(await screen.findByText(COPY.CRM_BY_HAND)).toBeTruthy();
    // Not added yet: the steps stay.
    candidates.mockResolvedValueOnce(found({ partnerLink: 'missing', lostStage: false }));
    await user.click(screen.getByRole('button', { name: COPY.CRM_CHECK_AGAIN }));
    await waitFor(() => expect(candidates).toHaveBeenCalledTimes(1));
    expect(screen.getByText(COPY.CRM_BY_HAND)).toBeTruthy();
    // A standard Twenty has no Lost: once the field is there, the stages, never the steps again.
    candidates.mockResolvedValue(found({ lostStage: false }));
    await user.click(screen.getByRole('button', { name: COPY.CRM_CHECK_AGAIN }));
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_BY_HAND)).toBeNull();
    expect(screen.queryByText(COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty))).toBeNull();
  });

  it('a field named Partner that is not a link says to rename it', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('wrong_type'), matched: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await fillAndConnect(user);
    expect(await screen.findByText(COPY.CRM_FIELD_WRONG)).toBeTruthy();
    expect(screen.getByRole('button', { name: COPY.CRM_CHECK_AGAIN })).toBeTruthy();
    expect(screen.queryByRole('button', { name: COPY.CRM_SET_UP(CRM_NAMES.twenty) })).toBeNull();
  });

  it('a field that is already there, and a Lost stage too, skips the preview and says so', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('present', true), matched: false });
    candidates.mockResolvedValue(found());
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await fillAndConnect(user);
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(screen.getByText(COPY.CRM_FIELD_THERE(CRM_NAMES.twenty, COPY.TWENTY_FIELD_LABEL))).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty))).toBeNull();
  });

  it('the field there but no Lost stage: the preview still shows, offering only the unticked Lost box', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('present', false), matched: false });
    setUp.mockResolvedValue({ ok: true, setup: setup('present', true) });
    candidates.mockResolvedValue(found());
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} kind="twenty" />);
    await fillAndConnect(user);
    expect(await screen.findByText(COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty))).toBeTruthy();
    expect(screen.getByText(COPY.CRM_FIELD_THERE(CRM_NAMES.twenty, COPY.TWENTY_FIELD_LABEL))).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_PREVIEW_FIELD)).toBeNull();
    expect((screen.getByLabelText(COPY.CRM_PREVIEW_LOST) as HTMLInputElement).checked).toBe(false);
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP(CRM_NAMES.twenty) }));
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(setUp).toHaveBeenCalledWith({ lostStage: false });
  });

  it('a new key for a matched connection returns to the matched summary, with no preview or match', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('missing'), matched: true });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection({ status: 'needs_key', matched: true })} kind="twenty" />);
    await user.type(screen.getByLabelText(COPY.CRM_KEY_LABEL), 'new-key-abcd');
    await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT }));
    expect(await screen.findByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    expect(screen.getByText(COPY.CRM_KEY_SHOWN('abcd'))).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty))).toBeNull();
    expect(candidates).not.toHaveBeenCalled();
  });

  it('a new key at another address starts over: the preview, though the old connection was matched', async () => {
    connect.mockResolvedValue({ ok: true, setup: setup('missing'), matched: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection({ status: 'needs_key', matched: true })} kind="twenty" />);
    await user.clear(screen.getByLabelText(COPY.CRM_ADDRESS_LABEL));
    await user.type(screen.getByLabelText(COPY.CRM_ADDRESS_LABEL), 'https://twenty.example.org');
    await user.type(screen.getByLabelText(COPY.CRM_KEY_LABEL), 'other-key-5678');
    await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT }));
    expect(await screen.findByText(COPY.CRM_PREVIEW_TITLE(CRM_NAMES.twenty))).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_CONNECTED('Twenty'))).toBeNull();
  });

  it('Change the match starts from the saved match, not the proposals', async () => {
    candidates.mockResolvedValue(found({
      current: { stages: { NEW: 'first_call', CUSTOMER: 'won' }, partners: { ac_2: 'cmp_1' } },
      partners: [{ accountId: 'ac_2', company: 'Contoso Group', website: '', proposal: northwind, candidates: [northwind] }],
    }));
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection({ matched: true })} kind="twenty" />);
    await user.click(screen.getByRole('button', { name: COPY.CRM_MATCH_AGAIN }));
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(selected('New')).toBe('First call');
    expect(selected('Customer')).toBe('Won');
    // A Twenty stage with no saved match starts at Pick one.
    expect(selected('Meeting')).toBe(COPY.CRM_PICK_ONE);
    match.mockResolvedValue({ ok: true, firstRead: { deals: 1, problems: 0 } });
    await user.selectOptions(screen.getByLabelText('Meeting'), 'Demo');
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    expect(selected('Contoso Group')).toBe('Northwind Partners Ltd (northwind.example)');
    await user.click(screen.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    await waitFor(() => expect(match).toHaveBeenCalledTimes(1));
    expect(match.mock.calls[0]?.[0]).toMatchObject({ stages: [{ desk: 'first_call' }, { desk: 'demo' }, { desk: 'won' }] });
    // Exactly the partners loaded, with their choices; the command keeps the saved matches of the others.
    expect((match.mock.calls[0]?.[0] as { partners: unknown }).partners).toEqual([{ crmCompanyId: 'cmp_1', crmName: 'Northwind Partners Ltd', accountId: 'ac_2' }]);
    expect(await screen.findByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
  });

  it('connected but not matched: looks at Twenty once, and the stage match proposes Registered for New and Won for Customer', async () => {
    candidates.mockResolvedValue(found());
    render(<CrmPanel admin connection={connection()} kind="twenty" />);
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(candidates).toHaveBeenCalledTimes(1);
    expect(screen.getByText(COPY.CRM_STAGES_INTRO(CRM_NAMES.twenty))).toBeTruthy();
    expect(selected('New')).toBe('Registered');
    expect(selected('Customer')).toBe('Won');
    expect(selected('Meeting')).toBe(COPY.CRM_PICK_ONE);
    const options = Array.from((screen.getByLabelText('Meeting') as HTMLSelectElement).options).map((o) => o.textContent);
    expect(options).toEqual([COPY.CRM_PICK_ONE, 'Registered', 'First call', 'Demo', 'Negotiation', 'Won', 'Lost']);
  });

  it('Save the stages is refused while a stage is on Pick one; the partners wait', async () => {
    candidates.mockResolvedValue(found());
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection()} kind="twenty" />);
    await screen.findByText(COPY.CRM_STAGES_TITLE);
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    expect(screen.getByText(COPY.CRM_STAGES_MISSING)).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_PARTNERS_TITLE)).toBeNull();
    expect(match).not.toHaveBeenCalled();
  });

  it('the partner match shows the proposed company and No match yet, and saves both matches together', async () => {
    candidates.mockResolvedValue(found());
    match.mockResolvedValue({ ok: true, firstRead: { deals: 2, problems: 1 } });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection()} kind="twenty" />);
    await screen.findByText(COPY.CRM_STAGES_TITLE);
    await user.selectOptions(screen.getByLabelText('Meeting'), 'Demo');
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    expect(await screen.findByText(COPY.CRM_PARTNERS_TITLE)).toBeTruthy();
    expect(screen.getByText(COPY.CRM_PARTNERS_INTRO(CRM_NAMES.twenty))).toBeTruthy();
    expect(selected('Northwind Partners')).toBe('Northwind Partners Ltd (northwind.example)');
    expect(selected('Contoso Group')).toBe(COPY.CRM_NO_MATCH);
    await user.click(screen.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    await waitFor(() => expect(match).toHaveBeenCalledTimes(1));
    expect(match).toHaveBeenCalledWith({
      stages: [
        { crmValue: 'NEW', crmLabel: 'New', desk: 'registered' },
        { crmValue: 'MEETING', crmLabel: 'Meeting', desk: 'demo' },
        { crmValue: 'CUSTOMER', crmLabel: 'Customer', desk: 'won' },
      ],
      partners: [
        { crmCompanyId: 'cmp_1', crmName: 'Northwind Partners Ltd', accountId: 'ac_1' },
        { crmCompanyId: '', crmName: '', accountId: 'ac_2' },
      ],
    });
    expect(await screen.findByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    // Once, what the first read brought.
    expect(screen.getByText(COPY.CRM_FIRST_READ(CRM_NAMES.twenty, 2, 1))).toBeTruthy();
    expect(screen.getByText('2 deals came in from Twenty. 1 needs you.')).toBeTruthy();
  });

  it('the first read’s line shows only right after the match, not on a later visit', () => {
    render(<CrmPanel admin connection={connection({ matched: true })} kind="twenty" />);
    expect(screen.getByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    expect(screen.queryByText(/came in from Twenty/)).toBeNull();
  });

  it('a partner row finds its company in Twenty by name, adds what it finds to its choices, and says when it finds none', async () => {
    candidates.mockResolvedValue(found());
    match.mockResolvedValue({ ok: true, firstRead: { deals: 0, problems: 0 } });
    const litware = { id: 'cmp_9', name: 'Litware Holdings', website: 'litware-group.example' };
    search.mockResolvedValueOnce({ ok: true, companies: [litware] });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection()} kind="twenty" />);
    await screen.findByText(COPY.CRM_STAGES_TITLE);
    await user.selectOptions(screen.getByLabelText('Meeting'), 'Demo');
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    const row = (company: string) => within(screen.getByLabelText(company).closest('li') as HTMLElement);
    await screen.findByLabelText('Contoso Group');
    const contoso = row('Contoso Group');
    // One letter is too little: nothing is asked.
    await user.type(contoso.getByRole('searchbox', { name: COPY.CRM_FIND(CRM_NAMES.twenty) }), 'L{Enter}');
    expect(search).not.toHaveBeenCalled();
    await user.type(contoso.getByRole('searchbox', { name: COPY.CRM_FIND(CRM_NAMES.twenty) }), 'itware{Enter}');
    await waitFor(() => expect(search).toHaveBeenCalledWith({ query: 'Litware' }));
    await user.selectOptions(screen.getByLabelText('Contoso Group'), 'Litware Holdings (litware-group.example)');
    // The other row's choices are its own.
    expect(Array.from((screen.getByLabelText('Northwind Partners') as HTMLSelectElement).options).map((o) => o.textContent)).not.toContain('Litware Holdings (litware-group.example)');

    search.mockResolvedValueOnce({ ok: true, companies: [] });
    const northwind = row('Northwind Partners');
    await user.type(northwind.getByRole('searchbox', { name: COPY.CRM_FIND(CRM_NAMES.twenty) }), 'Nobody{Enter}');
    expect(await northwind.findByText(COPY.CRM_FIND_NONE(CRM_NAMES.twenty))).toBeTruthy();

    await user.click(screen.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    await waitFor(() => expect(match).toHaveBeenCalledTimes(1));
    expect((match.mock.calls[0]?.[0] as { partners: unknown }).partners).toEqual([
      { crmCompanyId: 'cmp_1', crmName: 'Northwind Partners Ltd', accountId: 'ac_1' },
      { crmCompanyId: 'cmp_9', crmName: 'Litware Holdings', accountId: 'ac_2' },
    ]);
    expect(await screen.findByText(COPY.CRM_FIRST_READ(CRM_NAMES.twenty, 0, 0))).toBeTruthy();
  });

  it('more partners: a button looks up the next ones after the last shown; a too slow answer stops and says so', async () => {
    candidates.mockResolvedValueOnce(found({ more: true }));
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection()} kind="twenty" />);
    await screen.findByText(COPY.CRM_STAGES_TITLE);
    await user.selectOptions(screen.getByLabelText('Meeting'), 'Demo');
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    candidates.mockResolvedValueOnce(found({ more: true, partners: [] }));
    await user.click(await screen.findByRole('button', { name: COPY.CRM_PARTNERS_MORE }));
    expect(candidates).toHaveBeenLastCalledWith({ after: 'ac_2' });
    expect(await screen.findByText(COPY.CRM_TOO_SLOW('Twenty'))).toBeTruthy();
    expect(candidates).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: COPY.CRM_PARTNERS_MORE })).toBeTruthy();
    // The next try brings more, and the button goes when nothing is left.
    candidates.mockResolvedValueOnce(found({ partners: [{ accountId: 'ac_3', company: 'Fabrikam', website: '', proposal: null, candidates: [] }] }));
    await user.click(screen.getByRole('button', { name: COPY.CRM_PARTNERS_MORE }));
    expect(await screen.findByLabelText('Fabrikam')).toBeTruthy();
    expect(screen.queryByRole('button', { name: COPY.CRM_PARTNERS_MORE })).toBeNull();
    expect(screen.queryByText(COPY.CRM_TOO_SLOW('Twenty'))).toBeNull();
  });

  it('an unavailable answer that is not one of the CRM texts reads as too slow; the CRM texts stay', async () => {
    candidates.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: 'Something took too long.' });
    const { unmount } = render(<CrmPanel admin connection={connection()} kind="twenty" />);
    expect(await screen.findByText(COPY.CRM_TOO_SLOW('Twenty'))).toBeTruthy();
    unmount();
    candidates.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: COPY.CRM_UNREACHABLE('Twenty') });
    render(<CrmPanel admin connection={connection()} kind="twenty" />);
    expect(await screen.findByText(COPY.CRM_UNREACHABLE('Twenty'))).toBeTruthy();
  });

  it('matched: the summary line and the key’s last four characters, and Read now reads once', async () => {
    sync.mockResolvedValue({ ok: true, changed: 2, more: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection({ matched: true })} kind="twenty" />);
    expect(screen.getByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    expect(screen.getByText(COPY.CRM_KEY_SHOWN('wxyz'))).toBeTruthy();
    expect(candidates).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: COPY.CRM_READ_NOW }));
    expect(await screen.findByText(COPY.CRM_READ_DONE)).toBeTruthy();
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it('Read now takes the first read’s line away, so an old count never stays beside a new read', async () => {
    candidates.mockResolvedValue(found());
    match.mockResolvedValue({ ok: true, firstRead: { deals: 2, problems: 1 } });
    sync.mockResolvedValue({ ok: true, changed: 0, more: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={connection()} kind="twenty" />);
    await screen.findByText(COPY.CRM_STAGES_TITLE);
    await user.selectOptions(screen.getByLabelText('Meeting'), 'Demo');
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    await user.click(await screen.findByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    expect(await screen.findByText(COPY.CRM_FIRST_READ(CRM_NAMES.twenty, 2, 1))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: COPY.CRM_READ_NOW }));
    expect(await screen.findByText(COPY.CRM_READ_DONE)).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_FIRST_READ(CRM_NAMES.twenty, 2, 1))).toBeNull();
  });

  describe('Disconnect', () => {
    it('asks first, says what stays, and does nothing on Cancel', async () => {
      const user = userEvent.setup();
      render(<CrmPanel admin connection={connection({ matched: true })} kind="twenty" />);
      await user.click(screen.getByRole('button', { name: COPY.CRM_DISCONNECT }));
      const dialog = within(await screen.findByRole('dialog'));
      expect(dialog.getByText(COPY.CRM_DISCONNECT_TITLE('Twenty'))).toBeTruthy();
      expect(dialog.getByText(COPY.CRM_DISCONNECT_TEXT('Twenty', COPY.TWENTY_FIELD_LABEL))).toBeTruthy();
      await user.click(dialog.getByRole('button', { name: COPY.CANCEL }));
      expect(disconnect).not.toHaveBeenCalled();
      expect(screen.getByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    });

    it('disconnects on the answer: the line says so, the address is filled, and the button says Connect again', async () => {
      disconnect.mockResolvedValue({ ok: true });
      const user = userEvent.setup();
      render(<CrmPanel admin connection={connection({ matched: true })} kind="twenty" />);
      await user.click(screen.getByRole('button', { name: COPY.CRM_DISCONNECT }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: COPY.CRM_DISCONNECT }));
      expect(await screen.findByText(COPY.CRM_OFF('Twenty'))).toBeTruthy();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith(COPY.CRM_DISCONNECTED('Twenty'));
      expect((screen.getByLabelText(COPY.CRM_ADDRESS_LABEL) as HTMLInputElement).value).toBe(ADDRESS);
      expect((screen.getByLabelText(COPY.CRM_KEY_LABEL) as HTMLInputElement).value).toBe('');
      expect(screen.getByRole('button', { name: COPY.CRM_CONNECT_AGAIN })).toBeTruthy();
      expect(screen.queryByRole('button', { name: COPY.CRM_CONNECT })).toBeNull();
    });

    it('a refusal keeps the summary and says why in the command’s own words, never that Twenty was too slow (T6 M2)', async () => {
      const user = userEvent.setup();
      render(<CrmPanel admin connection={connection({ matched: true })} kind="twenty" />);
      const tryIt = async () => {
        await user.click(screen.getByRole('button', { name: COPY.CRM_DISCONNECT }));
        await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: COPY.CRM_DISCONNECT }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        return screen.getByRole('alert').textContent;
      };
      // Disconnect never asks Twenty: an unavailable answer is the server's, as it says.
      disconnect.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: COPY.ACTION_FAILED });
      expect(await tryIt()).toBe(COPY.ACTION_FAILED);
      disconnect.mockResolvedValueOnce({ ok: false, error: 'not_found', message: COPY.GONE });
      expect(await tryIt()).toBe(COPY.GONE);
      // No answer at all: the server couldn't be reached.
      disconnect.mockRejectedValueOnce(new Error('network'));
      expect(await tryIt()).toBe(COPY.ACTION_FAILED);
      expect(screen.queryByText(COPY.CRM_TOO_SLOW('Twenty'))).toBeNull();
      expect(screen.getByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    });

    it('a refused key offers Disconnect too, with the same question, so a Twenty that is gone is no dead end (ruling F5)', async () => {
      disconnect.mockResolvedValue({ ok: true });
      const user = userEvent.setup();
      render(<CrmPanel admin connection={connection({ status: 'needs_key', matched: true })} kind="twenty" />);
      expect(screen.getByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeTruthy();
      await user.click(screen.getByRole('button', { name: COPY.CRM_DISCONNECT }));
      const dialog = within(await screen.findByRole('dialog'));
      expect(dialog.getByText(COPY.CRM_DISCONNECT_TITLE('Twenty'))).toBeTruthy();
      expect(dialog.getByText(COPY.CRM_DISCONNECT_TEXT('Twenty', COPY.TWENTY_FIELD_LABEL))).toBeTruthy();
      await user.click(dialog.getByRole('button', { name: COPY.CRM_DISCONNECT }));
      expect(await screen.findByText(COPY.CRM_OFF('Twenty'))).toBeTruthy();
      expect(disconnect).toHaveBeenCalledTimes(1);
      expect(toast.success).toHaveBeenCalledWith(COPY.CRM_DISCONNECTED('Twenty'));
      expect(screen.queryByText(COPY.CRM_KEY_REFUSED('Twenty'))).toBeNull();
      expect(screen.getByRole('button', { name: COPY.CRM_CONNECT_AGAIN })).toBeTruthy();
      // Off, there is nothing left to disconnect; before any connection neither.
      expect(screen.queryByRole('button', { name: COPY.CRM_DISCONNECT })).toBeNull();
      cleanup();
      render(<CrmPanel admin connection={null} kind="twenty" />);
      expect(screen.queryByRole('button', { name: COPY.CRM_DISCONNECT })).toBeNull();
    });

    it('on Twenty’s panel, a disconnected HubSpot is a first connect for Twenty, with the intro, not HubSpot’s off line', () => {
      render(<CrmPanel admin connection={{ kind: 'hubspot', baseUrl: 'https://app.hubspot.com/contacts/1', keyLast4: 'h987', status: 'off', matched: true }} kind="twenty" />);
      expect(screen.getByText(COPY.CRM_INTRO)).toBeTruthy();
      expect(screen.queryByText(COPY.HUBSPOT_OFF)).toBeNull();
      expect((screen.getByLabelText(COPY.CRM_ADDRESS_LABEL) as HTMLInputElement).value).toBe('');
      expect(screen.getByRole('button', { name: COPY.CRM_CONNECT })).toBeTruthy();
      expect(screen.queryByRole('button', { name: COPY.CRM_CONNECT_AGAIN })).toBeNull();
    });

    it('on Twenty’s panel, a HubSpot that is connected is not Twenty’s: the form of a first connect', () => {
      render(<CrmPanel admin connection={{ kind: 'hubspot', baseUrl: 'https://app.hubspot.com/contacts/1', keyLast4: 'h987', status: 'needs_key', matched: true }} kind="twenty" />);
      expect(screen.getByText(COPY.CRM_INTRO)).toBeTruthy();
      expect(screen.queryByRole('button', { name: COPY.CRM_DISCONNECT })).toBeNull();
    });

    it('a disconnected connection opens on the form with the address filled; a key at the same address returns to the summary', async () => {
      connect.mockResolvedValue({ ok: true, setup: setup('present'), matched: true });
      const user = userEvent.setup();
      render(<CrmPanel admin connection={connection({ status: 'off', matched: true })} kind="twenty" />);
      expect(screen.getByText(COPY.CRM_OFF('Twenty'))).toBeTruthy();
      expect((screen.getByLabelText(COPY.CRM_ADDRESS_LABEL) as HTMLInputElement).value).toBe(ADDRESS);
      await user.type(screen.getByLabelText(COPY.CRM_KEY_LABEL), 'new-key-abcd');
      await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT_AGAIN }));
      expect(await screen.findByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
      expect(connect).toHaveBeenCalledWith({ kind: 'twenty', baseUrl: ADDRESS, key: 'new-key-abcd' });
      expect(screen.getByText(COPY.CRM_KEY_SHOWN('abcd'))).toBeTruthy();
      expect(screen.queryByText(COPY.CRM_OFF('Twenty'))).toBeNull();
      expect(candidates).not.toHaveBeenCalled();
    });
  });
});
