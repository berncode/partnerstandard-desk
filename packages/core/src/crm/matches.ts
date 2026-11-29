// What a CRM's stages and companies mean in Desk: the matches a person saves on Settings, as rows of the CRM tab, and
// what Desk proposes before they do. A stage is matched by its value (for example `NEW`), which stays when a seller
// renames it; a company by the CRM's id.
import type { CrmDeskStage } from '../deals/crm-rows';
import { DEAL_STAGES, type DealBook } from '../deals/types';
import { domainOf, sameCompany } from '../website';
import type { CrmCompany, CrmStage } from './contract';

/** Every Desk stage a CRM stage may mean: the four open stages, then the two ends. */
export const CRM_DESK_STAGES: readonly CrmDeskStage[] = [...DEAL_STAGES, 'won', 'lost'];

/** Twenty's own stages (and the Lost stage Desk may add) as Desk proposes to match them. */
const TWENTY_PROPOSALS = new Map<string, CrmDeskStage>([
  ['NEW', 'registered'], ['SCREENING', 'first_call'], ['MEETING', 'demo'], ['PROPOSAL', 'negotiation'], ['CUSTOMER', 'won'], ['LOST', 'lost'],
]);

/** Desk's proposal for each stage, by its value; null for a stage the person must match. */
export function proposeStageMatch(stages: CrmStage[]): Record<string, CrmDeskStage | null> {
  return Object.fromEntries(stages.map((stage) => [stage.value, TWENTY_PROPOSALS.get(stage.value) ?? null]));
}

const isDeskStage = (value: string): value is CrmDeskStage => (CRM_DESK_STAGES as readonly string[]).includes(value);

/** The saved stage match: a CRM stage's value to its Desk stage. A row naming no Desk stage is skipped. */
export function stageMatchOf(book: DealBook): Map<string, CrmDeskStage> {
  const match = new Map<string, CrmDeskStage>();
  for (const row of book.crm) if (row.kind === 'stage' && isDeskStage(row.desk)) match.set(row.crmId, row.desk);
  return match;
}

/** The saved partner match: a CRM company's id to a Desk account id. A row naming no account is skipped. */
export function partnerMatchOf(book: DealBook): Map<string, string> {
  const match = new Map<string, string>();
  for (const row of book.crm) if (row.kind === 'partner' && row.desk !== '') match.set(row.crmId, row.desk);
  return match;
}

/** The CRM company Desk proposes for a partner account: the first with the same domain, else the first that is the same company. */
export function proposePartner(account: { company: string; website: string }, found: CrmCompany[]): CrmCompany | null {
  const domain = domainOf(account.website);
  const byDomain = domain === null ? undefined : found.find((company) => domainOf(company.website) === domain);
  return byDomain ?? found.find((company) => sameCompany(account, { company: company.name, website: company.website })) ?? null;
}
