import { COPY } from '@partner-desk/copy';
import { OPERATING_MODEL_ORDER } from '@partner-desk/method';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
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

/**
 * One operating model, read only. The address is read here, outside the Suspense (final review C6): another segment
 * calls notFound() in the page, as the migrating-to-cache-components guide says to instead of `dynamicParams = false`
 * (which fails the build under cacheComponents). Found by running the build (Next.js 16.4.6): the answer is still a
 * 200 with the not-found page, since the route is built partly static (partialPrefetching) and its shell streams before
 * the page renders. The session is read inside the Suspense child. [builder's call] So a signed-out visit to another
 * segment gets the not-found page, not the sign-in: the four addresses are public method text. Costs if wrong: one
 * sign-in before the not-found page.
 */
export default async function OperatingModelPage({ params }: { params: Promise<{ category: string }> }) {
  if (!modelFor((await params).category)) notFound();
  return (
    <Suspense fallback={<StackLoading count={4} />}>
      <ModelLoader params={params} />
    </Suspense>
  );
}
