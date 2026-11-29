// A CRM in memory that keeps the contract, for tests: Twenty's stages, a partner link to add, companies and deals.
// Pure: it keeps its own clock, so a change made through its controls moves a deal's `updatedAt` one second past every
// time it holds.
import { companyKey, domainOf } from '../website';
import type { CrmAdapter, CrmCompany, CrmCursor, CrmDeal, CrmDealAt, CrmError, CrmResult, CrmSeeder, CrmSetup, CrmStage } from './contract';

export interface FakeCrmControls extends CrmSeeder {
  /** The company goes to the trash: no search finds it, and its website stays taken. */
  trashCompany(id: string): Promise<void>;
  /** The next call to the CRM fails with this error, once. */
  failNext(error: CrmError): void;
  /** How many calls the CRM answered, failed ones too. */
  readonly requests: number;
}

/** Twenty's stages, as a new Twenty workspace has them. */
const TWENTY_STAGES: readonly CrmStage[] = [
  { value: 'NEW', label: 'New', position: 0 },
  { value: 'SCREENING', label: 'Screening', position: 1 },
  { value: 'MEETING', label: 'Meeting', position: 2 },
  { value: 'PROPOSAL', label: 'Proposal', position: 3 },
  { value: 'CUSTOMER', label: 'Customer', position: 4 },
];
const LOST_VALUE = 'LOST';
/** A search's words and answers at most, as the contract says. */
const SEARCH_WORDS = 5;
const SEARCH_MAX = 20;
/** A company's deals at most, as the contract says. */
const DEALS_AT_MAX = 20;

const copyCompany = (company: CrmCompany): CrmCompany => ({ ...company });
const copyDeal = (deal: CrmDeal): CrmDeal => ({
  ...deal, company: deal.company && copyCompany(deal.company), partnerCompanyIds: [...deal.partnerCompanyIds], amount: deal.amount && { ...deal.amount },
});

const ok = <T>(value: T): CrmResult<T> => ({ ok: true, value });

/** Orders by (`updatedAt`, `id`), the times as instants (as text when one isn't a time). */
function compare(a: CrmCursor, b: CrmCursor): number {
  const byTime = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
  if (byTime !== 0 && !Number.isNaN(byTime)) return byTime;
  if (Number.isNaN(byTime) && a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function createFakeCrm(
  seed: { stages?: CrmStage[]; companies?: CrmCompany[]; deals?: CrmDeal[]; mayChangeModel?: boolean } = {},
): CrmAdapter & FakeCrmControls {
  const stages = (seed.stages ?? TWENTY_STAGES).map((stage) => ({ ...stage }));
  const companies = new Map<string, CrmCompany>();
  const trashedCompanies = new Set<string>();
  /** The companies a search can find: none in the trash. */
  const live = () => [...companies.values()].filter((company) => !trashedCompanies.has(company.id));
  let created = 0;
  const deals = new Map<string, CrmDeal>();
  const mayChangeModel = seed.mayChangeModel ?? true;
  let partnerLink: CrmSetup['partnerLink'] = 'missing';
  /** What `inspect` says of the key: not known until a setup is tried. */
  let shownMayChange: boolean | null = null;
  let failure: CrmError | null = null;
  let requests = 0;
  /** The latest time a deal has, or the fake gave one, in milliseconds. */
  let clock = 0;

  const keepCompany = (company: CrmCompany) => companies.set(company.id, copyCompany(company));
  const keepDeal = (deal: CrmDeal) => {
    deals.set(deal.id, copyDeal(deal));
    if (deal.company !== null && !companies.has(deal.company.id)) keepCompany(deal.company);
    const at = Date.parse(deal.updatedAt);
    if (Number.isFinite(at)) clock = Math.max(clock, at);
  };
  const tick = () => {
    clock += 1000;
    return new Date(clock).toISOString();
  };
  const dealOf = (id: string) => {
    const deal = deals.get(id);
    if (deal === undefined) throw new Error(`The fake CRM has no deal ${id}.`);
    return deal;
  };

  for (const company of seed.companies ?? []) keepCompany(company);
  for (const deal of seed.deals ?? []) keepDeal(deal);

  /** Answers one call: counted, and failed instead when a failure is waiting. */
  async function answer<T>(run: () => CrmResult<T>): Promise<CrmResult<T>> {
    requests += 1;
    if (failure === null) return run();
    const error = failure;
    failure = null;
    return { ok: false, error, message: `The fake CRM failed with ${error}.` };
  }

  const setup = (): CrmSetup => ({
    partnerLink, stages: stages.map((stage) => ({ ...stage })), lostStage: stages.some((stage) => stage.value === LOST_VALUE), mayChangeModel: shownMayChange,
  });

  return {
    kind: 'twenty',
    get requests() {
      return requests;
    },
    failNext(error) {
      failure = error;
    },

    check: () => answer(() => ok({ version: '2.50.1' })),
    inspect: () => answer(() => ok(setup())),
    setUp: (wanted) => answer(() => {
      shownMayChange = mayChangeModel;
      if (!mayChangeModel) return { ok: false, error: 'forbidden', message: 'The fake CRM’s key may not change the data model.' };
      if (wanted.partnerLink) partnerLink = 'present';
      if (wanted.lostStage && !stages.some((stage) => stage.value === LOST_VALUE)) {
        const position = stages.reduce((last, stage) => Math.max(last, stage.position + 1), 0);
        stages.push({ value: LOST_VALUE, label: 'Lost', position });
      }
      return ok(setup());
    }),
    findCompanies: (query) => answer(() => {
      const domain = domainOf(query.website);
      const key = companyKey(query.name);
      const fits = (company: CrmCompany) => (domain !== null && domainOf(company.website) === domain) || (key !== '' && companyKey(company.name) === key);
      return ok(live().filter(fits).map(copyCompany));
    }),
    searchCompanies: (name) => answer(() => {
      const words = (name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).slice(0, SEARCH_WORDS);
      if (words.length === 0) return ok([]);
      const fits = (company: CrmCompany) => words.every((word) => company.name.toLowerCase().includes(word));
      return ok(live().filter(fits).sort((a, b) => a.name.localeCompare(b.name)).slice(0, SEARCH_MAX).map(copyCompany));
    }),
    // The fake answers at once: a read's deadline never comes, so it takes none.
    changedSince: (cursor, limit, _deadline, options) => answer(() => {
      const wanted = (deal: CrmDeal) => !options?.partnersOnly || (deal.deletedAt === null && deal.partnerCompanyIds.length > 0);
      const after = [...deals.values()].sort(compare).filter((deal) => wanted(deal) && (cursor === null || compare(deal, cursor) > 0));
      const page = after.slice(0, Math.max(1, Math.floor(limit)));
      const last = page.at(-1);
      return ok({ deals: page.map(copyDeal), next: after.length > page.length && last ? { updatedAt: last.updatedAt, id: last.id } : null });
    }),
    deal: (id) => answer(() => {
      const deal = deals.get(id);
      return ok(deal === undefined || deal.deletedAt !== null ? null : copyDeal(deal));
    }),
    partnerDealIds: () => answer(() => ok([...deals.values()].filter((deal) => deal.deletedAt === null && deal.partnerCompanyIds.length > 0).map((deal) => deal.id))),
    dealsAt: (companyId) => answer(() => {
      const mine = [...deals.values()].filter((deal) => deal.deletedAt === null && deal.company?.id === companyId).sort((a, b) => compare(b, a));
      return ok(mine.slice(0, DEALS_AT_MAX).map((deal): CrmDealAt => ({
        ...copyDeal(deal), partnerName: deal.partnerCompanyIds.map((id) => companies.get(id)?.name).find((name) => name !== undefined) ?? '',
      })));
    }),
    createCompany: (input) => answer(() => {
      const domain = domainOf(input.website);
      if (domain !== null && [...companies.values()].some((company) => domainOf(company.website) === domain)) {
        return { ok: false, error: 'conflict', message: 'The fake CRM has a company with this website.' };
      }
      created += 1;
      const company = { id: `fake-company-${created}`, name: input.name, website: domain ?? '' };
      keepCompany(company);
      return ok(copyCompany(company));
    }),
    createDeal: (input) => answer(() => {
      created += 1;
      const at = tick();
      const company = input.companyId === null ? null : companies.get(input.companyId) ?? null;
      const deal: CrmDeal = {
        id: `fake-deal-${created}`, name: input.name, company, partnerCompanyIds: [input.partnerCompanyId], stage: input.stage, stageChangedAt: at,
        amount: input.amount && { ...input.amount }, closeDate: null, ownerName: '', updatedAt: at, deletedAt: null,
      };
      keepDeal(deal);
      return ok(copyDeal(deal));
    }),
    setPartner: (dealId, partnerCompanyId) => answer(() => {
      const current = deals.get(dealId);
      if (current === undefined || current.deletedAt !== null) return { ok: false, error: 'not_found', message: 'The fake CRM has no such deal.' };
      const next = { ...current, partnerCompanyIds: partnerCompanyId === null ? [] : [partnerCompanyId], updatedAt: tick() };
      keepDeal(next);
      return ok(copyDeal(next));
    }),
    trashDeal: (dealId) => answer(() => {
      const current = deals.get(dealId);
      if (current === undefined || current.deletedAt !== null) return { ok: false, error: 'not_found', message: 'The fake CRM has no such deal.' };
      const at = tick();
      keepDeal({ ...current, updatedAt: at, deletedAt: at });
      return ok(null);
    }),
    dealUrl: (id) => `https://crm.example.com/object/opportunity/${encodeURIComponent(id)}`,

    async trashCompany(id) {
      if (!companies.has(id)) throw new Error(`The fake CRM has no company ${id}.`);
      trashedCompanies.add(id);
    },
    async company(company) {
      keepCompany(company);
    },
    async putDeal(deal) {
      keepDeal(deal);
    },
    async update(id, patch) {
      const current = dealOf(id);
      const updatedAt = patch.updatedAt ?? tick();
      // As Twenty records it: a move to another stage is dated when it happens.
      const moved = patch.stage !== undefined && patch.stage !== current.stage;
      keepDeal({ ...current, ...patch, id, updatedAt, stageChangedAt: patch.stageChangedAt !== undefined ? patch.stageChangedAt : moved ? updatedAt : current.stageChangedAt });
    },
    async remove(id, mode) {
      const current = dealOf(id);
      if (mode === 'destroy') {
        deals.delete(id);
        return;
      }
      const at = tick();
      keepDeal({ ...current, updatedAt: at, deletedAt: at });
    },
  };
}
