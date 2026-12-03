import { COPY } from '@partner-desk/copy';
import { Settings as SettingsIcon } from 'lucide-react';
import { Suspense } from 'react';
import { ForwardOldLinks } from './forward-old-links';
import { SettingsSections } from './settings-sections';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.SETTINGS_TITLE };
// The company name and the timezone are saved through server actions on this page (Recruitment's rule for every page that saves).
export const maxDuration = 60;

/**
 * The settings page: Google only, inside the app frame. Where the work is stored, the CRM and the agents are on
 * Integrations (design issue 31); an old link to one of them goes on there before the panels stream in.
 * [builder's call] `ForwardOldLinks` sits outside the Suspense, in the page's frame, so an old link goes on without
 * waiting for the panels' reads. Costs if wrong: little; inside, the same forward would come only after those reads.
 */
export default function SettingsPage() {
  return (
    <div>
      <ForwardOldLinks />
      <PageHeader icon={<SettingsIcon className="h-3.5 w-3.5" />} title={COPY.SETTINGS_TITLE} />
      <div className="w-full max-w-3xl">
        <Suspense fallback={<StackLoading />}>
          <WithStorage><SettingsSections /></WithStorage>
        </Suspense>
      </div>
    </div>
  );
}
