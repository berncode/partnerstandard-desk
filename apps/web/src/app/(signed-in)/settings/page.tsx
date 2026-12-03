import { COPY } from '@partner-desk/copy';
import { Settings as SettingsIcon } from 'lucide-react';
import { Suspense } from 'react';
import { SettingsSections } from './settings-sections';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.SETTINGS_TITLE };
// The company name and the timezone are saved through server actions on this page (Recruitment's rule for every page that saves).
export const maxDuration = 60;

/** The settings page: Google only, inside the app frame. */
export default function SettingsPage() {
  return (
    <div>
      <PageHeader icon={<SettingsIcon className="h-3.5 w-3.5" />} title={COPY.SETTINGS_TITLE} />
      <div className="w-full max-w-3xl">
        <Suspense fallback={<StackLoading />}>
          <WithStorage><SettingsSections /></WithStorage>
        </Suspense>
      </div>
    </div>
  );
}
