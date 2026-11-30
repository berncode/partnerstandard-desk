import { COPY } from '@partner-desk/copy';
import { Shapes } from 'lucide-react';
import { Suspense } from 'react';
import { ModelsLoader } from './models-loader';
import { StackLoading } from '@/ui/loading';
import { PageHeader } from '@/ui/page-header';

export const metadata = { title: COPY.NAV_OPERATING_MODELS };

/** Strategy's Operating models: PartnerStandard's four models, the same in every company, read only. */
export default function OperatingModelsPage() {
  return (
    <div>
      <PageHeader
        icon={<Shapes className="h-3.5 w-3.5" />}
        title={COPY.NAV_OPERATING_MODELS}
        subtitle={COPY.OPERATING_MODELS_SUBTITLE}
      />
      <Suspense fallback={<StackLoading count={4} />}>
        <ModelsLoader />
      </Suspense>
    </div>
  );
}
