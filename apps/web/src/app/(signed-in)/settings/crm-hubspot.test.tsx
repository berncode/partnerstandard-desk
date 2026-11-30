// @vitest-environment jsdom
// Settings, CRM, with HubSpot (design-hubspot-connection, "Connecting"): the key alone, the field, the pipelines, the
// stages of the ticked ones, and the partners by the step the field asks for.
import { COPY } from '@partner-desk/copy';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./crm-actions', () => ({
  crmConnectAction: vi.fn(), crmSetUpAction: vi.fn(), crmCandidatesAction: vi.fn(), crmMatchAction: vi.fn(), crmSyncAction: vi.fn(),
  crmSearchCompaniesAction: vi.fn(), crmDisconnectAction: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const { CrmPanel } = await import('./crm-panel');
const actions = await import('./crm-actions');
const connect = vi.mocked(actions.crmConnectAction);
const setUp = vi.mocked(actions.crmSetUpAction);
const candidates = vi.mocked(actions.crmCandidatesAction);
const match = vi.mocked(actions.crmMatchAction);
const search = vi.mocked(actions.crmSearchCompaniesAction);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const HOME = 'https://app-eu1.hubspot.com/contacts/1234567';
const KEY = 'pat-eu1-test-key-9876';
const PIPELINES = [{ id: 'default', label: 'Sales Pipeline', position: 0, isDefault: true }, { id: '9001', label: 'Renewals', position: 1 }];
/** HubSpot's stage values are the pipeline's id and the stage's: never shown, only their labels. Both pipelines have a Closed Won. */
const STAGES = [
  { value: 'default:appointmentscheduled', label: 'Appointment Scheduled', position: 0, pipelineId: 'default', outcome: 'open' as const },
  { value: 'default:closedwon', label: 'Closed Won', position: 1, pipelineId: 'default', outcome: 'won' as const },
  { value: 'default:closedlost', label: 'Closed Lost', position: 2, pipelineId: 'default', outcome: 'lost' as const },
  { value: '9001:11', label: 'Renewal due', position: 3, pipelineId: '9001', outcome: 'open' as const },
  { value: '9001:12', label: 'Closed Won', position: 4, pipelineId: '9001', outcome: 'won' as const },
];
const PROPOSED = { 'default:appointmentscheduled': 'registered', 'default:closedwon': 'won', 'default:closedlost': 'lost', '9001:11': 'registered', '9001:12': 'won' } as const;
type Link = 'present' | 'missing' | 'wrong_type' | 'theirs';
type FieldOf = { name: string; label: string; ours: boolean };
const OURS: FieldOf = { name: 'partnerstandard_desk_partner', label: 'Partner', ours: true };
const THEIRS: FieldOf = { name: 'partner', label: 'Partner', ours: false };
const hubSetup = (partnerLink: Link, partnerField?: FieldOf) => ({
  partnerLink, stages: STAGES, lostStage: true, mayChangeModel: null, pipelines: PIPELINES, ...(partnerField ? { partnerField } : {}),
});
const NORTHWIND = { id: 'x1', name: 'Northwind', website: '' };
const found = (over: Partial<{
  field: FieldOf; partnerStep: 'none' | 'choices'; choices: { value: string; label: string; hidden: boolean }[]; partners: unknown[];
  pipelines: { ticked: string[]; forNew: string | null }; partnersNow: Record<string, string>;
}> = {}) => ({
  ok: true as const, setup: hubSetup('present', over.field ?? OURS), pipelines: PIPELINES, stages: STAGES,
  proposed: PROPOSED as Record<string, 'registered' | 'won' | 'lost' | null>, partnerStep: over.partnerStep ?? 'none' as const, choices: over.choices ?? [],
  partners: (over.partners ?? []) as never,
  // Before a match the command proposes HubSpot's own pipeline only, ticked and for new deals (Ruling 29).
  current: { stages: {}, partners: over.partnersNow ?? {}, pipelines: over.pipelines ?? { ticked: ['default'], forNew: 'default' } } as never,
  more: false,
});
const hubConnection = (over: Partial<{ status: 'active' | 'needs_key' | 'off'; matched: boolean }> = {}) => ({
  kind: 'hubspot' as const, baseUrl: HOME, keyLast4: '9876', status: 'active' as const, matched: false, ...over,
});
const selected = (name: string) => (screen.getByLabelText(name) as HTMLSelectElement).selectedOptions[0]?.textContent;

async function pickHubSpotAndConnect(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: 'HubSpot' }));
  await user.type(screen.getByLabelText(COPY.HUBSPOT_KEY_LABEL), KEY);
  await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT }));
}

describe('CrmPanel with HubSpot', () => {
  it('connects HubSpot with a key and shows the field to add', async () => {
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} />);
    await user.click(screen.getByRole('radio', { name: 'HubSpot' }));
    // HubSpot shows only its key, its hint and Connect: no address to type.
    expect(screen.queryByLabelText(COPY.CRM_ADDRESS_LABEL)).toBeNull();
    expect(screen.queryByText(COPY.CRM_KEY_HINT)).toBeNull();
    expect(screen.getByText(COPY.HUBSPOT_KEY_HINT)).toBeTruthy();
    expect(screen.getByLabelText(COPY.HUBSPOT_KEY_LABEL).getAttribute('type')).toBe('password');

    // A refused key says so at the key.
    connect.mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.HUBSPOT_RIGHT_MISSING('crm.objects.deals.write'), fieldErrors: { key: COPY.HUBSPOT_RIGHT_MISSING('crm.objects.deals.write') } });
    await user.type(screen.getByLabelText(COPY.HUBSPOT_KEY_LABEL), KEY);
    await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT }));
    expect(await screen.findByText(COPY.HUBSPOT_RIGHT_MISSING('crm.objects.deals.write'))).toBeTruthy();
    expect(connect).toHaveBeenCalledWith({ kind: 'hubspot', key: KEY });

    connect.mockResolvedValueOnce({ ok: true, setup: hubSetup('missing'), matched: false });
    await user.click(screen.getByRole('button', { name: COPY.CRM_CONNECT }));
    expect(await screen.findByText(COPY.CRM_PREVIEW_TITLE('HubSpot'))).toBeTruthy();
    expect(screen.getByText(COPY.HUBSPOT_PREVIEW_FIELD('Partner'))).toBeTruthy();
    // No Lost to offer: HubSpot has it in every pipeline.
    expect(screen.queryByLabelText(COPY.CRM_PREVIEW_LOST)).toBeNull();
    expect(screen.queryByDisplayValue(KEY)).toBeNull();

    setUp.mockResolvedValue({ ok: true, setup: hubSetup('present', OURS) });
    candidates.mockResolvedValue(found());
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(setUp).toHaveBeenCalledWith({ lostStage: false, field: { make: 'Partner' } });
    expect(screen.getByText(COPY.CRM_FIELD_THERE('HubSpot', 'Partner'))).toBeTruthy();
  });

  it('Desk’s own field there already: no preview, straight to the pipelines and stages', async () => {
    connect.mockResolvedValue({ ok: true, setup: hubSetup('present', OURS), matched: false });
    candidates.mockResolvedValue(found());
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} />);
    await pickHubSpotAndConnect(user);
    expect(await screen.findByText(COPY.HUBSPOT_PIPELINES_TITLE)).toBeTruthy();
    expect(screen.getByText(COPY.CRM_FIELD_THERE('HubSpot', 'Partner'))).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_PREVIEW_TITLE('HubSpot'))).toBeNull();
    expect(setUp).not.toHaveBeenCalled();
  });

  it('offers Use this field or Make a new field for the account’s dropdown, and sends the name typed', async () => {
    connect.mockResolvedValue({ ok: true, setup: hubSetup('theirs', THEIRS), matched: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} />);
    await pickHubSpotAndConnect(user);
    expect(await screen.findByText(COPY.HUBSPOT_FIELD_THEIRS)).toBeTruthy();
    const use = screen.getByRole('radio', { name: COPY.HUBSPOT_FIELD_USE }) as HTMLInputElement;
    const make = screen.getByRole('radio', { name: COPY.HUBSPOT_FIELD_MAKE }) as HTMLInputElement;
    expect([use.checked, make.checked]).toEqual([true, false]);
    expect(screen.queryByLabelText(COPY.HUBSPOT_FIELD_NAME)).toBeNull();

    // A new field: its name is needed before anything is asked.
    await user.click(make);
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(screen.getByText(COPY.REQUIRED(COPY.HUBSPOT_FIELD_NAME))).toBeTruthy();
    expect(setUp).not.toHaveBeenCalled();

    // A name HubSpot has already: said under the name box.
    setUp.mockResolvedValueOnce({ ok: false, error: 'invalid', message: COPY.HUBSPOT_FIELD_NAME_TAKEN('Deal source'), fieldErrors: { field: COPY.HUBSPOT_FIELD_NAME_TAKEN('Deal source') } });
    await user.type(screen.getByLabelText(COPY.HUBSPOT_FIELD_NAME), '  Deal source ');
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(await screen.findByText(COPY.HUBSPOT_FIELD_NAME_TAKEN('Deal source'))).toBeTruthy();
    expect(screen.getByLabelText(COPY.HUBSPOT_FIELD_NAME).getAttribute('aria-describedby')).toBeTruthy();
    expect(setUp).toHaveBeenLastCalledWith({ lostStage: false, field: { make: 'Deal source' } });

    // Their own field after all: by its internal name; nothing is made.
    setUp.mockResolvedValueOnce({ ok: true, setup: hubSetup('present', THEIRS) });
    candidates.mockResolvedValue(found({ field: THEIRS, partnerStep: 'choices', choices: [], partners: [] }));
    await user.click(screen.getByRole('radio', { name: COPY.HUBSPOT_FIELD_USE }));
    expect(screen.queryByLabelText(COPY.HUBSPOT_FIELD_NAME)).toBeNull();
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(await screen.findByText(COPY.CRM_STAGES_TITLE)).toBeTruthy();
    expect(setUp).toHaveBeenLastCalledWith({ lostStage: false, field: { use: 'partner' } });
  });

  it('a field named Partner of another kind: a new field, with the name typed; HubSpot’s refusals at the field or as a line', async () => {
    connect.mockResolvedValue({ ok: true, setup: hubSetup('wrong_type', { name: 'partner', label: 'Partner', ours: false }), matched: false });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} />);
    await pickHubSpotAndConnect(user);
    expect(await screen.findByText(COPY.HUBSPOT_FIELD_OTHER_KIND)).toBeTruthy();
    expect(screen.queryByRole('radio', { name: COPY.HUBSPOT_FIELD_USE })).toBeNull();
    // A key that may not change deal properties: the right it lacks, under the name box. Never Twenty's steps by hand.
    setUp.mockResolvedValueOnce({ ok: false, error: 'forbidden', message: COPY.HUBSPOT_RIGHT_MISSING('crm.schemas.deals.write'), fieldErrors: { field: COPY.HUBSPOT_RIGHT_MISSING('crm.schemas.deals.write') } });
    await user.type(screen.getByLabelText(COPY.HUBSPOT_FIELD_NAME), 'Partner company');
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(await screen.findByText(COPY.HUBSPOT_RIGHT_MISSING('crm.schemas.deals.write'))).toBeTruthy();
    expect(setUp).toHaveBeenLastCalledWith({ lostStage: false, field: { make: 'Partner company' } });
    // A refused key with no right named: the line, not the steps to do by hand.
    setUp.mockResolvedValueOnce({ ok: false, error: 'forbidden', message: COPY.CRM_KEY_REFUSED('HubSpot') });
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', COPY.CRM_KEY_REFUSED('HubSpot'));
    expect(screen.queryByText(COPY.CRM_BY_HAND)).toBeNull();
    expect(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') })).toBeTruthy();
  });

  it('no partner yet: HubSpot can’t make an empty dropdown, and the line says so', async () => {
    connect.mockResolvedValue({ ok: true, setup: hubSetup('missing'), matched: false });
    setUp.mockResolvedValue({ ok: false, error: 'invalid', message: COPY.HUBSPOT_NO_PARTNERS('Partner'), fieldErrors: { field: COPY.HUBSPOT_NO_PARTNERS('Partner') } });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} />);
    await pickHubSpotAndConnect(user);
    await user.click(await screen.findByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', COPY.HUBSPOT_NO_PARTNERS('Partner'));
  });

  it('names the field by the name typed: on the match step and in Disconnect’s question (fix wave F5)', async () => {
    const dealSource: FieldOf = { name: 'partnerstandard_desk_partner', label: 'Deal source', ours: true };
    connect.mockResolvedValue({ ok: true, setup: hubSetup('theirs', THEIRS), matched: false });
    setUp.mockResolvedValue({ ok: true, setup: hubSetup('present', dealSource) });
    candidates.mockResolvedValue(found({ field: dealSource }));
    match.mockResolvedValue({ ok: true, firstRead: { deals: 0, problems: 0 } });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} />);
    await pickHubSpotAndConnect(user);
    await user.click(await screen.findByRole('radio', { name: COPY.HUBSPOT_FIELD_MAKE }));
    await user.type(screen.getByLabelText(COPY.HUBSPOT_FIELD_NAME), 'Deal source');
    await user.click(screen.getByRole('button', { name: COPY.CRM_SET_UP('HubSpot') }));
    expect(await screen.findByText(COPY.CRM_FIELD_THERE('HubSpot', 'Deal source'))).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_FIELD_THERE('HubSpot', 'Partner'))).toBeNull();
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    await user.click(await screen.findByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    expect(await screen.findByText(COPY.CRM_CONNECTED('HubSpot'))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: COPY.CRM_DISCONNECT }));
    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByText(COPY.CRM_DISCONNECT_TEXT('HubSpot', 'Deal source'))).toBeTruthy();
  });

  it('ticks pipelines and shows only their stages', async () => {
    candidates.mockResolvedValue(found({ pipelines: { ticked: ['default'], forNew: 'default' } }));
    match.mockResolvedValue({ ok: true, firstRead: { deals: 1, problems: 0 } });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={hubConnection()} />);
    const pipelines = within(await screen.findByRole('region', { name: COPY.HUBSPOT_PIPELINES_TITLE }));
    expect(pipelines.getByText(COPY.HUBSPOT_PIPELINES_INTRO)).toBeTruthy();
    const sales = pipelines.getByRole('checkbox', { name: 'Sales Pipeline' }) as HTMLInputElement;
    const renewals = pipelines.getByRole('checkbox', { name: 'Renewals' }) as HTMLInputElement;
    expect([sales.checked, renewals.checked]).toEqual([true, false]);
    // "New deals go here" among the ticked ones only.
    expect(pipelines.getAllByRole('radio', { name: COPY.HUBSPOT_PIPELINE_FOR_NEW })).toHaveLength(1);

    const stages = () => within(screen.getByRole('region', { name: COPY.CRM_STAGES_TITLE }));
    expect(stages().getByText('Sales Pipeline')).toBeTruthy();
    expect(stages().queryByText('Renewals')).toBeNull();
    expect(stages().queryByText('Renewal due')).toBeNull();
    expect(selected('Sales Pipeline Appointment Scheduled')).toBe('Registered');
    expect(selected('Sales Pipeline Closed Won')).toBe('Won');
    // The stage's label, never HubSpot's value for it.
    expect(screen.queryByText(/default:|9001:/)).toBeNull();

    // Renewals ticked: its stages under its name, and it takes the new deals; Sales Pipeline unticked: its stages go.
    await user.click(renewals);
    expect(stages().getByText('Renewals')).toBeTruthy();
    expect(selected('Renewals Renewal due')).toBe('Registered');
    await user.click(within(renewals.closest('li') as HTMLElement).getByRole('radio', { name: COPY.HUBSPOT_PIPELINE_FOR_NEW }));
    await user.click(sales);
    expect(stages().queryByText('Sales Pipeline')).toBeNull();
    expect(stages().queryByText('Appointment Scheduled')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Renewals Closed Won'), 'Lost');

    // None ticked: refused at the pipelines, and the partners wait.
    await user.click(renewals);
    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    expect(pipelines.getByText(COPY.HUBSPOT_PIPELINES_NONE)).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_PARTNERS_TITLE)).toBeNull();
    await user.click(renewals);
    expect(pipelines.queryByText(COPY.HUBSPOT_PIPELINES_NONE)).toBeNull();
    // Ticked again, the one left takes the new deals.
    expect((within(renewals.closest('li') as HTMLElement).getByRole('radio', { name: COPY.HUBSPOT_PIPELINE_FOR_NEW }) as HTMLInputElement).checked).toBe(true);

    await user.click(screen.getByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    // Desk's own field: no partner to match.
    expect(await screen.findByText(COPY.HUBSPOT_PARTNERS_OURS('Partner'))).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: /Northwind/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    await waitFor(() => expect(match).toHaveBeenCalledTimes(1));
    expect(match).toHaveBeenCalledWith({
      stages: [{ crmValue: '9001:11', crmLabel: 'Renewal due', desk: 'registered' }, { crmValue: '9001:12', crmLabel: 'Closed Won', desk: 'lost' }],
      partners: [],
      pipelines: [{ crmId: '9001', crmName: 'Renewals', forNew: true }],
    });
    expect(await screen.findByText(COPY.CRM_CONNECTED('HubSpot'))).toBeTruthy();
    expect(screen.getByText(COPY.CRM_FIRST_READ('HubSpot', 1, 0))).toBeTruthy();
  });

  it('a refusal at the pipelines from HubSpot’s side shows at the pipelines', async () => {
    candidates.mockResolvedValue(found());
    match.mockResolvedValue({ ok: false, error: 'invalid', message: COPY.HUBSPOT_PIPELINES_NONE, fieldErrors: { pipelines: COPY.HUBSPOT_PIPELINES_NONE } });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={hubConnection()} />);
    await user.click(await screen.findByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    await user.click(await screen.findByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    const pipelines = within(screen.getByRole('region', { name: COPY.HUBSPOT_PIPELINES_TITLE }));
    expect(await pipelines.findByText(COPY.HUBSPOT_PIPELINES_NONE)).toBeTruthy();
    // As proposed before a match: HubSpot's own pipeline only, for new deals (Ruling 29).
    expect((match.mock.calls[0]?.[0] as { pipelines: unknown }).pipelines).toEqual([{ crmId: 'default', crmName: 'Sales Pipeline', forNew: true }]);
  });

  it('matches partners to the account’s choices, New choice first', async () => {
    const choices = [{ value: 'x1', label: 'Northwind', hidden: false }, { value: 'x2', label: 'Old', hidden: true }];
    candidates.mockResolvedValue(found({
      field: THEIRS, partnerStep: 'choices', choices,
      partners: [
        { accountId: 'ac_1', company: 'Northwind', website: 'northwind.example', proposal: NORTHWIND, candidates: [] },
        { accountId: 'ac_2', company: 'Contoso Group', website: '', proposal: null, candidates: [] },
      ],
      // A saved value the proposal doesn't take: the proposal wins.
      partnersNow: { ac_2: 'x2' },
    }));
    const user = userEvent.setup();
    render(<CrmPanel admin connection={hubConnection()} />);
    await user.click(await screen.findByRole('button', { name: COPY.CRM_STAGES_SAVE }));
    expect(await screen.findByText(COPY.HUBSPOT_PARTNERS_INTRO)).toBeTruthy();
    expect(screen.getByText(COPY.HUBSPOT_PARTNERS_SHARED)).toBeTruthy();
    expect(selected('Northwind')).toBe('Northwind');
    expect(selected('Contoso Group')).toBe(COPY.HUBSPOT_NEW_CHOICE);
    expect(Array.from((screen.getByLabelText('Contoso Group') as HTMLSelectElement).options).map((o) => o.textContent)).toEqual([COPY.HUBSPOT_NEW_CHOICE, 'Northwind', 'Old']);
    // No search: the choices are the account's, all of them here.
    expect(screen.queryByRole('searchbox')).toBeNull();

    // HubSpot has the name already as a choice: refused at the partners, in the command's words.
    const taken = COPY.HUBSPOT_CHOICE_TAKEN('Contoso Group');
    match.mockResolvedValueOnce({ ok: false, error: 'invalid', message: taken, fieldErrors: { partners: taken } });
    await user.click(screen.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    const partners = within(screen.getByRole('region', { name: COPY.CRM_PARTNERS_TITLE }));
    expect(await partners.findByText(taken)).toBeTruthy();
    expect(match.mock.calls[0]?.[0]).toMatchObject({
      partners: [{ crmCompanyId: 'x1', crmName: 'Northwind', accountId: 'ac_1' }, { crmCompanyId: 'ac_2', crmName: '', accountId: 'ac_2' }],
    });

    match.mockResolvedValueOnce({ ok: true, firstRead: { deals: 3, problems: 0 } });
    await user.selectOptions(screen.getByLabelText('Contoso Group'), 'Old');
    await user.click(screen.getByRole('button', { name: COPY.CRM_PARTNERS_SAVE }));
    expect(await screen.findByText(COPY.CRM_FIRST_READ('HubSpot', 3, 0))).toBeTruthy();
    expect((match.mock.calls[1]?.[0] as { partners: unknown }).partners).toEqual([
      { crmCompanyId: 'x1', crmName: 'Northwind', accountId: 'ac_1' }, { crmCompanyId: 'x2', crmName: 'Old', accountId: 'ac_2' },
    ]);
    expect(search).not.toHaveBeenCalled();
  });

  it('a key HubSpot no longer accepts: the form with HubSpot picked and its key empty, and Disconnect beside Connect', () => {
    render(<CrmPanel admin connection={hubConnection({ status: 'needs_key', matched: true })} />);
    expect(screen.getByText(COPY.CRM_KEY_REFUSED('HubSpot'))).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'HubSpot' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(COPY.HUBSPOT_KEY_LABEL) as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText(COPY.CRM_ADDRESS_LABEL)).toBeNull();
    expect(screen.getByRole('button', { name: COPY.CRM_DISCONNECT })).toBeTruthy();
    expect(candidates).not.toHaveBeenCalled();
  });

  it('a new key for the same account returns to the summary, with the home its Connect answered as the link', async () => {
    connect.mockResolvedValue({ ok: true, setup: hubSetup('present', OURS), matched: true, home: HOME });
    const user = userEvent.setup();
    render(<CrmPanel admin connection={null} />);
    await pickHubSpotAndConnect(user);
    expect(await screen.findByText(COPY.CRM_CONNECTED('HubSpot'))).toBeTruthy();
    expect(screen.getByRole('link', { name: HOME }).getAttribute('href')).toBe(HOME);
    expect(screen.getByText(COPY.CRM_KEY_SHOWN('9876'))).toBeTruthy();
    expect(candidates).not.toHaveBeenCalled();
  });

  it('the other CRM picked on the form starts from its own fields: no HubSpot home as Twenty’s address, no key carried over', async () => {
    const user = userEvent.setup();
    render(<CrmPanel admin connection={hubConnection({ status: 'off', matched: true })} />);
    // HubSpot's own words: a Service Key of the same account, no address (fix wave F6).
    expect(screen.getByText(COPY.HUBSPOT_OFF)).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_OFF('HubSpot'))).toBeNull();
    await user.type(screen.getByLabelText(COPY.HUBSPOT_KEY_LABEL), KEY);
    await user.click(screen.getByRole('radio', { name: 'Twenty' }));
    expect((screen.getByLabelText(COPY.CRM_ADDRESS_LABEL) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(COPY.CRM_KEY_LABEL) as HTMLInputElement).value).toBe('');
    await user.click(screen.getByRole('radio', { name: 'HubSpot' }));
    expect((screen.getByLabelText(COPY.HUBSPOT_KEY_LABEL) as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: COPY.CRM_CONNECT_AGAIN })).toBeTruthy();
  });

  it('an unavailable answer that isn’t HubSpot’s own text reads as too slow; HubSpot’s unreachable line stays', async () => {
    candidates.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: 'Something took too long.' });
    const { unmount } = render(<CrmPanel admin connection={hubConnection()} />);
    expect(await screen.findByText(COPY.CRM_TOO_SLOW('HubSpot'))).toBeTruthy();
    unmount();
    candidates.mockResolvedValueOnce({ ok: false, error: 'unavailable', message: COPY.HUBSPOT_UNREACHABLE });
    render(<CrmPanel admin connection={hubConnection()} />);
    expect(await screen.findByText(COPY.HUBSPOT_UNREACHABLE)).toBeTruthy();
    expect(screen.queryByText(COPY.CRM_TOO_SLOW('HubSpot'))).toBeNull();
  });
});
