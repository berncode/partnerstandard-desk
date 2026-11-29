import { ownerToday, readDeals, readPartners } from '@partner-desk/commands';
import { connection } from 'next/server';
import {
  crmCreateDealAction, crmCustomerMatchesAction, crmEarlierDealsAction, crmLinkDealAction, crmPickTypeAction, crmReadNow, dealRemove, dealsRead, dealsRecreate,
} from '@/app/(signed-in)/actions/deals';
import { registrationAccept, registrationDecline, registrationExtend } from '@/app/(signed-in)/actions/registrations';
import { DealsFileGone } from '@/deals/deals-file-gone';
import { DealsPage } from '@/deals/deals-page';
import { dealsPageData } from '@/deals/deals-read';
import { LoadProblem } from '@/markets/load-problem';
import { dealsCrm } from '@/server/deals-crm';
import { actorFor, companyFor, mailConfigured, requireOwner } from '@/server/runtime';

const PATH = '/deals';
/** The connected CRM's actions on the Deals page: read it, pick a partner type, the answer's lookup, the earlier deals'. */
const CRM_ACTIONS = {
  read: crmReadNow, pick: crmPickTypeAction, matches: crmCustomerMatchesAction, earlier: crmEarlierDealsAction, link: crmLinkDealAction, create: crmCreateDealAction,
};

/**
 * The company's deals (with the Company facts currency and the rules registrations are answered by), its registrations and
 * its Partner book, for each deal's partner name and type and the name of who registered,
 * with the rows of each file the store couldn't read. Either read refused shows why, never an empty list that looks
 * like "no deals". Reading makes no file.
 */
export async function DealsLoader() {
  const { session, deps } = await requireOwner(PATH);
  const { companyId } = await companyFor(session);
  const actor = actorFor(session);
  const [deals, book] = await Promise.all([
    readDeals(deps, actor, { companyId, withCurrency: true, withRules: true }), readPartners(deps, actor, { companyId }),
  ]);
  const data = dealsPageData(deals, book);
  // Before the clock: a request-time API, so "today" is the request's.
  await connection();
  const today = await ownerToday(deps, actor.userId);
  // This read's time: a page Next.js kept alive since an earlier visit takes these lists over its own.
  const readAt = new Date().toISOString();
  // [builder's call] The gone state is DealsFileGone on its own, not inside LoadProblem's warning box: it has a button
  // and two lines of its own. Costs if wrong: wrap it in that box (one element) so it looks like the other load problems.
  // The Deals file's own gone state offers a new list here; every other failure reads as before.
  if (!data.ok && !data.partnersFile && data.failure.error === 'file_not_found') return <DealsFileGone recreate={dealsRecreate} />;
  if (!data.ok) return <LoadProblem failure={data.failure} partnersFile={data.partnersFile} next={PATH} storage={session.storage} />;
  // The connected CRM: its line, its problems, and what its deals show as text. None without a connection.
  const crm = deals.ok ? await dealsCrm(deps, actor, companyId, deals.value.value) : null;
  return (
    <DealsPage crm={crm} crmActions={CRM_ACTIONS} deals={data.deals} currency={data.currency} partners={data.partners} remove={dealRemove}
      dealIssues={data.dealIssues} partnerIssues={data.partnerIssues} registrations={data.registrations} flows={data.flows} rules={data.rules} people={data.people}
      answers={{ accept: registrationAccept, decline: registrationDecline, extend: registrationExtend, read: dealsRead }} mail={mailConfigured()} today={today} readAt={readAt} />
  );
}
