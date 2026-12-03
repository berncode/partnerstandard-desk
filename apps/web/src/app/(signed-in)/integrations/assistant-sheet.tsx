'use client';

import { COPY } from '@partner-desk/copy';
import { ConnectedAgents } from './agents-list';
import { AgentsUnavailable, ConnectorAddress, waitingFact, type AgentsPanelProps } from './agents-panel';
import type { LogoName } from './integration-logo';
import { assistantOf, type AssistantId } from './integrations-model';
import { Steps } from './through-sheet';

/** Each AI assistant's row and side panel: its name and logo, its sentence, how the intro names it, its step 2 and its skills line. */
export const ASSISTANTS: Record<AssistantId, { name: string; logo: LogoName; text: string; who: string; add: string; skills: string }> = {
  claude: {
    name: 'Claude', logo: 'claude', text: COPY.INTEGRATION_ASSISTANT_TEXT('Claude'), who: 'Claude',
    add: COPY.INTEGRATION_STEP_ADD_CLAUDE, skills: COPY.INTEGRATION_SKILLS_CLAUDE,
  },
  chatgpt: {
    name: 'ChatGPT', logo: 'openai', text: COPY.INTEGRATION_ASSISTANT_TEXT('ChatGPT'), who: 'ChatGPT',
    add: COPY.INTEGRATION_STEP_ADD_CHATGPT, skills: COPY.INTEGRATION_SKILLS_OTHER,
  },
  'another-assistant': {
    name: COPY.INTEGRATION_ANOTHER_ASSISTANT, logo: 'assistant', text: COPY.INTEGRATION_ANOTHER_ASSISTANT_TEXT, who: COPY.INTEGRATION_YOUR_ASSISTANT,
    add: COPY.INTEGRATION_STEP_ADD_OTHER, skills: COPY.INTEGRATION_SKILLS_OTHER,
  },
};

/**
 * One AI assistant's side panel: what adding Desk does, the connector address, three steps (none without an address
 * to add), the person's agents of that assistant with Turn off, and the line on the skills. `agents` null: the lists
 * couldn't be read, and the panel says only that.
 */
export function AssistantSheet({ id, agents }: { id: AssistantId; agents: AgentsPanelProps | null }) {
  if (!agents) return <AgentsUnavailable />;
  const assistant = ASSISTANTS[id];
  return (
    <div className="grid min-w-0 gap-4">
      <p className="text-sm text-ink">{COPY.INTEGRATION_ASSISTANT_INTRO(assistant.who)}</p>
      <ConnectorAddress connectorUrl={agents.connectorUrl} />
      {agents.connectorUrl && <Steps steps={[{ text: COPY.INTEGRATION_STEP_COPY }, { text: assistant.add }, { text: COPY.INTEGRATION_STEP_ALLOW }]} />}
      <ConnectedAgents initial={agents.agents} timeZone={agents.timeZone} only={(agent) => assistantOf(agent.appName) === id}
        waiting={(agent) => waitingFact(agents.proposalsWaiting, agents.makerKeys.apps[agent.clientId])} />
      <p className="text-[13px] text-ink-2">{assistant.skills}</p>
    </div>
  );
}
