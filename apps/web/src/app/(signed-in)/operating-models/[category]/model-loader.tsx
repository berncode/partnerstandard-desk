import { OPERATING_MODEL_ORDER, OPERATING_MODELS } from '@partner-desk/method';
import { notFound } from 'next/navigation';
import { ModelPage } from '@/operating-models/model-page';
import { requireOwner } from '@/server/runtime';

/** A segment that names one of the four models, or null. */
export function modelFor(category: string) {
  const known = (OPERATING_MODEL_ORDER as readonly string[]).find((c) => c === category);
  return known ? OPERATING_MODELS[known as (typeof OPERATING_MODEL_ORDER)[number]] : null;
}

/**
 * One model behind the sign-in: a signed-out visit goes to sign-in. The page has answered another segment with the
 * not-found page already; the check here only narrows the model.
 */
export async function ModelLoader({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params;
  await requireOwner(`/operating-models/${category}`);
  const model = modelFor(category);
  if (!model) notFound();
  return <ModelPage model={model} />;
}
