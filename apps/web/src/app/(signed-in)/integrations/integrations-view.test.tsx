// @vitest-environment jsdom
import { COPY, INTEGRATION_TOOLS } from '@partner-desk/copy';
import type { AgentGrant, ApiKeyInfo } from '@partner-desk/platform';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, useInsertionEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentsPanelProps } from './agents-panel';
import type { CrmPanelConnection } from './crm-data';

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('./agents-actions', () => ({
  createApiKey: vi.fn(), turnOffApiKey: vi.fn(), turnOffAgent: vi.fn(), addWebhook: vi.fn(), webhookDeliveries: vi.fn(), sendWebhookTest: vi.fn(),
  turnWebhookOff: vi.fn(), turnWebhookOn: vi.fn(), removeWebhook: vi.fn(), sendWebhookAgain: vi.fn(),
}));
vi.mock('./crm-actions', () => ({
  crmConnectAction: vi.fn(), crmSetUpAction: vi.fn(), crmCandidatesAction: vi.fn(), crmMatchAction: vi.fn(), crmSyncAction: vi.fn(),
  crmSearchCompaniesAction: vi.fn(), crmDisconnectAction: vi.fn(),
}));

const { IntegrationsView } = await import('./integrations-view');
type Props = Parameters<typeof IntegrationsView>[0];

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
});

const AT = '2026-11-01T09:00:00.000Z';
const agent = (clientId: string, appName: string, level: AgentGrant['level'] = 'change'): AgentGrant => ({ clientId, appName, level, allowedAt: AT, lastUsedAt: null });
const key = (id: string): ApiKeyInfo => ({ id, name: `n8n ${id}`, level: 'read', prefix: 'pd_abcde', createdAt: AT, lastUsedAt: null });
const webhook = { id: 'wh_1', url: 'https://hooks.example.com/in', events: ['partner.signed' as const], status: 'active' as const, createdAt: AT, deliveries: [] };
const agentsData = (over: Partial<AgentsPanelProps> = {}): AgentsPanelProps => ({
  connectorUrl: 'https://desk.example/mcp', personName: 'Anna', timeZone: 'Europe/Berlin', agents: [], keys: [], webhooks: [],
  proposalsWaiting: {}, makerKeys: { apps: {}, keys: {} }, ...over,
});
const connection = (kind: CrmPanelConnection['kind'], over: Partial<CrmPanelConnection> = {}): CrmPanelConnection => ({
  kind, baseUrl: kind === 'hubspot' ? 'https://app.hubspot.com/contacts/1' : 'https://crm.example.com', keyLast4: 'abcd', status: 'active', matched: true, ...over,
});
const props = (over: Partial<Props> = {}): Props => ({
  storage: 'google', googleSignIn: true, storagePanel: <p>The storage lines</p>, signInPanel: <p>The sign-in lines</p>,
  agents: agentsData(), crm: { admin: true, connection: null }, ...over,
});

/** Sets the address during the commit, as Next's router does on a link inside the app (in a useInsertionEffect). */
function SoftNavigation({ to }: { to: string }) {
  useInsertionEffect(() => window.history.pushState(null, '', to), [to]);
  return null;
}

/** Whether an element's text is cut: a truncate or line-clamp on it or on a parent, up to its row. */
function cut(element: HTMLElement): boolean {
  for (let at: HTMLElement | null = element; at && at.tagName !== 'LI'; at = at.parentElement) {
    if (/\btruncate\b|line-clamp/.test(at.className)) return true;
  }
  return false;
}

describe('IntegrationsView', () => {
  it('lists the four sections with their rows, sentences in full and statuses', () => {
    // Hosted, Claude connected, HubSpot active and matched, 2 keys and 1 webhook.
    render(<IntegrationsView {...props({
      agents: agentsData({ agents: [agent('c_claude', 'Claude')], keys: [key('k1'), key('k2')], webhooks: [webhook] }),
      crm: { admin: true, connection: connection('hubspot') },
    })} />);
    expect(screen.getByRole('region', { name: 'Built in' })).toHaveTextContent('Google sign-in');
    expect(screen.getByRole('region', { name: 'Built in' })).toHaveTextContent('Google Drive');
    expect(within(screen.getByRole('region', { name: 'AI assistants' })).getByRole('button', { name: 'Manage Claude' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect ChatGPT' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect Another assistant' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Manage HubSpot' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect Twenty' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Connect in Desk' })).toHaveTextContent('2 keys, 1 webhook');
    expect(screen.getByRole('button', { name: 'Manage Webhooks and API' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set up Granola' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set up Another CRM' })).toBeNull(); // a CRM is connected
    // Built in says Always on; a tool through the assistant shows no status, since Desk can't see it.
    expect(within(screen.getByRole('region', { name: 'Built in' })).getAllByText('Always on')).toHaveLength(2);
    expect(screen.getByRole('region', { name: 'Through your AI assistant' })).not.toHaveTextContent(COPY.INTEGRATION_NOT_CONNECTED);
    // Every row's name and sentence in full (ruling R3: the status chip keeps its own truncate).
    const texts = [
      'Google sign-in', COPY.INTEGRATION_GOOGLE_SIGN_IN_TEXT, 'Google Drive', COPY.INTEGRATION_GOOGLE_DRIVE_TEXT,
      'Claude', COPY.INTEGRATION_ASSISTANT_TEXT('Claude'), 'ChatGPT', COPY.INTEGRATION_ASSISTANT_TEXT('ChatGPT'),
      COPY.INTEGRATION_ANOTHER_ASSISTANT, COPY.INTEGRATION_ANOTHER_ASSISTANT_TEXT, 'Twenty', 'HubSpot', COPY.INTEGRATION_API, COPY.INTEGRATION_API_TEXT,
      ...INTEGRATION_TOOLS.filter((t) => t.id !== 'another-crm').flatMap((t) => [t.name, t.text]),
    ];
    for (const text of texts) expect(cut(screen.getByText(text)), text).toBe(false);
    for (const sentence of screen.getAllByText(COPY.INTEGRATION_CRM_TEXT)) expect(cut(sentence)).toBe(false);
  });

  it('names the storage row by where the work lives, and shows Another CRM while no CRM is connected', () => {
    const { unmount } = render(<IntegrationsView {...props({ storage: 'database', googleSignIn: false })} />);
    const builtIn = screen.getByRole('region', { name: 'Built in' });
    expect(within(builtIn).getByText(COPY.INTEGRATION_DATABASE)).toBeTruthy();
    expect(within(builtIn).getByText(COPY.INTEGRATION_DATABASE_TEXT)).toBeTruthy();
    expect(builtIn).not.toHaveTextContent('Google');
    expect(screen.getByRole('button', { name: 'Set up Another CRM' })).toBeTruthy();
    unmount();

    render(<IntegrationsView {...props({ storage: 'memory', googleSignIn: false })} />);
    expect(screen.getByRole('button', { name: `View ${COPY.INTEGRATION_TEST_STORAGE}` })).toBeTruthy();
    expect(screen.getByText(COPY.SETTINGS_STORAGE_TEST)).toBeTruthy();
  });

  it('opens Twenty with the one-CRM line while HubSpot is connected, and goes on to HubSpot', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props({ crm: { admin: true, connection: connection('hubspot') } })} />);
    await user.click(screen.getByRole('button', { name: 'Connect Twenty' }));
    const panel = screen.getByRole('dialog', { name: 'Twenty' });
    expect(within(panel).getByText('PartnerStandard Desk connects one CRM at a time. HubSpot is connected now.')).toBeTruthy();
    expect(within(panel).queryByLabelText(COPY.CRM_ADDRESS_LABEL)).toBeNull();
    await user.click(within(panel).getByRole('button', { name: 'Open HubSpot' }));
    expect(screen.getByRole('dialog', { name: 'HubSpot' })).toBeTruthy();
    // Going from one tool to the other isn't a close: nothing is read again yet.
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it('shows Claude’s steps with the address, and only Claude’s agents', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props({ agents: agentsData({ agents: [agent('c_code', 'Claude Code (partner-desk)'), agent('c_gpt', 'ChatGPT')] }) })} />);
    expect(screen.getByRole('button', { name: 'Manage ChatGPT' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Manage Claude' }));
    const panel = screen.getByRole('dialog', { name: 'Claude' });
    expect(within(panel).getByText(COPY.INTEGRATION_ASSISTANT_INTRO('Claude'))).toBeTruthy();
    expect(within(panel).getByText('https://desk.example/mcp')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: COPY.AGENTS_COPY_ADDRESS })).toBeTruthy();
    for (const step of [COPY.INTEGRATION_STEP_COPY, COPY.INTEGRATION_STEP_ADD_CLAUDE, COPY.INTEGRATION_STEP_ALLOW]) expect(within(panel).getByText(step)).toBeTruthy();
    expect(within(panel).getByText(COPY.INTEGRATION_SKILLS_CLAUDE)).toBeTruthy();
    // Ruling R4: the agents are the Connected agents subsection's list; the steps are a list too.
    const connected = within(panel).getByRole('region', { name: COPY.AGENTS_CONNECTED });
    expect(within(connected).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('Claude Code (partner-desk)')]);
  });

  it('shows ChatGPT’s own step and the other skills line', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props()} />);
    await user.click(screen.getByRole('button', { name: 'Connect ChatGPT' }));
    const panel = screen.getByRole('dialog', { name: 'ChatGPT' });
    expect(within(panel).getByText(COPY.INTEGRATION_STEP_ADD_CHATGPT)).toBeTruthy();
    expect(within(panel).getByText(COPY.INTEGRATION_SKILLS_OTHER)).toBeTruthy();
    expect(within(panel).getByText(COPY.AGENTS_NONE)).toBeTruthy();
  });

  it('lists Claude, ChatGPT, Gemini, Grok, Grok Bot and Another assistant, in that order', () => {
    render(<IntegrationsView {...props()} />);
    const assistants = screen.getByRole('region', { name: 'AI assistants' });
    expect(within(assistants).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(
      ['Claude', 'ChatGPT', 'Gemini', 'Grok', 'Grok Bot', COPY.INTEGRATION_ANOTHER_ASSISTANT].map((name) => `Connect ${name}`),
    );
  });

  it('shows each assistant’s own step and, where its maker limits it, who can add Desk', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props()} />);
    const cases: Array<[string, string, string | null]> = [
      ['ChatGPT', COPY.INTEGRATION_STEP_ADD_CHATGPT, COPY.INTEGRATION_WHO_CHATGPT],
      ['Gemini', COPY.INTEGRATION_STEP_ADD_GEMINI, COPY.INTEGRATION_WHO_GEMINI],
      ['Grok', COPY.INTEGRATION_STEP_ADD_GROK, COPY.INTEGRATION_WHO_GROK],
      ['Grok Bot', COPY.INTEGRATION_STEP_ADD_GROK_BOT, null],
      ['Claude', COPY.INTEGRATION_STEP_ADD_CLAUDE, null],
    ];
    for (const [name, step, who] of cases) {
      await user.click(screen.getByRole('button', { name: `Connect ${name}` }));
      const panel = screen.getByRole('dialog', { name });
      expect(within(panel).getByText(COPY.INTEGRATION_ASSISTANT_INTRO(name))).toBeTruthy();
      expect(within(panel).getByText(step)).toBeTruthy();
      if (who) expect(within(panel).getByText(who)).toBeTruthy();
      else for (const line of [COPY.INTEGRATION_WHO_CHATGPT, COPY.INTEGRATION_WHO_GEMINI, COPY.INTEGRATION_WHO_GROK]) expect(within(panel).queryByText(line)).toBeNull();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('says when the agents can’t be read, and the rest still works', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props({ agents: null })} />);
    expect(screen.getByRole('region', { name: 'AI assistants' })).toHaveTextContent('Can’t be read now');
    expect(screen.getByRole('region', { name: 'Connect in Desk' })).toHaveTextContent('Can’t be read now');
    // Rows that can't be read offer View: their panels say something went wrong, there is nothing to connect yet.
    for (const name of ['ChatGPT', COPY.INTEGRATION_ANOTHER_ASSISTANT]) expect(screen.getByRole('button', { name: `View ${name}` })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'View Claude' }));
    expect(screen.getByRole('status')).toHaveTextContent(COPY.AGENTS_LOAD_FAILED);
    await user.click(screen.getByRole('button', { name: COPY.CLOSE }));
    await user.click(screen.getByRole('button', { name: 'View Webhooks and API' }));
    expect(within(screen.getByRole('dialog', { name: COPY.INTEGRATION_API })).getByRole('status')).toHaveTextContent(COPY.AGENTS_LOAD_FAILED);
    await user.click(screen.getByRole('button', { name: COPY.CLOSE }));
    await user.click(screen.getByRole('button', { name: 'Connect Twenty' }));
    expect(within(screen.getByRole('dialog', { name: 'Twenty' })).getByLabelText(COPY.CRM_ADDRESS_LABEL)).toBeTruthy();
  });

  it('without https, the assistant panel says so and shows no steps', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props({ agents: agentsData({ connectorUrl: null }) })} />);
    await user.click(screen.getByRole('button', { name: 'Connect Claude' }));
    const panel = screen.getByRole('dialog', { name: 'Claude' });
    expect(within(panel).getByText(COPY.AGENTS_CONNECT_NEEDS_HTTPS)).toBeTruthy();
    expect(within(panel).queryByText(COPY.INTEGRATION_STEP_COPY)).toBeNull();
    expect(within(panel).queryByRole('button', { name: COPY.AGENTS_COPY_ADDRESS })).toBeNull();
  });

  it('for a partner manager, shows the CRM status and that only an admin changes it', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props({
      agents: agentsData({ agents: [agent('c_claude', 'Claude')] }), crm: { admin: false, connection: connection('twenty', { matched: false }) },
    })} />);
    expect(screen.getByRole('region', { name: 'Connect in Desk' })).toHaveTextContent(COPY.INTEGRATION_FINISH);
    // View on both CRM rows, connected or not: only an admin changes the CRM. The person's own tools keep their actions.
    expect(screen.getByRole('button', { name: 'View HubSpot' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^(Connect|Manage) (Twenty|HubSpot)$/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Manage Claude' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect ChatGPT' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect Webhooks and API' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'View Twenty' }));
    const panel = screen.getByRole('dialog', { name: 'Twenty' });
    expect(within(panel).getByText(COPY.SETTINGS_ADMIN_ONLY)).toBeTruthy();
    expect(within(panel).queryByLabelText(COPY.CRM_ADDRESS_LABEL)).toBeNull();
  });

  it('says so in the CRM panels when the connection can’t be read', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props({ crm: { admin: true, connection: undefined } })} />);
    expect(screen.getByRole('region', { name: 'Connect in Desk' })).toHaveTextContent('Can’t be read now');
    // View, not Connect: an admin can't connect from a panel that says something went wrong.
    expect(screen.getByRole('button', { name: 'View Twenty' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'View HubSpot' }));
    expect(within(screen.getByRole('dialog', { name: 'HubSpot' })).getByText(COPY.SETTINGS_WRONG)).toBeTruthy();
  });

  it('opens the CRM from #crm and scrolls to the assistants from #agents', async () => {
    window.history.replaceState(null, '', '/integrations#crm');
    const first = render(<IntegrationsView {...props({ crm: { admin: true, connection: connection('hubspot') } })} />);
    expect(await screen.findByRole('dialog', { name: 'HubSpot' })).toBeTruthy();
    first.unmount();

    window.history.replaceState(null, '', '/integrations#crm');
    const second = render(<IntegrationsView {...props()} />);
    expect(await screen.findByRole('dialog', { name: 'Twenty' })).toBeTruthy();
    second.unmount();

    const scrolled: Element[] = [];
    const before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) { scrolled.push(this); };
    try {
      window.history.replaceState(null, '', '/integrations#agents');
      render(<IntegrationsView {...props()} />);
      expect(scrolled).toEqual([screen.getByRole('region', { name: 'AI assistants' })]);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      Element.prototype.scrollIntoView = before;
    }
  });

  it('opens the CRM from #crm also when the address gets it only during the commit, as on a link inside the app', async () => {
    window.history.replaceState(null, '', '/deals');
    render(<><IntegrationsView {...props()} /><SoftNavigation to="/integrations#crm" /></>);
    expect(await screen.findByRole('dialog', { name: 'Twenty' })).toBeTruthy();
  });

  it('opens the CRM from #crm on a page kept from an earlier visit, after a panel was opened and closed there', async () => {
    // Next keeps a page the person left, hidden in an <Activity>, and shows it again on the way back, its state kept.
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/integrations');
    const { rerender } = render(<Activity mode="visible"><IntegrationsView {...props()} /></Activity>);
    await user.click(screen.getByRole('button', { name: 'Connect Claude' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Claude' })).getByRole('button', { name: COPY.CLOSE }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // To Deals, and back by its link to the CRM's panel.
    rerender(<Activity mode="hidden"><IntegrationsView {...props()} /></Activity>);
    window.history.pushState(null, '', '/deals');
    window.history.pushState(null, '', '/integrations#crm');
    rerender(<Activity mode="visible"><IntegrationsView {...props()} /></Activity>);
    expect(await screen.findByRole('dialog', { name: 'Twenty' })).toBeTruthy();
  });

  it('opens a row from its own #id, and nothing for a row the page doesn’t show', async () => {
    window.history.replaceState(null, '', '/integrations#granola');
    const first = render(<IntegrationsView {...props()} />);
    expect(await screen.findByRole('dialog', { name: 'Granola' })).toBeTruthy();
    first.unmount();

    window.history.replaceState(null, '', '/integrations#google-sign-in');
    render(<IntegrationsView {...props({ storage: 'database', googleSignIn: false })} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('reads the page again when a side panel closes', async () => {
    const user = userEvent.setup();
    render(<IntegrationsView {...props()} />);
    await user.click(screen.getByRole('button', { name: 'View Google sign-in' }));
    const panel = screen.getByRole('dialog', { name: 'Google sign-in' });
    expect(within(panel).getByText('The sign-in lines')).toBeTruthy();
    await user.click(within(panel).getByRole('button', { name: COPY.CLOSE }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.refresh).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'View Google Drive' }));
    expect(within(screen.getByRole('dialog', { name: 'Google Drive' })).getByText('The storage lines')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });

  it('opens a row clicked while the page is read again once that read is in, from what it read', async () => {
    let finish = () => {};
    router.refresh.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const user = userEvent.setup();
    const { rerender } = render(<IntegrationsView {...props()} />);
    await user.click(screen.getByRole('button', { name: 'Connect Twenty' }));
    // Twenty gets connected in its panel, then the panel closes: the page is read again.
    await user.click(within(screen.getByRole('dialog', { name: 'Twenty' })).getByRole('button', { name: COPY.CLOSE }));
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // Opened again before the read is in: the panel waits for it, so it doesn't start from what the page had before.
    await user.click(screen.getByRole('button', { name: 'Connect Twenty' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<IntegrationsView {...props({ crm: { admin: true, connection: connection('twenty') } })} />);
    await act(async () => finish());
    const panel = await screen.findByRole('dialog', { name: 'Twenty' });
    expect(within(panel).getByText(COPY.CRM_CONNECTED('Twenty'))).toBeTruthy();
    expect(within(panel).queryByLabelText(COPY.CRM_ADDRESS_LABEL)).toBeNull();
  });
});
