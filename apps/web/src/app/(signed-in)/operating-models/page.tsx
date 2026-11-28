import { COPY } from '@partner-desk/copy';
import { Suspense } from 'react';
import { ModelsLoader } from './models-loader';
import { StackLoading } from '@/ui/loading';

export const metadata = { title: COPY.NAV_OPERATING_MODELS };

/** Strategy's Operating models: PartnerStandard's four models, the same in every company, read only. */
export default function OperatingModelsPage() {
  return (
    <div className="grid gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight">{COPY.NAV_OPERATING_MODELS}</h1>
        <p className="mt-1 text-sm text-ink-3">{COPY.OPERATING_MODELS_SUBTITLE}</p>
      </div>
      <Suspense fallback={<StackLoading count={4} />}>
        <ModelsLoader />
      </Suspense>
    </div>
  );
}
