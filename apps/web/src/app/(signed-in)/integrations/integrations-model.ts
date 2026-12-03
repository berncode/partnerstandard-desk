import { levelAtLeast, type AgentLevel } from '@partner-desk/commands';
import type { CrmKind } from '@partner-desk/core';
import { COPY, INTEGRATION_TOOLS } from '@partner-desk/copy';
import type { AgentGrant } from '@partner-desk/platform';
import type { StorageKind } from '@/storage-kind';
import type { ChipTone } from '@/ui/chip';
import type { CrmPanelConnection } from './crm-data';

// The rules of the Integrations page (design issue 31): which row an assistant lands on, what each row's status says and
// what a link's #hash opens. Pure: no React, no I/O. The page (task 6) builds on it.

export type AssistantId = 'claude' | 'chatgpt' | 'gemini' | 'grok' | 'grok-bot' | 'another-assistant';
export type ToolId = (typeof INTEGRATION_TOOLS)[number]['id'];
export type RowId = 'google-sign-in' | 'storage' | AssistantId | CrmKind | 'api' | ToolId;
/**
 * What a row's status means, beside its words: `nothing`, not connected or set up yet; `on`, connected or in use;
 * `attention`, connected with something to fix or finish; `off`, turned off; `unavailable`, it couldn't be read. It picks
 * the row's action (rowAction), so a status can be reworded without changing what the row offers.
 */
export type RowStatusKind = 'nothing' | 'on' | 'attention' | 'off' | 'unavailable';
export interface RowStatus { kind: RowStatusKind; text: string; tone: ChipTone }

export const ASSISTANT_IDS: readonly AssistantId[] = ['claude', 'chatgpt', 'gemini', 'grok', 'grok-bot', 'another-assistant'];
const CRM_KINDS: readonly CrmKind[] = ['twenty', 'hubspot'];
const ROW_IDS: readonly RowId[] = [
  'google-sign-in', 'storage', ...ASSISTANT_IDS, ...CRM_KINDS, 'api', ...INTEGRATION_TOOLS.map((t) => t.id),
];

const UNAVAILABLE: RowStatus = { kind: 'unavailable', text: COPY.INTEGRATION_UNAVAILABLE, tone: 'danger' };
const NOT_CONNECTED: RowStatus = { kind: 'nothing', text: COPY.INTEGRATION_NOT_CONNECTED, tone: 'neutral' };
const CONNECTED: RowStatus = { kind: 'on', text: COPY.INTEGRATION_CONNECTED, tone: 'brand' };

/**
 * The row an app lands on, by the name it registered with. [builder's call] Matching by name is a guess: an assistant that
 * registers under another name lands on "Another assistant". Costs if wrong: a row shows "Not connected" for an app that
 * works; the grant still shows in the panel's list.
 */
export function assistantOf(appName: string): AssistantId {
  const name = appName.toLowerCase();
  if (name.includes('claude')) return 'claude';
  if (name.includes('chatgpt') || name.includes('openai')) return 'chatgpt';
  if (name.includes('gemini')) return 'gemini';
  // [builder's call] "grok" as a word of its own, so ngrok (a tunnel) and Grokipedia aren't Grok; Grok Bot, xAI's other
  // product, first. Costs if wrong: a name such as "SuperGrok" lands on Another assistant until it is matched here.
  if (/(^|[^a-z])grok[\s_-]*bot(?![a-z])/.test(name)) return 'grok-bot';
  if (/(^|[^a-z])grok(?![a-z])/.test(name)) return 'grok';
  return 'another-assistant';
}

/** The named assistants' names, as their rows and sentences show them. */
export const ASSISTANT_NAMES: Record<Exclude<AssistantId, 'another-assistant'>, string> = {
  claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok', 'grok-bot': 'Grok Bot',
};

/** What a sentence calls the assistant: its row's name, the name it registered with, or "your assistant". */
export function assistantName(appName: string): string {
  const id = assistantOf(appName);
  if (id !== 'another-assistant') return ASSISTANT_NAMES[id];
  return appName.trim() || COPY.INTEGRATION_YOUR_ASSISTANT;
}

/** The Built in rows: Drive carries Google sign-in with it; a company server shows it only when it turned sign-in on. */
export function builtInRows(storage: StorageKind, googleSignIn: boolean): Array<'google-sign-in' | 'storage'> {
  return storage === 'google' || googleSignIn ? ['google-sign-in', 'storage'] : ['storage'];
}

export function assistantStatus(agents: AgentGrant[] | null, id: AssistantId): RowStatus {
  if (!agents) return UNAVAILABLE;
  return agents.some((a) => assistantOf(a.appName) === id) ? CONNECTED : NOT_CONNECTED;
}

/** The CRM Desk is bound to: an active one or one that needs a new key. A CRM that is turned off binds nothing. */
export function crmLocked(connection: CrmPanelConnection | null): CrmKind | null {
  return connection && connection.status !== 'off' ? connection.kind : null;
}

/** `undefined`: the connection couldn't be read. */
export function crmRowStatus(connection: CrmPanelConnection | null | undefined, kind: CrmKind): RowStatus {
  if (connection === undefined) return UNAVAILABLE;
  if (!connection || connection.kind !== kind) return NOT_CONNECTED;
  if (connection.status === 'needs_key') return { kind: 'attention', text: COPY.INTEGRATION_NEW_KEY, tone: 'warn' };
  if (connection.status === 'off') return { kind: 'off', text: COPY.INTEGRATION_TURNED_OFF, tone: 'neutral' };
  return connection.matched ? CONNECTED : { kind: 'attention', text: COPY.INTEGRATION_FINISH, tone: 'warn' };
}

export function apiStatus(data: { keys: number; webhooks: number } | null): RowStatus {
  if (!data) return UNAVAILABLE;
  if (data.keys === 0 && data.webhooks === 0) return { kind: 'nothing', text: COPY.INTEGRATION_NOT_SET_UP, tone: 'neutral' };
  return { kind: 'on', text: COPY.INTEGRATION_API_COUNT(data.keys, data.webhooks), tone: 'brand' };
}

/**
 * A row's action: Connect while there is nothing yet, Manage once there is something (half set up and turned off too),
 * and View where the person can only look: a status that couldn't be read, whose panel says something went wrong, or a
 * tool they can't change (`canChange` false: a CRM, for someone who isn't an admin).
 */
export function rowAction(status: RowStatus, canChange: boolean): string {
  if (!canChange || status.kind === 'unavailable') return COPY.INTEGRATION_VIEW;
  return status.kind === 'nothing' ? COPY.INTEGRATION_CONNECT : COPY.INTEGRATION_MANAGE;
}

/** Step 1 of a tool's panel ("Add Desk to your AI assistant"), judged by the app with the highest level. */
export function stepOne(agents: AgentGrant[] | null, floor: AgentLevel):
  | { state: 'done'; assistant: string } | { state: 'low'; level: AgentLevel } | { state: 'none' } {
  let best: AgentGrant | null = null;
  for (const agent of agents ?? []) if (!best || (levelAtLeast(agent.level, best.level) && !levelAtLeast(best.level, agent.level))) best = agent;
  if (!best) return { state: 'none' };
  return levelAtLeast(best.level, floor) ? { state: 'done', assistant: assistantName(best.appName) } : { state: 'low', level: floor };
}

/**
 * The tools shown under "Through your AI assistant". [builder's call] When the CRM status couldn't be read (`undefined`)
 * all four stay, Another CRM too. Costs if wrong: the row shows next to a connected CRM, for as long as the read fails.
 */
export function throughTools(connection: CrmPanelConnection | null | undefined): ToolId[] {
  const locked = connection !== undefined && crmLocked(connection) !== null;
  return INTEGRATION_TOOLS.map((t) => t.id).filter((id) => !(locked && id === 'another-crm'));
}

/** What a link's #hash opens: the old Settings links (#crm, #storage, #agents) and a row's own id. */
export function hashTarget(hash: string, connection: CrmPanelConnection | null | undefined):
  | { open: RowId } | { scroll: 'assistants' } | null {
  const key = hash.replace(/^#/, '');
  if (key === 'crm') return { open: connection ? connection.kind : 'twenty' };
  if (key === 'agents') return { scroll: 'assistants' };
  return (ROW_IDS as readonly string[]).includes(key) ? { open: key as RowId } : null;
}
