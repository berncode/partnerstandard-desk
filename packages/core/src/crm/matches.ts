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

/**
 * Desk's proposal for each stage, by its value; null for a stage the person must match. A stage with an outcome (HubSpot)
 * by it: won and lost as they are, and the open ones of each pipeline in their order Registered, First call, Demo, then
 * Negotiation for the rest. A stage without (Twenty) by Twenty's own stages.
 */
export function proposeStageMatch(stages: CrmStage[]): Record<string, CrmDeskStage | null> {
  const proposals = new Map<string, CrmDeskStage>();
  const openSoFar = new Map<string, number>();
  for (const stage of stages.slice().sort((a, b) => a.position - b.position)) {
    if (stage.outcome === undefined) continue;
    if (stage.outcome !== 'open') {
      proposals.set(stage.value, stage.outcome);
      continue;
    }
    const pipeline = stage.pipelineId ?? '';
    const at = openSoFar.get(pipeline) ?? 0;
    openSoFar.set(pipeline, at + 1);
    proposals.set(stage.value, DEAL_STAGES[Math.min(at, DEAL_STAGES.length - 1)]!);
  }
  return Object.fromEntries(stages.map((stage) => [
    stage.value, stage.outcome === undefined ? TWENTY_PROPOSALS.get(stage.value) ?? null : proposals.get(stage.value) ?? null,
  ]));
}

/**
 * The saved pipeline match: the pipelines ticked as holding partner deals, and the one new deals from Desk go to (the
 * first row saying `new`; null when none does). A row naming neither is skipped.
 */
export function pipelineMatchOf(book: DealBook): { ticked: Set<string>; forNew: string | null } {
  const ticked = new Set<string>();
  let forNew: string | null = null;
  for (const row of book.crm) {
    if (row.kind !== 'pipeline' || (row.desk !== 'partners' && row.desk !== 'new')) continue;
    ticked.add(row.crmId);
    if (row.desk === 'new' && forNew === null) forNew = row.crmId;
  }
  return { ticked, forNew };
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
