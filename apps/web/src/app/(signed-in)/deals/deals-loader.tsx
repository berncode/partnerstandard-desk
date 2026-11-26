import { readDeals, readPartners } from '@partner-desk/commands';
import { dealRemove } from '@/app/(signed-in)/actions/deals';
import { DealsPage, type DealPartner } from '@/deals/deals-page';
import { LoadProblem } from '@/markets/load-problem';
import { actorFor, companyFor, requireOwner } from '@/server/runtime';

const PATH = '/deals';

/**
 * The company's deals (with the Company facts currency) and its Partner book, for each deal's partner name and type.
 * Either read refused shows why, never an empty list that looks like "no deals". Reading makes no file.
 */
export async function DealsLoader() {
  const { session, deps } = await requireOwner(PATH);
  const { companyId } = await companyFor(session);
  const actor = actorFor(session);
  const [deals, book] = await Promise.all([
    readDeals(deps, actor, { companyId, withCurrency: true }), readPartners(deps, actor, { companyId }),
  ]);
  if (!deals.ok) return <LoadProblem failure={deals} next={PATH} storage={session.storage} />;
  if (!book.ok) return <LoadProblem failure={book} partnersFile next={PATH} storage={session.storage} />;
  const partners: DealPartner[] = book.value.value.partners.flatMap((p) => {
    const account = book.value.value.accounts.find((a) => a.id === p.accountId);
    return account ? [{ id: p.id, accountId: account.id, company: account.company, partnerType: p.partnerType }] : [];
  });
  return <DealsPage deals={deals.value.value.deals} currency={deals.value.currency ?? null} partners={partners} remove={dealRemove} />;
}
