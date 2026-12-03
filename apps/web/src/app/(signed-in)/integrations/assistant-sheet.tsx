'use client';

import { COPY } from '@partner-desk/copy';
import { ConnectedAgents } from './agents-list';
import { AgentsUnavailable, ConnectorAddress, waitingFact, type AgentsPanelProps } from './agents-panel';
import type { LogoName } from './integration-logo';
import { ASSISTANT_NAMES, assistantOf, type AssistantId } from './integrations-model';
import { Steps } from './through-sheet';

/**
 * Each AI assistant's row and side panel: its name and logo, its sentence, how the intro names it, its step 2, who may add
 * Desk where its maker limits it, and its skills line.
 */
type Assistant = { name: string; logo: LogoName; text: string; who: string; add: string; only?: string; skills: string };
const named = (id: Exclude<AssistantId, 'another-assistant'>, logo: LogoName, add: string, rest: Partial<Assistant> = {}): Assistant => ({
  name: ASSISTANT_NAMES[id], logo, text: COPY.INTEGRATION_ASSISTANT_TEXT(ASSISTANT_NAMES[id]), who: ASSISTANT_NAMES[id], add,
  skills: COPY.INTEGRATION_SKILLS_OTHER, ...rest,
});
export const ASSISTANTS: Record<AssistantId, Assistant> = {
  claude: named('claude', 'claude', COPY.INTEGRATION_STEP_ADD_CLAUDE, { skills: COPY.INTEGRATION_SKILLS_CLAUDE }),
  chatgpt: named('chatgpt', 'openai', COPY.INTEGRATION_STEP_ADD_CHATGPT, { only: COPY.INTEGRATION_WHO_CHATGPT }),
  gemini: named('gemini', 'gemini', COPY.INTEGRATION_STEP_ADD_GEMINI, { only: COPY.INTEGRATION_WHO_GEMINI }),
  grok: named('grok', 'grok', COPY.INTEGRATION_STEP_ADD_GROK, { only: COPY.INTEGRATION_WHO_GROK }),
  'grok-bot': named('grok-bot', 'grokbot', COPY.INTEGRATION_STEP_ADD_GROK_BOT),
  'another-assistant': {
    name: COPY.INTEGRATION_ANOTHER_ASSISTANT, logo: 'assistant', text: COPY.INTEGRATION_ANOTHER_ASSISTANT_TEXT, who: COPY.INTEGRATION_YOUR_ASSISTANT,
    add: COPY.INTEGRATION_STEP_ADD_OTHER, skills: COPY.INTEGRATION_SKILLS_OTHER,
  },
};

/**
 * One AI assistant's side panel: what adding Desk does, the connector address, three steps (none without an address
 * to add) and who may add Desk where its maker limits it, the person's agents of that assistant with Turn off, and the line on the skills. `agents` null: the lists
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
      {agents.connectorUrl && assistant.only && <p className="text-[13px] text-ink-2">{assistant.only}</p>}
      <ConnectedAgents initial={agents.agents} timeZone={agents.timeZone} only={(agent) => assistantOf(agent.appName) === id}
        waiting={(agent) => waitingFact(agents.proposalsWaiting, agents.makerKeys.apps[agent.clientId])} />
      <p className="text-[13px] text-ink-2">{assistant.skills}</p>
    </div>
  );
}
