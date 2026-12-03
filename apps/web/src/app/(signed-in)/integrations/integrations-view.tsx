'use client';

import { COPY, copyFor, CRM_NAMES, INTEGRATION_TOOLS } from '@partner-desk/copy';
import { useRouter } from 'next/navigation';
import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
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

const ALWAYS_ON: RowStatus = { text: COPY.INTEGRATION_ALWAYS_ON, tone: 'brand' };
const ASSISTANT_IDS: readonly AssistantId[] = ['claude', 'chatgpt', 'another-assistant'];

/** The storage row, named and worded by where the work lives. */
const STORAGE_ROW: Record<StorageKind, { name: string; text: string; logo: LogoName }> = {
  google: { name: COPY.INTEGRATION_GOOGLE_DRIVE, text: COPY.INTEGRATION_GOOGLE_DRIVE_TEXT, logo: 'googledrive' },
  database: { name: COPY.INTEGRATION_DATABASE, text: COPY.INTEGRATION_DATABASE_TEXT, logo: 'database' },
  memory: { name: COPY.INTEGRATION_TEST_STORAGE, text: COPY.SETTINGS_STORAGE_TEST, logo: 'test' },
};

const TOOL_LOGO: Record<ToolId, LogoName> = { granola: 'granola', orbit: 'orbit', 'web-search': 'web', 'another-crm': 'crm' };

/** The statuses with nothing to manage yet: the row offers Connect. Anything else (connected, half set up, off, a count) is Manage. */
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
/** False on the server and while hydrating, true afterwards (guided-flow.tsx's way): the address is read only then. */
const useHydrated = () => useSyncExternalStore(subscribeNothing, () => true, () => false);

/**
 * The Integrations page (design issue 31): four sections of rows, one per tool, and one side panel at a time, opened by
 * a row. Everything that changes a connection happens in a side panel; when it closes, the page is read again, so the
 * statuses and lists are current. A link's #hash opens a row's panel or goes to the assistants, read once when the page
 * shows; opening and closing a panel leaves the address as it is.
 */
export function IntegrationsView(props: IntegrationsViewProps) {
  // Read during the server's render, the hash would make the first render differ from it: the view starts again
  // from the address once hydrated. A page opened from a link in the app renders hydrated from the start.
  const hydrated = useHydrated();
  return <View key={hydrated ? 'address' : 'first'} {...props} readHash={hydrated} />;
}

function View({ readHash, ...props }: IntegrationsViewProps & { readHash: boolean }) {
  const { storagePanel, signInPanel, agents, crm } = props;
  const router = useRouter();
  const sections = sectionsOf(props);
  const rows = sections.flatMap((section) => section.rows);
  // A link's #hash: the old Settings links (#crm, #storage) and a row's own id. [builder's call] A row the page doesn't
  // show (Google sign-in on a company server without it, Another CRM while a CRM is connected) opens nothing. Costs if
  // wrong: such a link lands on the page with no panel open.
  const [open, setOpen] = useState<RowId | null>(() => {
    const target = readHash ? hashTarget(window.location.hash, crm.connection) : null;
    return target && 'open' in target && rows.some((row) => row.id === target.open) ? target.open : null;
  });
  const current = rows.find((row) => row.id === open);

  // #agents, the old Settings link to Agents and API: the AI assistants.
  useEffect(() => {
    const target = readHash ? hashTarget(window.location.hash, crm.connection) : null;
    if (target && 'scroll' in target) document.getElementById(target.scroll)?.scrollIntoView({ block: 'start' });
    // Once: the address as the page opened, not after each new read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const panelOf = (id: RowId): ReactNode => {
    if (id === 'google-sign-in') return signInPanel;
    if (id === 'storage') return storagePanel;
    if (id === 'claude' || id === 'chatgpt' || id === 'another-assistant') return <AssistantSheet id={id} agents={agents} />;
    if (id === 'twenty' || id === 'hubspot') return <CrmSheet kind={id} crm={crm} onOpen={setOpen} />;
    if (id === 'api') return <ApiSheet agents={agents} />;
    const tool = INTEGRATION_TOOLS.find((t) => t.id === id);
    return tool ? <ThroughSheet tool={tool} agents={agents?.agents ?? null} /> : null;
  };

  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <section key={section.id} id={section.id} aria-labelledby={`${section.id}-heading`}
          className="scroll-mt-4 overflow-hidden rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 border-b border-line px-3.5 py-2.5">
            <h2 id={`${section.id}-heading`} className="text-[13px] font-semibold tracking-[-0.005em] text-ink">{section.title}</h2>
            <p className="text-xs text-ink-3">{section.line}</p>
          </div>
          <ul className="divide-y divide-line">
            {section.rows.map((row) => <IntegrationRow key={row.id} {...row} onOpen={() => setOpen(row.id)} />)}
          </ul>
        </section>
      ))}
      <SidePanel open={current !== undefined} onOpenChange={(next) => {
        if (next) return;
        setOpen(null);
        router.refresh();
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
