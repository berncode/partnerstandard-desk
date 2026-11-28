import { COPY } from '@partner-desk/copy';
import { OPERATING_MODEL_ORDER } from '@partner-desk/method';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ModelLoader, modelFor } from './model-loader';
import { StackLoading } from '@/ui/loading';

/** The four models are the only addresses. */
export async function generateStaticParams() {
  return OPERATING_MODEL_ORDER.map((category) => ({ category }));
}

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const model = modelFor((await params).category);
  return { title: model ? COPY.OPERATING_MODEL_NAME(model.title) : COPY.NAV_OPERATING_MODELS };
}

/** One operating model, read only. The session and the address are read inside the Suspense child. */
export default function OperatingModelPage({ params }: { params: Promise<{ category: string }> }) {
  return (
    <Suspense fallback={<StackLoading count={4} />}>
      <ModelLoader params={params} />
    </Suspense>
  );
}
