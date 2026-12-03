'use client';

import { COPY, copyFor, CRM_NAMES, INTEGRATION_TOOLS } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useLayoutEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import type { StorageKind } from '@/storage-kind';
import { SidePanel, SidePanelContent } from '@/ui/side-panel';
import type { AgentsPanelProps } from './agents-panel';
import { ApiSheet } from './api-sheet';
import { ASSISTANTS, AssistantSheet } from './assistant-sheet';
import type { CrmPanelConnection } from './crm-data';
import { CrmSheet } from './crm-sheet';
import type { LogoName } from './integration-logo';
import { IntegrationRow } from './integration-row';
import {
  apiStatus, assistantStatus, builtInRows, crmRowStatus, hashTarget, throughTools, type AssistantId, type RowId, type RowStatus, type ToolId,
} from './integrations-model';
import { ThroughSheet } from './through-sheet';

export interface IntegrationsViewProps {
  storage: StorageKind;
  googleSignIn: boolean;
  /** Server-drawn, passed in: today's <Storage session /> and the sign-in panel's lines. */
  storagePanel: ReactNode;
  signInPanel: ReactNode;
  agents: AgentsPanelProps | null;
  crm: { admin: boolean; connection: CrmPanelConnection | null | undefined }; // undefined: couldn't be read
}

interface Row { id: RowId; logo: LogoName; name: string; text: string; status: RowStatus | null; action: string }
interface Section { id: 'built-in' | 'assistants' | 'in-desk' | 'through'; title: string; line: string; rows: Row[] }

// [builder's call] Always on in the brand tone, as Connected, for every built-in row, Test storage too (the plan names
// the tone for Always on, not for test storage). Costs if wrong: a test account sees a green chip for memory storage.
const ALWAYS_ON: RowStatus = { text: COPY.INTEGRATION_ALWAYS_ON, tone: 'brand' };
const ASSISTANT_IDS: readonly AssistantId[] = ['claude', 'chatgpt', 'another-assistant'];

/** The storage row, named and worded by where the work lives. */
const STORAGE_ROW: Record<StorageKind, { name: string; text: string; logo: LogoName }> = {
  google: { name: COPY.INTEGRATION_GOOGLE_DRIVE, text: COPY.INTEGRATION_GOOGLE_DRIVE_TEXT, logo: 'googledrive' },
  database: { name: COPY.INTEGRATION_DATABASE, text: COPY.INTEGRATION_DATABASE_TEXT, logo: 'database' },
  memory: { name: COPY.INTEGRATION_TEST_STORAGE, text: COPY.SETTINGS_STORAGE_TEST, logo: 'test' },
};

const TOOL_LOGO: Record<ToolId, LogoName> = { granola: 'granola', orbit: 'orbit', 'web-search': 'web', 'another-crm': 'crm' };

/**
 * The statuses with nothing to manage yet: the row offers Connect. Anything else (connected, half set up, off, a count) is
 * Manage. [builder's call] Told apart by the status's text, the model's own words, rather than a kind beside it in the
 * model. Costs if wrong: a status reworded in the copy but not here would offer Manage where Connect fits.
 */
const NOTHING_YET: readonly string[] = [COPY.INTEGRATION_NOT_CONNECTED, COPY.INTEGRATION_NOT_SET_UP, COPY.INTEGRATION_UNAVAILABLE];
const connectOrManage = (status: RowStatus): string => (NOTHING_YET.includes(status.text) ? COPY.INTEGRATION_CONNECT : COPY.INTEGRATION_MANAGE);

/** The page's sections and their rows, from what the server read. */
function sectionsOf({ storage, googleSignIn, agents, crm }: IntegrationsViewProps): Section[] {
  const words = copyFor(storage);
  const api = apiStatus(agents ? { keys: agents.keys.length, webhooks: agents.webhooks.length } : null);
  return [
    {
      id: 'built-in', title: COPY.INTEGRATIONS_BUILT_IN, line: COPY.INTEGRATIONS_BUILT_IN_LINE,
      rows: builtInRows(storage, googleSignIn).map((id): Row => (id === 'google-sign-in'
        ? { id, logo: 'google', name: COPY.INTEGRATION_GOOGLE_SIGN_IN, text: words.INTEGRATION_GOOGLE_SIGN_IN_TEXT, status: ALWAYS_ON, action: COPY.INTEGRATION_VIEW }
        : { id, ...STORAGE_ROW[storage], status: ALWAYS_ON, action: COPY.INTEGRATION_VIEW })),
    },
    {
      id: 'assistants', title: COPY.INTEGRATIONS_ASSISTANTS, line: COPY.INTEGRATIONS_ASSISTANTS_LINE,
      rows: ASSISTANT_IDS.map((id): Row => {
        const status = assistantStatus(agents?.agents ?? null, id);
        const { name, logo, text } = ASSISTANTS[id];
        return { id, logo, name, text, status, action: connectOrManage(status) };
      }),
    },
    {
      id: 'in-desk', title: COPY.INTEGRATIONS_IN_DESK, line: COPY.INTEGRATIONS_IN_DESK_LINE,
      rows: [
        ...(['twenty', 'hubspot'] as const).map((kind): Row => {
          const status = crmRowStatus(crm.connection, kind);
          return { id: kind, logo: kind, name: CRM_NAMES[kind], text: COPY.INTEGRATION_CRM_TEXT, status, action: connectOrManage(status) };
        }),
        { id: 'api', logo: 'webhook', name: COPY.INTEGRATION_API, text: COPY.INTEGRATION_API_TEXT, status: api, action: connectOrManage(api) },
      ],
    },
    {
      id: 'through', title: COPY.INTEGRATIONS_THROUGH, line: COPY.INTEGRATIONS_THROUGH_LINE,
      // No status: Desk can't see what is connected to the person's assistant.
      rows: throughTools(crm.connection).flatMap((id): Row[] => {
        const tool = INTEGRATION_TOOLS.find((t) => t.id === id);
        return tool ? [{ id, logo: TOOL_LOGO[id], name: tool.name, text: tool.text, status: null, action: COPY.INTEGRATION_SET_UP }] : [];
      }),
    },
  ];
}

const subscribeNothing = () => () => {};
/**
 * The address's #hash: '' on the server and while hydrating, so hydration matches. On a link inside the app Next sets the
 * address only while the page commits, so a render can still see the page before's; React reads it again once the page
 * has committed and draws again when it changed (useSyncExternalStore's own check). [builder's call] Read this way
 * rather than set into state from an effect, which the lint refuses. Costs if wrong: none known; a hash that changes
 * later, by hand, is read on the next draw only.
 */
const useHash = () => useSyncExternalStore(subscribeNothing, () => window.location.hash, () => '');

/**
 * The Integrations page (design issue 31): four sections of rows, one per tool, and one side panel at a time, opened by
 * a row. Everything that changes a connection happens in a side panel; when it closes, the page is read again, so the
 * statuses and lists are current. A link's #hash opens a row's panel or goes to the assistants until the person opens
 * or closes one, and again once they come back to the page; opening and closing a panel leaves the address as it is.
 */
export function IntegrationsView(props: IntegrationsViewProps) {
  const { storagePanel, signInPanel, agents, crm } = props;
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const sections = sectionsOf(props);
  const rows = sections.flatMap((section) => section.rows);
  const hash = useHash();
  const target = hashTarget(hash, crm.connection);
  // The old Settings links (#crm, #storage) and a row's own id. [builder's call] A row the page doesn't show (Google
  // sign-in on a company server without it, Another CRM while a CRM is connected) opens nothing. Costs if wrong: such a
  // link lands on the page with no panel open.
  const fromHash = target && 'open' in target && rows.some((row) => row.id === target.open) ? target.open : null;
  /** The row the person opened, or null once they closed a panel; undefined until then, while the address decides. */
  const [chosen, setChosen] = useState<RowId | null | undefined>(undefined);
  // Next keeps a page the person left, hidden (React's <Activity>, with cacheComponents), and shows it again with its state
  // on the way back: a closed panel's null would outweigh the link's #crm. So the choice ends when the page is hidden, as
  // Next's guide does for a menu (preserving-ui-state.md), and the address decides again. [builder's call] A panel the
  // person opened is closed on their way back too, unless the link names it (only Back or Forward leaves the page with a
  // panel open). Costs if wrong: they click its row again, and what they typed there is gone.
  useLayoutEffect(() => () => setChosen(undefined), []);
  const open = chosen === undefined ? fromHash : chosen;
  // #agents, the old Settings link to Agents and API: the AI assistants.
  const scrollTo = target && 'scroll' in target ? target.scroll : null;
  useEffect(() => {
    if (scrollTo) document.getElementById(scrollTo)?.scrollIntoView({ block: 'start' });
  }, [scrollTo]);

  // [builder's call] A row opened while the page is read again (after a panel closed) shows its panel once that read is
  // in: each panel starts from what it is given, so it would otherwise start from the read before and stay so. Costs if
  // wrong: such a click opens its panel a moment later, the time of one read. Meanwhile the list says it is busy (aria-busy).
  const current = refreshing ? undefined : rows.find((row) => row.id === open);

  const panelOf = (id: RowId): ReactNode => {
    if (id === 'google-sign-in') return signInPanel;
    if (id === 'storage') return storagePanel;
    if (id === 'claude' || id === 'chatgpt' || id === 'another-assistant') return <AssistantSheet id={id} agents={agents} />;
    if (id === 'twenty' || id === 'hubspot') return <CrmSheet kind={id} crm={crm} onOpen={setChosen} />;
    if (id === 'api') return <ApiSheet agents={agents} />;
    const tool = INTEGRATION_TOOLS.find((t) => t.id === id);
    return tool ? <ThroughSheet tool={tool} agents={agents?.agents ?? null} /> : null;
  };

  return (
    <div className="space-y-4" aria-busy={refreshing || undefined}>
      {sections.map((section) => (
        <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`}
          className="scroll-mt-4 overflow-hidden rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 border-b border-line px-3.5 py-2.5">
            <h2 id={`${section.id}-heading`} className="text-[13px] font-semibold tracking-[-0.005em] text-ink">{section.title}</h2>
            <p className="text-xs text-ink-3">{section.line}</p>
          </div>
          <ul className="divide-y divide-line">
            {section.rows.map((row) => <IntegrationRow key={row.id} {...row} onOpen={() => setChosen(row.id)} />)}
          </ul>
        </section>
      ))}
      <SidePanel open={current !== undefined} onOpenChange={(next) => {
        if (next) return;
        setChosen(null);
        startRefresh(() => router.refresh());
      }}>
        {current && (
          <SidePanelContent title={current.name}>
            {/* Keyed by the row: going from Twenty to HubSpot starts HubSpot's panel fresh. */}
            <Fragment key={current.id}>{panelOf(current.id)}</Fragment>
          </SidePanelContent>
        )}
      </SidePanel>
    </div>
  );
}
