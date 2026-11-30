import { DEFAULT_TIME_ZONE, ownerTimeZone, readOverview } from '@partner-desk/commands';
import { connection } from 'next/server';
import { overviewTotalsNow } from '@/app/(signed-in)/actions/deals';
import { LoadProblem } from '@/markets/load-problem';
import { overviewAddress, periodOf } from '@/overview/overview-links';
import { OverviewView } from '@/overview/overview-view';
import { actorFor, companyFor, requireOwner } from '@/server/runtime';

const PATH = '/overview';

/**
 * The Overview through `readOverview` for the period the address names (none, or one it doesn't know: this quarter).
 * It reads the Partners file once, and the files the numbers need through the read cache; it writes nothing and
 * records nothing. A refused Partners read shows as on This week, with Go to Partners or Reconnect Google. With a
 * connected CRM, its block gets the owner's time zone and this read's time, for when the totals were read, and the
 * action that reads them when they are stale (`overviewTotalsNow`); without one, no time zone is read.
 */
export async function OverviewLoader({ searchParams }: { searchParams: PageProps<'/overview'>['searchParams'] }) {
  const [{ session, deps }, params] = await Promise.all([requireOwner(PATH), searchParams]);
  const { companyId } = await companyFor(session);
  const actor = actorFor(session);
  const period = periodOf(params.period);
  // Before the clock: the read takes today from it, a request-time value.
  await connection();
  const read = await readOverview(deps, actor, { companyId, period });
  if (!read.ok) return <LoadProblem failure={read} partnersFile next={overviewAddress(period ?? 'quarter')} storage={session.storage} />;
  const timeZone = read.value.overview.crm === null ? DEFAULT_TIME_ZONE : await ownerTimeZone(deps, actor.userId);
  return <OverviewView read={read.value} clock={{ timeZone, now: deps.clock() }} readTotals={overviewTotalsNow} />;
}
