import { ModelList } from '@/operating-models/model-list';
import { requireOwner } from '@/server/runtime';

/**
 * The list behind the sign-in: Strategy is the owner's, and a person at a partner never sees it (spec point 14), so
 * the page asks for the session like Overview, Markets and Programs do. It reads no file and runs no command.
 */
export async function ModelsLoader() {
  await requireOwner('/operating-models');
  return <ModelList />;
}
