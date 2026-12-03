import { timeZoneSetting } from '@partner-desk/commands';
import { COPY, copyFor } from '@partner-desk/copy';
import { Plug } from 'lucide-react';
import { Suspense } from 'react';
import { actorFor, companyFor, googleSignInEnabled, requireOwner } from '@/server/runtime';
import { canReconnectGoogle } from '@/storage-kind';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';
import { SettingsConnectionsLine } from '../settings/google-connections';
import { agentsPanelData } from './agents-data';
import { crmPanelData } from './crm-data';
import { IntegrationsView } from './integrations-view';
import { Storage } from './storage-panel';

export const metadata = { title: COPY.INTEGRATIONS_TITLE };
// [builder's call] The side panels connect a CRM, make keys and turn agents off through server actions on this page:
// the same time limit as Settings, where they ran before. Costs if wrong: a slow CRM's first read stops at 60 seconds.
export const maxDuration = 60;

/** The tools that work with PartnerStandard Desk (design issue 31), inside the app frame. */
export default function IntegrationsPage() {
  return (
    <div>
      <PageHeader icon={<Plug className="h-3.5 w-3.5" />} title={COPY.INTEGRATIONS_TITLE} subtitle={COPY.INTEGRATIONS_SUBTITLE} />
      <div className="w-full max-w-3xl">
        <Suspense fallback={<StackLoading />}>
          <WithStorage><Integrations /></WithStorage>
        </Suspense>
      </div>
    </div>
  );
}

/** What Settings read for its three connection panels, from our own records: no call to a CRM or an assistant here. */
async function Integrations() {
  const { session, deps } = await requireOwner('/integrations');
  const { companyId } = await companyFor(session);
  const actor = actorFor(session);
  const zone = await timeZoneSetting(deps, actor, {});
  const timeZone = zone.ok ? zone.value.timeZone : 'Europe/Berlin';
  const agents = await agentsPanelData(session, deps, actor, timeZone);
  // Read for everyone: the status isn't an admin's command. The CRM panel's controls stay an admin's (plan 15).
  const crm = await crmPanelData(deps, actor, companyId);
  const role = session.member?.role;
  const admin = role === undefined || role === 'admin';
  const signInPanel = (
    <div className="space-y-3 text-sm text-ink-2">
      <p>{copyFor(session.storage).INTEGRATION_GOOGLE_SIGN_IN_INTRO}</p>
      {canReconnectGoogle(session.storage) && <SettingsConnectionsLine />}
    </div>
  );
  return (
    <IntegrationsView storage={session.storage} googleSignIn={googleSignInEnabled()} signInPanel={signInPanel}
      storagePanel={<Storage session={session} next="/integrations" />}
      agents={agents} crm={{ admin, connection: crm.ok ? crm.connection : undefined }} />
  );
}
