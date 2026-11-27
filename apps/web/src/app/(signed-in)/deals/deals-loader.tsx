import { readDeals, readPartners } from '@partner-desk/commands';
import { dealRemove } from '@/app/(signed-in)/actions/deals';
import { DealsPage } from '@/deals/deals-page';
import { dealsPageData } from '@/deals/deals-read';
import { LoadProblem } from '@/markets/load-problem';
import { actorFor, companyFor, requireOwner } from '@/server/runtime';

const PATH = '/deals';

/**
 * The company's deals (with the Company facts currency) and its Partner book, for each deal's partner name and type,
 * with the rows of each file the store couldn't read. Either read refused shows why, never an empty list that looks
 * like "no deals". Reading makes no file.
 */
export async function DealsLoader() {
  const { session, deps } = await requireOwner(PATH);
  const { companyId } = await companyFor(session);
  const actor = actorFor(session);
  const [deals, book] = await Promise.all([
    readDeals(deps, actor, { companyId, withCurrency: true }), readPartners(deps, actor, { companyId }),
  ]);
  const data = dealsPageData(deals, book);
  if (!data.ok) return <LoadProblem failure={data.failure} partnersFile={data.partnersFile} next={PATH} storage={session.storage} />;
  return (
    <DealsPage deals={data.deals} currency={data.currency} partners={data.partners} remove={dealRemove}
      dealIssues={data.dealIssues} partnerIssues={data.partnerIssues} />
  );
}
