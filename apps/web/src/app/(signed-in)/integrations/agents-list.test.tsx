// @vitest-environment jsdom
import { COPY } from '@partner-desk/copy';
import type { AgentGrant } from '@partner-desk/platform';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./agents-actions', () => ({ turnOffAgent: vi.fn() }));

const { ConnectedAgents } = await import('./agents-list');
const { waitingFact } = await import('./agents-panel');
const actions = await import('./agents-actions');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const grant = (clientId: string, appName: string): AgentGrant => ({
  clientId, appName, level: 'change', allowedAt: '2026-11-01T09:00:00.000Z', lastUsedAt: null,
});
const claude = grant('c_claude', 'Claude');
const gpt = grant('c_gpt', 'ChatGPT');

describe('ConnectedAgents', () => {
  it('shows only the agents `only` accepts, also after turning one off', async () => {
    // Turn off answers with all of the person's agents, ChatGPT included.
    vi.mocked(actions.turnOffAgent).mockResolvedValue({ ok: true, agents: [gpt] });
    const user = userEvent.setup();
    render(<ConnectedAgents initial={[claude, gpt]} timeZone="Europe/Berlin" waiting={() => []} only={(a) => a.appName === 'Claude'} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('ChatGPT')).toBeNull();
    await user.click(screen.getByRole('button', { name: COPY.TURN_OFF_NAMED('Claude') }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: COPY.TURN_OFF }));
    expect(await screen.findByText(COPY.AGENTS_NONE)).toBeVisible();
    expect(screen.queryByText('ChatGPT')).toBeNull();
  });

  it('without `only`, shows every agent', () => {
    render(<ConnectedAgents initial={[claude, gpt]} timeZone="Europe/Berlin" waiting={() => []} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('lists each agent with its level, its dates and Turn off', () => {
    render(<ConnectedAgents initial={[{ ...claude, allowedAt: '2026-11-01T09:00:00.000Z' }]} timeZone="Europe/Berlin" waiting={() => []} />);
    const agent = screen.getByRole('listitem', { name: 'Claude' });
    expect(agent.textContent).toContain(COPY.AGENT_LEVEL_CHANGE);
    expect(agent.textContent).toContain('Allowed 1 Nov 2026');
    expect(agent.textContent).toContain(COPY.AGENTS_NOT_USED);
    expect(within(agent).getByRole('button', { name: COPY.TURN_OFF_NAMED('Claude') })).toBeTruthy();
  });

  it('shows "2 proposals waiting" on Claude’s row and none on an agent without any', () => {
    const proposalsWaiting = { 'app:Claude': 2 };
    const makerKeys: Record<string, string> = { c_claude: 'app:Claude', c_gpt: 'app:ChatGPT' };
    render(<ConnectedAgents initial={[{ ...claude, level: 'propose' }, gpt]} timeZone="Europe/Berlin"
      waiting={(agent) => waitingFact(proposalsWaiting, makerKeys[agent.clientId])} />);
    const row = screen.getByRole('listitem', { name: 'Claude' });
    expect(row.textContent).toContain(COPY.AGENT_LEVEL_PROPOSE);
    expect(row.textContent).toContain('2 proposals waiting');
    expect(screen.getByRole('listitem', { name: 'ChatGPT' }).textContent).not.toContain('waiting');
  });
});
