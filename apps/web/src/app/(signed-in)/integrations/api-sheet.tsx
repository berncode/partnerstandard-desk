'use client';

import { AgentsUnavailable, waitingFact, type AgentsPanelProps } from './agents-panel';
import { ApiKeys } from './api-keys-list';
import { Webhooks } from './webhooks-list';

/** Webhooks and API's side panel: the person's API keys and webhooks, as Settings drew them; one line when they couldn't be read. */
export function ApiSheet({ agents }: { agents: AgentsPanelProps | null }) {
  if (!agents) return <AgentsUnavailable />;
  const { keys, webhooks, personName, timeZone, proposalsWaiting, makerKeys, keyLevels } = agents;
  return (
    // [builder's call] The first list's rule would sit right under the panel's header: it goes. Costs if wrong: none, a line.
    <div className="grid min-w-0 gap-3 [&>section:first-child]:border-t-0 [&>section:first-child]:pt-0">
      <ApiKeys initial={keys} personName={personName} timeZone={timeZone} waiting={(key) => waitingFact(proposalsWaiting, makerKeys.keys[key.id])}
        {...(keyLevels ? { levels: keyLevels } : {})} />
      <Webhooks initial={webhooks} timeZone={timeZone} />
    </div>
  );
}
