import { ownerTimeZone, readOverview } from '@partner-desk/commands';
import { connection } from 'next/server';
import { LoadProblem } from '@/markets/load-problem';
import { overviewAddress, periodOf } from '@/overview/overview-links';
import { OverviewView } from '@/overview/overview-view';
import { actorFor, companyFor, requireOwner } from '@/server/runtime';

const PATH = '/overview';

/**
 * The Overview through `readOverview` for the period the address names (none, or one it doesn't know: this quarter).
 * It reads the Partners file once, and the files the numbers need through the read cache; it writes nothing and
 * records nothing. A refused Partners read shows as on This week, with Go to Partners or Reconnect Google.
 */
export async function OverviewLoader({ searchParams }: { searchParams: PageProps<'/overview'>['searchParams'] }) {
  const [{ session, deps }, params] = await Promise.all([requireOwner(PATH), searchParams]);
  const { companyId } = await companyFor(session);
  const actor = actorFor(session);
  const period = periodOf(params.period);
  // Before the clock: the read takes today from it, a request-time value.
  await connection();
  const [read, timeZone] = await Promise.all([readOverview(deps, actor, { companyId, period }), ownerTimeZone(deps, actor.userId)]);
  if (!read.ok) return <LoadProblem failure={read} partnersFile next={overviewAddress(period ?? 'quarter')} storage={session.storage} />;
  return <OverviewView read={read.value} timeZone={timeZone} />;
}
