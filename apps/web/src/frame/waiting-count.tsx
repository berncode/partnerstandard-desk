import { countProposals, countWaitingRegistrations, type Actor, type Deps } from '@partner-desk/commands';
import { ProposalsWaiting } from '@/frame/nav-items';
import { actorFor, currentOwner, depsFor } from '@/server/runtime';

/**
 * What waits for the person: the agents' proposals (from our index, no Google read) plus the registrations of the
 * people at the partners (the Deals file, through the 60-second read cache; none while the company has no such file).
 * Both are read together. A count that can't be read adds nothing, so the other still shows; null when neither could be.
 */
export async function countWaiting(deps: Deps, actor: Actor): Promise<number | null> {
  const [proposals, registrations] = await Promise.all([
    countProposals(deps, actor).catch(() => null),
    countWaitingRegistrations(deps, actor).catch(() => null),
  ]);
  const read = [proposals, registrations].filter((counted) => counted?.ok);
  if (read.length === 0) return null;
  return read.reduce((sum, counted) => sum + (counted?.ok ? counted.value.total : 0), 0);
}

/**
 * The count beside This week in the sidebar, counted at the time of the read. The layout puts it in its own Suspense
 * boundary, so the page never waits for it; one that can't be read shows no count.
 */
export async function WaitingCount() {
  const session = await currentOwner();
  if (!session) return null;
  const deps = depsFor(session);
  const total = await countWaiting(deps, actorFor(session));
  if (total === null) return null;
  return <ProposalsWaiting count={total} readAt={deps.clock()} />;
}
