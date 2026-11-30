import { COPY } from '@partner-desk/copy';
import { Users } from 'lucide-react';
import { Suspense } from 'react';
import { PartnersLoader } from './partners-loader';
import { ListLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';
import { WithStorage } from '@/with-storage';

export const metadata = { title: COPY.PARTNERS_TITLE };
// Saving a change to Google can take a while (Recruitment's rule for every page that saves).
export const maxDuration = 60;

export default function PartnersPage() {
  return (
    <Suspense fallback={<ListLoading title={<PageHeader icon={<Users className="h-3.5 w-3.5" />} title={COPY.PARTNERS_TITLE} />} />}>
      <WithStorage><PartnersLoader /></WithStorage>
    </Suspense>
  );
}
