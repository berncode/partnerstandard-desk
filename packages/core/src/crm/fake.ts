// A CRM in memory that keeps the contract, for tests: as Twenty (the default), its stages and a partner link to add; as
// HubSpot (`kind: 'hubspot'`), two pipelines and a dropdown field whose choices name the partners. Companies and deals
// in both. Pure: it keeps its own clock, so a change made through its controls moves a deal's `updatedAt` one second
// past every time it holds.
import { companyKey, domainOf } from '../website';
import { copyChoice, putChoices, sameChoices, sameFieldLabel } from './choice-merge';
import {
  pipelineStageValue, type CrmAccountField, type CrmAdapter, type CrmChoice, type CrmCompany, type CrmCursor, type CrmDeal,
  type CrmDealAt, type CrmError, type CrmFailure, type CrmKind, type CrmResult, type CrmSeeder, type CrmSetup, type CrmStage,
  type CrmTotal, type CrmTraits,
} from './contract';

export interface FakeCrmControls extends CrmSeeder {
  /** The company goes to the trash: no search finds it, and its website stays taken. */
  trashCompany(id: string): Promise<void>;
  /** The next call to the CRM fails with this error, once. */
  failNext(error: CrmError): void;
  /** The next call to the choices (a list or a put) fails with this error, once; no other call does. */
  failChoicesNext(error: CrmError): void;
  /** As HubSpot only: a field the account has. Its name replaces a field of the same name. */
  accountField(field: CrmAccountField): Promise<void>;
  /** How many calls the CRM answered, failed ones too. A put of choices that writes is two: the read and the write. */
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

/** HubSpot's pipelines: its default one, as a new account has it (live check), and a second of the fake's own. */
const HUBSPOT_PIPELINES: readonly { id: string; label: string; stages: readonly (readonly [id: string, label: string, probability: number])[] }[] = [
  {
    id: 'default', label: 'Sales Pipeline', stages: [
      ['appointmentscheduled', 'Appointment Scheduled', 0.2], ['qualifiedtobuy', 'Qualified To Buy', 0.4],
      ['presentationscheduled', 'Presentation Scheduled', 0.6], ['decisionmakerboughtin', 'Decision Maker Bought-In', 0.8],
      ['contractsent', 'Contract Sent', 0.9], ['closedwon', 'Closed Won', 1.0], ['closedlost', 'Closed Lost', 0.0],
    ],
  },
  { id: 'p2', label: 'Renewals', stages: [['p2open', 'Renewal open', 0.5], ['p2won', 'Renewed', 1.0], ['p2lost', 'Not renewed', 0.0]] },
];
/** Every stage of every pipeline, in pipeline order then stage order; the outcome by HubSpot's probability. */
const HUBSPOT_STAGES: readonly CrmStage[] = HUBSPOT_PIPELINES
  .flatMap((pipeline) => pipeline.stages.map(([id, label, probability]) => ({ pipeline: pipeline.id, id, label, probability })))
  .map(({ pipeline, id, label, probability }, position) => ({
    value: pipelineStageValue(pipeline, id), label, position, pipelineId: pipeline, outcome: probability === 1 ? 'won' : probability === 0 ? 'lost' : 'open',
  }));
/** HubSpot's own pipeline, the Sales Pipeline: its id is `default` (live check). */
const DEFAULT_PIPELINE = 'default';
/** Where the fake HubSpot account opens, as `check` gives it (the live check's account, sanitized). */
const HUBSPOT_HOME = 'https://app.hubspot.com/contacts/1234567';
/** The internal name of the field Desk makes (owner, point 4). */
const DESK_FIELD = 'partnerstandard_desk_partner';
/** The right to change deal properties, as HubSpot names it. */
const MODEL_RIGHT = 'crm.schemas.deals.write';

/** The fake adds up its deals at once: its totals are never kept, unless the seed says (`totalsFreshMs`). */
const TRAITS: Record<CrmKind, CrmTraits> = {
  twenty: { partners: 'companies', trashInChanges: true, uniqueWebsites: true, totalsFreshMs: 0 },
  hubspot: { partners: 'choices', trashInChanges: false, uniqueWebsites: false, totalsFreshMs: 0 },
};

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
const refused = (error: CrmError, message: string, extra: Pick<CrmFailure, 'right' | 'currency'> = {}): CrmFailure => ({ ok: false, error, message, ...extra });

/** Orders by (`updatedAt`, `id`), the times as instants (as text when one isn't a time). */
function compare(a: CrmCursor, b: CrmCursor): number {
  const byTime = Date.parse(a.updatedAt) - Date.parse(b.updatedAt);
  if (byTime !== 0 && !Number.isNaN(byTime)) return byTime;
  if (Number.isNaN(byTime) && a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

interface Field {
  name: string;
  label: string;
  type: 'select' | 'text';
  choices: CrmChoice[];
}

export function createFakeCrm(
  seed: {
    kind?: CrmKind; stages?: CrmStage[]; companies?: CrmCompany[]; deals?: CrmDeal[]; mayChangeModel?: boolean;
    /** As HubSpot: a field the account has. */
    accountField?: CrmAccountField;
    /** As HubSpot: the account's currencies. Given, a deal in another one is refused; not given, any is taken. */
    currencies?: string[];
    /** How long its totals stay fresh (`CrmTraits.totalsFreshMs`): 0 when not given. */
    totalsFreshMs?: number;
  } = {},
): CrmAdapter & FakeCrmControls {
  const kind = seed.kind ?? 'twenty';
  const hubspot = kind === 'hubspot';
  const traits = { ...TRAITS[kind], ...(seed.totalsFreshMs === undefined ? {} : { totalsFreshMs: seed.totalsFreshMs }) };
  const stages = (seed.stages ?? (hubspot ? HUBSPOT_STAGES : TWENTY_STAGES)).map((stage) => ({ ...stage }));
  const companies = new Map<string, CrmCompany>();
  const trashedCompanies = new Set<string>();
  /** The companies a search can find: none in the trash. */
  const live = () => [...companies.values()].filter((company) => !trashedCompanies.has(company.id));
  let created = 0;
  const deals = new Map<string, CrmDeal>();
  const mayChangeModel = seed.mayChangeModel ?? true;
  /** Twenty's partner link. */
  let partnerLink: CrmSetup['partnerLink'] = 'missing';
  /** HubSpot's deal fields, by internal name: the account's own, and Desk's once made. */
  const fields = new Map<string, Field>();
  /** The field Desk uses, picked at setup; null: Desk's own, when it is there. */
  let using: string | null = null;
  /** What `inspect` says of the key: not known until a setup is tried. */
  let shownMayChange: boolean | null = null;
  let failure: CrmError | null = null;
  let choiceFailure: CrmError | null = null;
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
  const keepField = (field: CrmAccountField) => {
    fields.set(field.name, { name: field.name, label: field.label, type: field.type, choices: (field.choices ?? []).map(copyChoice) });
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
  /** The deals the CRM shows: as HubSpot, none in the trash. */
  const shown = (deal: CrmDeal) => traits.trashInChanges || deal.deletedAt === null;
  const namesPartner = (deal: CrmDeal) => deal.deletedAt === null && deal.partnerCompanyIds.length > 0;

  /** As HubSpot: the dropdown Desk uses, if it is there. */
  const fieldInUse = (): Field | undefined => {
    const field = fields.get(using ?? DESK_FIELD);
    return field?.type === 'select' ? field : undefined;
  };
  const isChoice = (value: string) => fieldInUse()?.choices.some((choice) => choice.value === value) ?? false;
  const partnerNameOf = (deal: CrmDeal): string => {
    if (!hubspot) return deal.partnerCompanyIds.map((id) => companies.get(id)?.name).find((name) => name !== undefined) ?? '';
    const value = deal.partnerCompanyIds[0];
    return fieldInUse()?.choices.find((choice) => choice.value === value)?.label ?? '';
  };

  for (const company of seed.companies ?? []) keepCompany(company);
  for (const deal of seed.deals ?? []) keepDeal(deal);
  if (seed.accountField !== undefined) {
    if (!hubspot) throw new Error('The fake CRM has an account field only as HubSpot.');
    keepField(seed.accountField);
  }

  /** Answers one call: counted, and failed instead when a failure is waiting (for the choices, theirs first). */
  async function answer<T>(run: () => CrmResult<T>, choicesCall = false): Promise<CrmResult<T>> {
    requests += 1;
    if (choicesCall && choiceFailure !== null) {
      const error = choiceFailure;
      choiceFailure = null;
      return refused(error, `The fake CRM failed with ${error}.`);
    }
    if (failure === null) return run();
    const error = failure;
    failure = null;
    return refused(error, `The fake CRM failed with ${error}.`);
  }

  /** As HubSpot: the field Desk uses, else the account's own labeled Partner. */
  const fieldSetup = (): Pick<CrmSetup, 'partnerLink' | 'partnerField'> => {
    const inUse = fieldInUse();
    if (inUse !== undefined) return { partnerLink: 'present', partnerField: { name: inUse.name, label: inUse.label, ours: inUse.name === DESK_FIELD } };
    const labeled = [...fields.values()].filter((field) => sameFieldLabel(field.label, 'Partner'));
    const found = labeled.find((field) => field.type === 'select') ?? labeled[0];
    if (found === undefined) return { partnerLink: 'missing' };
    return { partnerLink: found.type === 'select' ? 'theirs' : 'wrong_type', partnerField: { name: found.name, label: found.label, ours: false } };
  };
  const setup = (): CrmSetup => {
    const copied = stages.map((stage) => ({ ...stage }));
    if (!hubspot) return { partnerLink, stages: copied, lostStage: stages.some((stage) => stage.value === LOST_VALUE), mayChangeModel: shownMayChange };
    const { partnerLink: link, partnerField } = fieldSetup();
    return {
      partnerLink: link, stages: copied, lostStage: true, mayChangeModel: shownMayChange,
      pipelines: HUBSPOT_PIPELINES.map((pipeline, position) => ({
        id: pipeline.id, label: pipeline.label, position, ...(pipeline.id === DEFAULT_PIPELINE ? { isDefault: true } : {}),
      })),
      ...(partnerField === undefined ? {} : { partnerField }),
    };
  };
  const noModel = () => refused('forbidden', 'The fake CRM’s key may not change deal properties.', { right: MODEL_RIGHT });

  /** As HubSpot: the field picked (or the one in use), Desk's made first when that is the pick. Lost is there already. */
  function setUpHubSpot(wanted: Parameters<CrmAdapter['setUp']>[0]): CrmResult<CrmSetup> {
    if (!wanted.partnerLink) return ok(setup());
    const pick = wanted.field;
    if (pick === undefined) return fieldInUse() === undefined ? refused('invalid', 'The fake HubSpot needs a field to name partners by.') : ok(setup());
    if ('use' in pick) {
      // Only the field inspect names, the one in use or the account's own labeled Partner (Ruling 34).
      const found = fieldSetup();
      const named = found.partnerLink === 'present' || found.partnerLink === 'theirs' ? found.partnerField?.name : undefined;
      const field = fields.get(pick.use);
      if (field?.type !== 'select' || named !== pick.use) return refused('invalid', 'The fake HubSpot has no dropdown by this name that it names.');
      using = field.name;
      return ok(setup());
    }
    if (pick.choices.length === 0) return refused('invalid', 'The fake HubSpot can’t make a dropdown with no choices.');
    if (!fields.has(DESK_FIELD)) {
      if ([...fields.values()].some((field) => sameFieldLabel(field.label, pick.make))) return refused('conflict', 'The fake HubSpot has a field with this label.');
      if (!mayChangeModel) return noModel();
      keepField({ name: DESK_FIELD, label: pick.make, type: 'select', choices: putChoices([], pick.choices) });
    }
    using = DESK_FIELD;
    return ok(setup());
  }

  const choices: NonNullable<CrmAdapter['choices']> = {
    list: () => answer(() => {
      const field = fieldInUse();
      return field === undefined ? refused('not_found', 'The fake HubSpot has no field set up.') : ok(field.choices.map(copyChoice));
    }, true),
    put: (wanted) => answer(() => {
      const field = fieldInUse();
      if (field === undefined) return refused('not_found', 'The fake HubSpot has no field set up.');
      const next = putChoices(field.choices, wanted);
      const wrote = !sameChoices(next, field.choices);
      if (wrote) {
        if (!mayChangeModel) return noModel();
        // The write, after the read.
        requests += 1;
        field.choices = next;
      }
      return ok({ choices: next.map(copyChoice), wrote });
    }, true),
  };

  /** As HubSpot: the account's currencies when given, else any (Ruling 33). */
  const takes: NonNullable<CrmAdapter['takes']> = (currency) => answer(() => ok(seed.currencies === undefined || seed.currencies.includes(currency)));

  return {
    kind,
    traits: { ...traits },
    ...(hubspot ? { choices, takes } : {}),
    get requests() {
      return requests;
    },
    failNext(error) {
      failure = error;
    },
    failChoicesNext(error) {
      choiceFailure = error;
    },

    check: () => answer(() => ok(hubspot ? { version: '2026-09', home: HUBSPOT_HOME } : { version: '2.50.1' })),
    inspect: () => answer(() => ok(setup())),
    setUp: (wanted) => answer(() => {
      shownMayChange = mayChangeModel;
      if (hubspot) return setUpHubSpot(wanted);
      if (!mayChangeModel) return refused('forbidden', 'The fake CRM’s key may not change the data model.');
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
      const wanted = (deal: CrmDeal) => shown(deal) && (!options?.partnersOnly || namesPartner(deal));
      const after = [...deals.values()].sort(compare).filter((deal) => wanted(deal) && (cursor === null || compare(deal, cursor) > 0));
      const page = after.slice(0, Math.max(1, Math.floor(limit)));
      const last = page.at(-1);
      const next = after.length > page.length && last ? { updatedAt: last.updatedAt, id: last.id } : null;
      // A walk's last page: caught up at the latest time it holds or gave, with the lowest id (Ruling 31). The fake
      // knows every change at once; a change after it moves past that time.
      const caughtUp = options?.partnersOnly === true && next === null ? { caughtUp: { updatedAt: new Date(clock).toISOString(), id: '' } } : {};
      return ok({ deals: page.map(copyDeal), next, ...caughtUp });
    }),
    deal: (id) => answer(() => {
      const deal = deals.get(id);
      return ok(deal === undefined || deal.deletedAt !== null ? null : copyDeal(deal));
    }),
    partnerDealIds: () => answer(() => ok([...deals.values()].filter(namesPartner).map((deal) => deal.id))),
    dealsAt: (companyId) => answer(() => {
      const mine = [...deals.values()].filter((deal) => deal.deletedAt === null && deal.company?.id === companyId).sort((a, b) => compare(b, a));
      return ok(mine.slice(0, DEALS_AT_MAX).map((deal): CrmDealAt => ({ ...copyDeal(deal), partnerName: partnerNameOf(deal) })));
    }),
    totals: (query) => answer(() => {
      const currency = query.currency.toUpperCase();
      const sum = (counted: CrmDeal[]): CrmTotal => ({
        deals: counted.length,
        value: counted.reduce((total, deal) => total + (deal.amount !== null && deal.amount.currency.toUpperCase() === currency ? deal.amount.value : 0), 0),
        otherCurrency: counted.filter((deal) => deal.amount !== null && deal.amount.currency.toUpperCase() !== currency).length,
      });
      // Never a deal in the trash. A won deal is dated when its close date is today or before.
      const kept = [...deals.values()].filter((deal) => deal.deletedAt === null);
      const won = kept.filter((deal) => query.wonStages.includes(deal.stage));
      const dated = ({ closeDate }: CrmDeal) => closeDate !== null && closeDate <= query.today;
      const between = ({ closeDate }: CrmDeal, from: string, to: string) => closeDate !== null && closeDate >= from && closeDate <= to;
      return ok({
        won: Object.fromEntries(query.ranges.map((range) => [range.key, sum(won.filter((deal) => dated(deal) && between(deal, range.from, range.to)))])),
        open: sum(kept.filter((deal) => query.openStages.includes(deal.stage))),
        undated: won.filter((deal) => !dated(deal)).length,
      });
    }),
    createCompany: (input) => answer(() => {
      const domain = domainOf(input.website);
      if (traits.uniqueWebsites && domain !== null && [...companies.values()].some((company) => domainOf(company.website) === domain)) {
        return refused('conflict', 'The fake CRM has a company with this website.');
      }
      created += 1;
      const company = { id: `fake-company-${created}`, name: input.name, website: domain ?? '' };
      keepCompany(company);
      return ok(copyCompany(company));
    }),
    createDeal: (input) => answer(() => {
      if (hubspot && !isChoice(input.partnerCompanyId)) return refused('invalid', 'The fake HubSpot’s field has no such choice.');
      const currency = input.amount?.currency;
      if (hubspot && currency !== undefined && seed.currencies !== undefined && !seed.currencies.includes(currency)) {
        return refused('invalid', 'The fake HubSpot account doesn’t have this currency.', { currency });
      }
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
      if (current === undefined || current.deletedAt !== null) return refused('not_found', 'The fake CRM has no such deal.');
      if (hubspot && partnerCompanyId !== null && !isChoice(partnerCompanyId)) return refused('invalid', 'The fake HubSpot’s field has no such choice.');
      const next = { ...current, partnerCompanyIds: partnerCompanyId === null ? [] : [partnerCompanyId], updatedAt: tick() };
      keepDeal(next);
      return ok(copyDeal(next));
    }),
    trashDeal: (dealId) => answer(() => {
      const current = deals.get(dealId);
      if (current === undefined || current.deletedAt !== null) {
        // HubSpot answers every delete as done (live check), a deal it doesn't have too.
        return hubspot ? ok(null) : refused('not_found', 'The fake CRM has no such deal.');
      }
      const at = tick();
      keepDeal({ ...current, updatedAt: at, deletedAt: at });
      return ok(null);
    }),
    dealUrl: (id) => (hubspot ? `${HUBSPOT_HOME}/record/0-3/${encodeURIComponent(id)}` : `https://crm.example.com/object/opportunity/${encodeURIComponent(id)}`),

    async trashCompany(id) {
      if (!companies.has(id)) throw new Error(`The fake CRM has no company ${id}.`);
      trashedCompanies.add(id);
    },
    async company(company) {
      keepCompany(company);
    },
    async partner(p) {
      if (!hubspot) {
        keepCompany({ id: p.id, name: p.name, website: '' });
        return;
      }
      let field = fieldInUse();
      if (field === undefined) {
        keepField({ name: DESK_FIELD, label: 'Partner', type: 'select' });
        using = DESK_FIELD;
        field = fieldInUse()!;
      }
      const choice = { value: p.id, label: p.name, hidden: false };
      const at = field.choices.findIndex((c) => c.value === p.id);
      if (at === -1) field.choices.push(choice);
      else field.choices[at] = choice;
    },
    async accountField(field) {
      if (!hubspot) throw new Error('The fake CRM has an account field only as HubSpot.');
      keepField(field);
    },
    async putDeal(deal) {
      keepDeal(deal);
    },
    async update(id, patch) {
      const current = dealOf(id);
      const updatedAt = patch.updatedAt ?? tick();
      // As Twenty records it (and HubSpot's stage history): a move to another stage is dated when it happens.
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
