import { describe, expect, it, vi } from 'vitest';
import { READ_COMMANDS, type CommandName } from '../access';
import type { Actor, AgentActor, AgentLevel } from '../actor';
import { createCase } from '../cases';
import { addDeal, changeDeal, ensureDealBook, setDealFlow } from '../deals';
import { startMap } from '../maps';
import { createMarket } from '../markets';
import { changePartner, readPartners } from '../partners';
import { createProgram, readCompanyFacts } from '../programs';
import { openReview } from '../reviews';
import { OPERATING_MODELS } from '@partner-desk/method';
import { makeTestDeps } from '../testing';
import { agentContext, type AgentContext } from './context';
import type { PartnerAccountRead, PartnerRow } from './read-tools';
import { AGENT_TOOLS, findTool, runTool } from './tools';

const ANNA_CO = 'co_aaaaaaaaaa';
const BEN_CO = 'co_bbbbbbbbbb';
const anna: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const ben: Actor = { kind: 'owner', userId: 'u_ben', displayName: 'Ben' };
/** Signed on this day, the first horizon's review is coming up on TEST_NOW (as in reviews.test.ts). */
const SIGNED = '2026-08-15';

type TestDeps = ReturnType<typeof makeTestDeps>;

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/** Anna (u_anna) and Ben (u_ben), each with their Partners file and Company facts, and Anna's agent at `level`. */
async function setup(level: AgentLevel = 'read') {
  const deps = makeTestDeps({ companies: { u_anna: ANNA_CO, u_ben: BEN_CO } });
  for (const [actor, companyId] of [[anna, ANNA_CO], [ben, BEN_CO]] as const) {
    await readPartners(deps, actor, { companyId });
    await readCompanyFacts(deps, actor, { companyId });
  }
  const ctx = await agentContext(deps, { userId: 'u_anna', displayName: 'Anna', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' } });
  return { deps, ctx };
}

const partnerChange = async (deps: TestDeps, actor: Actor, companyId: string, change: Record<string, unknown>) =>
  value(await changePartner(deps, actor, { companyId, change }));

async function addPartner(deps: TestDeps, actor: Actor, companyId: string, company: string, partnerType = 'reseller') {
  const accountId = (await partnerChange(deps, actor, companyId, { kind: 'add', entity: 'account', values: { company } })).entityId!;
  const partnerId = (await partnerChange(deps, actor, companyId, {
    kind: 'add', entity: 'partner', values: { accountId, partnerType, whyItFits: 'SECRET why it fits' },
  })).entityId!;
  return { accountId, partnerId };
}

/** One signed reseller with a MAP, a market it is linked to, a program, a business case and an open review. */
async function withEverything(deps: TestDeps, actor: Actor, companyId: string, company = 'Acme') {
  const { accountId, partnerId } = await addPartner(deps, actor, companyId, company);
  const { mapId } = value(await startMap(deps, actor, { companyId, partnerId }));
  await partnerChange(deps, actor, companyId, { kind: 'markSigned', partnerId, signedDate: SIGNED });
  const { marketId } = value(await createMarket(deps, actor, {
    companyId, info: { marketName: 'Austria', partnerType: 'reseller', ourProduct: 'Tool', ourTargetCustomers: 'Banks' },
  }));
  await partnerChange(deps, actor, companyId, { kind: 'add', entity: 'marketLink', values: { partnerId, marketId } });
  const { programId } = value(await createProgram(deps, actor, { companyId, partnerType: 'reseller', from: 'fresh' }));
  await partnerChange(deps, actor, companyId, { kind: 'update', entity: 'partner', id: partnerId, patch: { programId } });
  const { caseId } = value(await createCase(deps, actor, { companyId, partnerId }));
  const reviewId = value(await openReview(deps, actor, { mapId })).review!.id;
  deps.events.events.length = 0;
  return { accountId, partnerId, mapId, marketId, programId, caseId, reviewId };
}

type Fixture = Awaited<ReturnType<typeof withEverything>>;

/** Each read tool with an input it accepts, and the commands it may run. */
const READS: Record<string, { input: (f: Fixture) => Record<string, unknown>; commands: CommandName[] }> = {
  this_week: { input: () => ({}), commands: ['week.read', 'proposals.list', 'registrations.read'] },
  list_proposals: { input: () => ({}), commands: ['proposals.list', 'partners.read'] },
  list_partners: { input: () => ({}), commands: ['partners.read'] },
  get_partner: { input: (f) => ({ accountId: f.accountId }), commands: ['partners.read'] },
  list_markets: { input: () => ({}), commands: ['markets.list'] },
  get_market: { input: (f) => ({ marketId: f.marketId }), commands: ['markets.read'] },
  list_programs: { input: () => ({}), commands: ['programs.list'] },
  get_program: { input: (f) => ({ programId: f.programId }), commands: ['programs.read'] },
  get_company_facts: { input: () => ({}), commands: ['companyFacts.read'] },
  list_cases: { input: () => ({}), commands: ['cases.list'] },
  get_case: { input: (f) => ({ caseId: f.caseId }), commands: ['cases.read'] },
  list_maps: { input: () => ({}), commands: ['maps.list'] },
  get_map: { input: (f) => ({ mapId: f.mapId }), commands: ['maps.read'] },
  list_reviews: { input: () => ({}), commands: ['reviews.list'] },
  list_deals: { input: () => ({}), commands: ['deals.read'] },
  get_deal_flow: { input: (f) => ({ partnerId: f.partnerId }), commands: ['deals.read'] },
  get_operating_model: { input: () => ({ category: 'product' }), commands: [] },
  list_registrations: { input: () => ({}), commands: ['registrations.read'] },
  list_webhooks: { input: () => ({}), commands: ['webhooks.list'] },
  get_review: { input: (f) => ({ mapId: f.mapId, reviewId: f.reviewId }), commands: ['reviews.read'] },
  get_overview: { input: () => ({}), commands: ['overview.read'] },
};

describe('the read tools', () => {
  it('every read tool runs only READ_COMMANDS', async () => {
    const { deps, ctx } = await setup();
    const f = await withEverything(deps, anna, ANNA_CO);
    const readTools = AGENT_TOOLS.filter((t) => t.level === 'read').map((t) => t.name).sort();
    expect(Object.keys(READS).sort()).toEqual(readTools);
    for (const [name, { commands }] of Object.entries(READS)) {
      for (const command of commands) expect({ name, command, read: READ_COMMANDS.includes(command) }).toEqual({ name, command, read: true });
    }
    // Run as Anna herself: a person's changes record their events and reads record none (owner, 2026-11-14), so a read
    // tool that ran any change would leave one.
    const asOwner: AgentContext = { ...ctx, actor: anna as unknown as AgentActor };
    for (const [name, { input }] of Object.entries(READS)) {
      deps.events.events.length = 0;
      const result = await runTool(asOwner, name, input(f));
      expect({ name, ok: result.ok }).toEqual({ name, ok: true });
      expect({ name, events: deps.events.events.map((e) => e.command) }).toEqual({ name, events: [] });
    }
  });

  it('a read tool records no event', async () => {
    const { deps, ctx } = await setup();
    const f = await withEverything(deps, anna, ANNA_CO);
    for (const [name, { input }] of Object.entries(READS)) {
      const result = await runTool(ctx, name, input(f));
      expect({ name, ok: result.ok }).toEqual({ name, ok: true });
    }
    expect(deps.events.events).toEqual([]);
  });

  it('list_deals answers one partner\'s deals or one status, in the deals list\'s order, each with its updatedAt', async () => {
    const { deps, ctx } = await setup();
    const one = await addPartner(deps, anna, ANNA_CO, 'Acme');
    const two = await addPartner(deps, anna, ANNA_CO, 'Beta');
    const add = async (partnerId: string, values: Record<string, unknown>) =>
      value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId, ...values } })).entityId;
    const open = await add(one.partnerId, { customer: 'Kestrel Bakery' });
    const lost = await add(one.partnerId, { customer: 'Old Mill', status: 'lost', closedOn: '2026-09-01' });
    const won = await add(one.partnerId, { customer: 'Fjord Foods', status: 'won', closedOn: '2026-09-02' });
    const other = await add(two.partnerId, { customer: 'Birch Co' });
    deps.events.events.length = 0;
    type Listed = { items: Array<{ id: string; updatedAt: string | null }>; nextCursor: string | null };
    const ids = async (input: Record<string, unknown>) => (value(await runTool(ctx, 'list_deals', input)) as Listed).items.map((d) => d.id);
    expect(await ids({ partnerId: one.partnerId })).toEqual([open, won, lost]);
    expect(await ids({ partnerId: two.partnerId })).toEqual([other]);
    expect(await ids({ status: 'open' })).toHaveLength(2);
    expect(await ids({ partnerId: one.partnerId, status: 'won' })).toEqual([won]);
    expect(await ids({ partnerId: 'pa_nobody' })).toEqual([]);
    const all = value(await runTool(ctx, 'list_deals', { limit: 3 })) as Listed;
    expect(all.items).toHaveLength(3);
    expect(all.nextCursor).not.toBeNull();
    for (const d of all.items) expect(d.updatedAt).toEqual(expect.any(String));
    // A deal Desk holds has no CRM id; one from a connected CRM has its own (Connect a CRM, part 1).
    for (const d of all.items) expect(d).toHaveProperty('crmId', null);
    const rest = value(await runTool(ctx, 'list_deals', { limit: 3, cursor: all.nextCursor! })) as Listed;
    expect(rest.items).toHaveLength(1);
    expect(rest.nextCursor).toBeNull();
    expect((await runTool(ctx, 'list_deals', { status: 'maybe' })).ok).toBe(false);
    expect((await runTool(ctx, 'list_deals', { companyId: BEN_CO })).ok).toBe(false);
    expect(deps.events.events).toEqual([]);
  });

  it('list_deals gives a deal from a connected CRM its crmId, and says so', async () => {
    const { deps, ctx } = await setup();
    const one = await addPartner(deps, anna, ANNA_CO, 'Acme');
    value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId: one.partnerId, customer: 'Old Mill' } }));
    const fileId = (await deps.directory.dealBook(ANNA_CO))!.fileId;
    const values = {
      partnerId: one.partnerId, crmId: 'opp-1', customer: 'Kestrel Bakery', customerWebsite: '', name: 'Rollout', value: null, status: 'open',
      stage: 'demo', stageSince: '2026-10-01', closedOn: null, ourOwner: '',
    } as const;
    expect((await deps.dealBooks.apply({ fileId }, { kind: 'crmSet', values }, { now: '2026-10-28T10:00:00.000Z', actor: 'From Twenty' })).ok).toBe(true);
    const listed = value(await runTool(ctx, 'list_deals', {})) as { items: Array<{ customer: string; crmId: string | null }> };
    expect(listed.items.map((d) => [d.customer, d.crmId])).toEqual([['Old Mill', null], ['Kestrel Bakery', 'opp-1']]);
    expect(AGENT_TOOLS.find((t) => t.name === 'list_deals')!.description).toContain('crmId');
  });

  it('get_operating_model answers the model with its types, records nothing', async () => {
    const { deps, ctx } = await setup();
    const product = value(await runTool(ctx, 'get_operating_model', { category: 'product' })) as Record<string, unknown>;
    expect(product).toMatchObject({ category: 'product', title: 'Product', types: ['technology', 'data', 'integration'] });
    expect(product).toMatchObject({ questions: OPERATING_MODELS.product.questions, dealFlow: OPERATING_MODELS.product.dealFlow });
    // Each source with its title and its address (final review A1).
    expect(product.sources).toEqual(OPERATING_MODELS.product.sources);
    for (const source of product.sources as Array<{ url: unknown; title: unknown }>) {
      expect(source).toEqual({ url: expect.stringMatching(/^https:\/\/pro\.partnerstandard\.com\//), title: expect.any(String) });
    }
    expect(findTool('get_operating_model')!.description).toContain('the Knowledge Hub pages it rests on, each with its title and url');
    expect(Object.keys(product)).toEqual(expect.arrayContaining(['purpose', 'ourSide', 'partnerSide', 'starters', 'milestones', 'exitTriggers', 'scorecard']));
    expect((value(await runTool(ctx, 'get_operating_model', { category: 'channel' })) as { types: string[] }).types).toContain('reseller');
    expect((await runTool(ctx, 'get_operating_model', { category: 'other' })).ok).toBe(false);
    expect((await runTool(ctx, 'get_operating_model', {})).ok).toBe(false);
    expect((await runTool(ctx, 'get_operating_model', { category: 'product', extra: 1 })).ok).toBe(false);
    expect(deps.events.events).toEqual([]);
  });

  it('get_deal_flow answers four leads and updatedAt, nulls without one', async () => {
    const { deps, ctx } = await setup();
    const one = await addPartner(deps, anna, ANNA_CO, 'Acme');
    const two = await addPartner(deps, anna, ANNA_CO, 'Beta');
    type Flow = { partnerId: string; leads: Record<string, string | null>; updatedAt: string | null };
    const none = { registered: null, first_call: null, demo: null, negotiation: null };
    // No Deals file yet: nothing agreed, and no file is made.
    expect(value(await runTool(ctx, 'get_deal_flow', { partnerId: one.partnerId }))).toEqual({ partnerId: one.partnerId, leads: none, updatedAt: null });
    value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId: one.partnerId, customer: 'Kestrel Bakery' } }));
    value(await setDealFlow(deps, anna, {
      companyId: ANNA_CO, partnerId: one.partnerId, expectedUpdatedAt: null, leads: { registered: 'partner', first_call: null, demo: 'together', negotiation: 'us' },
    }));
    deps.events.events.length = 0;
    const agreed = value(await runTool(ctx, 'get_deal_flow', { partnerId: one.partnerId })) as Flow;
    expect(agreed).toMatchObject({ partnerId: one.partnerId, leads: { registered: 'partner', first_call: null, demo: 'together', negotiation: 'us' } });
    expect(agreed.updatedAt).toEqual(expect.any(String));
    expect(Object.keys(agreed).sort()).toEqual(['leads', 'partnerId', 'updatedAt']);
    // A partner type with no agreement, an unknown one: nulls, like list_deals' empty list.
    expect(value(await runTool(ctx, 'get_deal_flow', { partnerId: two.partnerId }))).toEqual({ partnerId: two.partnerId, leads: none, updatedAt: null });
    expect(value(await runTool(ctx, 'get_deal_flow', { partnerId: 'pt_missing' }))).toEqual({ partnerId: 'pt_missing', leads: none, updatedAt: null });
    expect((await runTool(ctx, 'get_deal_flow', {})).ok).toBe(false);
    expect((await runTool(ctx, 'get_deal_flow', { partnerId: one.partnerId, companyId: BEN_CO })).ok).toBe(false);
    expect(deps.events.events).toEqual([]);
  });

  it('list_deals\' items carry shownLead, and a lead on a won or lost deal is never shown', async () => {
    const { deps, ctx } = await setup();
    const one = await addPartner(deps, anna, ANNA_CO, 'Acme');
    const add = async (values: Record<string, unknown>) =>
      value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId: one.partnerId, ...values } })).entityId!;
    const agreedDeal = await add({ customer: 'Birch Co' });
    const ownDeal = await add({ customer: 'Kestrel Bakery' });
    const noneDeal = await add({ customer: 'Old Mill' });
    const won = await add({ customer: 'Fjord Foods', status: 'won', closedOn: '2026-09-02' });
    value(await setDealFlow(deps, anna, {
      companyId: ANNA_CO, partnerId: one.partnerId, expectedUpdatedAt: null, leads: { registered: null, first_call: null, demo: 'together', negotiation: null },
    }));
    for (const id of [agreedDeal, ownDeal]) value(await changeDeal(deps, anna, { companyId: ANNA_CO, id, patch: { stage: 'demo' } }));
    value(await changeDeal(deps, anna, { companyId: ANNA_CO, id: ownDeal, patch: { lead: 'us' } }));
    // A lead typed by hand on a won deal stays in the file and never reaches an agent.
    const made = await ensureDealBook(deps, anna, ANNA_CO);
    if (!made.ok) throw new Error('setup');
    const files = (deps.dealBooks as unknown as { files: Map<string, { deals: Array<{ id: string; lead: string | null }> }> }).files;
    files.get(made.fileId)!.deals.find((d) => d.id === won)!.lead = 'partner';
    type Item = { id: string; lead: string | null; shownLead: { lead: string; changed: boolean } | null };
    const items = (value(await runTool(ctx, 'list_deals', {})) as { items: Item[] }).items;
    const byId = (id: string) => items.find((d) => d.id === id)!;
    expect(byId(agreedDeal)).toMatchObject({ lead: null, shownLead: { lead: 'together', changed: false } });
    expect(byId(ownDeal)).toMatchObject({ lead: 'us', shownLead: { lead: 'us', changed: true } });
    expect(byId(noneDeal)).toMatchObject({ shownLead: null });
    expect(byId(won)).toMatchObject({ lead: null, shownLead: null });
    expect(AGENT_TOOLS.find((t) => t.name === 'list_deals')!.description).toContain('shownLead');
  });

  it('list_deals answers each deal\'s stage as shown', async () => {
    const { deps, ctx } = await setup();
    const one = await addPartner(deps, anna, ANNA_CO, 'Acme');
    const add = async (values: Record<string, unknown>) =>
      value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId: one.partnerId, ...values } })).entityId!;
    const none = await add({ customer: 'Kestrel Bakery' });
    const demo = await add({ customer: 'Birch Co' });
    const won = await add({ customer: 'Fjord Foods', status: 'won', closedOn: '2026-09-02' });
    const made = await ensureDealBook(deps, anna, ANNA_CO);
    if (!made.ok) throw new Error('setup');
    const moved = await deps.dealBooks.apply({ fileId: made.fileId }, { kind: 'update', id: demo, patch: { stage: 'demo' } }, { now: '2026-11-20T09:00:00.000Z', actor: 'Test' });
    if (!moved.ok) throw new Error('setup');
    // A deal saved before the stages: no stage and no day, written straight into the store.
    const files = (deps.dealBooks as unknown as { files: Map<string, { deals: Array<{ id: string; stage: string | null; stageSince: string | null }> }> }).files;
    const row = files.get(made.fileId)!.deals.find((d) => d.id === none)!;
    row.stage = null;
    row.stageSince = null;
    // Even a won deal that kept a stage in the store shows none.
    files.get(made.fileId)!.deals.find((d) => d.id === won)!.stage = 'negotiation';
    type Listed = { items: Array<{ id: string; stage: string | null; stageSince: string | null }> };
    const items = (value(await runTool(ctx, 'list_deals', {})) as Listed).items;
    const byId = (id: string) => items.find((d) => d.id === id);
    expect(byId(none)).toMatchObject({ stage: 'registered', stageSince: null });
    expect(byId(demo)).toMatchObject({ stage: 'demo', stageSince: '2026-11-20' });
    expect(byId(won)).toMatchObject({ stage: null, stageSince: null });
    expect(AGENT_TOOLS.find((t) => t.name === 'list_deals')!.description).toContain('stageSince is also null for an open deal saved before deals had a stage');
  });

  it('get_overview counts the open deals per stage, and says so in its description', async () => {
    const { deps, ctx } = await setup();
    const one = await addPartner(deps, anna, ANNA_CO, 'Acme');
    const add = async (values: Record<string, unknown>) =>
      value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId: one.partnerId, ...values } })).entityId!;
    const first = await add({ customer: 'Kestrel Bakery' });
    const demo = await add({ customer: 'Birch Co' });
    await add({ customer: 'Fjord Foods', status: 'won', closedOn: '2026-09-02' });
    const made = await ensureDealBook(deps, anna, ANNA_CO);
    if (!made.ok) throw new Error('setup');
    const moved = await deps.dealBooks.apply({ fileId: made.fileId }, { kind: 'update', id: demo, patch: { stage: 'demo' } }, { now: '2026-11-20T09:00:00.000Z', actor: 'Test' });
    if (!moved.ok) throw new Error('setup');
    type Read = { overview: { deals: { open: string[]; byStage: Array<{ stage: string; ids: string[] }> } } };
    const read = value(await runTool(ctx, 'get_overview', {})) as Read;
    expect(read.overview.deals.byStage).toEqual([
      { stage: 'registered', ids: [first] }, { stage: 'first_call', ids: [] }, { stage: 'demo', ids: [demo] }, { stage: 'negotiation', ids: [] },
    ]);
    expect(AGENT_TOOLS.find((t) => t.name === 'get_overview')!.description).toContain('the open ones per deal stage (byStage');
  });

  it('get_overview says which numbers are lists of ids and which are plain numbers, and names the Exit stage', () => {
    const description = AGENT_TOOLS.find((t) => t.name === 'get_overview')!.description;
    expect(description).not.toContain('Every number is a list of ids');
    expect(description).toContain('Each count a person can open is a list of partner, review or deal ids');
    expect(description).toContain("a market's counts, the deal values, the reviews' targets and actuals, waiting and unread are plain numbers");
    expect(description).toContain('onboarding, growth, expansion and exit');
  });

  it('get_overview names the CRM block: the CRM’s won and open totals, and the partner lines with their deal ids', () => {
    const description = AGENT_TOOLS.find((t) => t.name === 'get_overview')!.description;
    expect(description).toContain('crm (null without a connected, matched CRM)');
    expect(description).toMatch(/won deals in the period and its open deals today/);
    expect(description).toMatch(/partner lines \(partner, us, notSet\), each with its deal ids/);
    expect(description).toContain('refused says the CRM refused its key');
    expect(description).not.toContain('\u2014');
  });

  /** Anna's Deals file with three registrations: Northwind and Contoso of the first partner, Tailspin (declined) of the second. */
  async function withRegistrations(deps: TestDeps) {
    const one = await addPartner(deps, anna, ANNA_CO, 'Litware Group');
    const two = await addPartner(deps, anna, ANNA_CO, 'Fabrikam');
    const made = await ensureDealBook(deps, anna, ANNA_CO);
    if (!made.ok) throw new Error('setup');
    const fileId = made.fileId;
    const register = async (partnerId: string, customer: string, at: string) => {
      const out = await deps.dealBooks.apply({ fileId }, {
        kind: 'register', registeredOn: at.slice(0, 10), answerHours: 48,
        values: { partnerId, registeredById: 'e_lena01', customer, customerWebsite: `${customer.toLowerCase()}.example`, workDone: 'Calls.' },
      }, { now: at, actor: 'Test' });
      if (!out.ok) throw new Error(`setup ${JSON.stringify(out)}`);
      return out.entityId!;
    };
    const northwind = await register(one.partnerId, 'Northwind', '2026-11-27T09:30:00.000Z');
    const contoso = await register(one.partnerId, 'Contoso', '2026-11-26T08:00:00.000Z');
    const tailspin = await register(two.partnerId, 'Tailspin', '2026-11-25T08:00:00.000Z');
    const read = await deps.dealBooks.read({ fileId });
    if (!read.ok) throw new Error('book');
    const declined = await deps.dealBooks.apply({ fileId }, {
      kind: 'decline', id: tailspin, expectedUpdatedAt: read.snapshot.value.registrations.find((r) => r.id === tailspin)!.updatedAt,
      today: '2026-11-26', reason: 'known', note: '',
    }, { now: '2026-11-27T09:30:00.000Z', actor: 'Test' });
    if (!declined.ok) throw new Error('decline');
    deps.events.events.length = 0;
    return { one, two, northwind, contoso, tailspin };
  }

  it('list_registrations lists the company\'s registrations at level read, earliest first, narrowed by partner type or state, each with its updatedAt', async () => {
    const { deps, ctx } = await setup('read');
    const w = await withRegistrations(deps);
    type Listed = { items: Array<{ id: string; partnerId: string; state: string; dealId: string | null; updatedAt: string | null }>; nextCursor: string | null };
    const ask = async (input: Record<string, unknown>) => value(await runTool(ctx, 'list_registrations', input)) as Listed;
    expect((await ask({})).items.map((r) => r.id)).toEqual([w.tailspin, w.contoso, w.northwind]);
    expect((await ask({ partnerId: w.one.partnerId })).items.map((r) => r.id)).toEqual([w.contoso, w.northwind]);
    expect((await ask({ state: 'declined' })).items.map((r) => r.id)).toEqual([w.tailspin]);
    expect((await ask({ state: 'waiting', partnerId: w.two.partnerId })).items).toEqual([]);
    expect((await ask({ partnerId: 'pa_nobody' })).items).toEqual([]);
    for (const r of (await ask({})).items) expect(r).toMatchObject({ dealId: null, updatedAt: expect.any(String) });
    const first = await ask({ limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const rest = await ask({ limit: 2, cursor: first.nextCursor });
    expect(rest.items.map((r) => r.id)).toEqual([w.northwind]);
    expect(rest.nextCursor).toBeNull();
    expect(deps.events.events).toEqual([]);
  });

  it('list_registrations answers the protection and its extension only while the deal it became is open, as the screens show it', async () => {
    const { deps, ctx } = await setup('read');
    const w = await withRegistrations(deps);
    const made = await ensureDealBook(deps, anna, ANNA_CO);
    if (!made.ok) throw new Error('setup');
    const fileId = made.fileId;
    const stored = async () => {
      const read = await deps.dealBooks.read({ fileId });
      if (!read.ok) throw new Error('book');
      return read.snapshot.value.registrations.find((r) => r.id === w.northwind)!;
    };
    const step = async (change: Parameters<TestDeps['dealBooks']['apply']>[1]) => {
      const out = await deps.dealBooks.apply({ fileId }, change, { now: '2026-11-28T09:30:00.000Z', actor: 'Test' });
      if (!out.ok) throw new Error(`setup ${JSON.stringify(out)}`);
      return out;
    };
    const dealId = (await step({
      kind: 'accept', id: w.northwind, expectedUpdatedAt: (await stored()).updatedAt, today: '2026-11-28', protectDays: 90, partnerOwnerId: null,
    })).entityId!;
    await step({ kind: 'extend', id: w.northwind, expectedUpdatedAt: (await stored()).updatedAt, today: '2026-11-28', extendDays: 30 });
    const { protectedUntil, extendedOn } = await stored();
    expect(protectedUntil).not.toBeNull();
    expect(extendedOn).toBe('2026-11-28');
    type Listed = { items: Array<{ id: string; dealId: string | null; protectedUntil: string | null; extendedOn: string | null }> };
    const northwind = async () => (value(await runTool(ctx, 'list_registrations', {})) as Listed).items.find((r) => r.id === w.northwind)!;
    expect(await northwind()).toMatchObject({ dealId, protectedUntil, extendedOn });
    for (const status of ['won', 'lost'] as const) {
      await step({ kind: 'update', id: dealId, patch: { status } });
      expect(await northwind()).toMatchObject({ dealId, protectedUntil: null, extendedOn: null });
    }
    // Opened again, it is protected again, as the company's row shows it.
    await step({ kind: 'update', id: dealId, patch: { status: 'open' } });
    expect(await northwind()).toMatchObject({ protectedUntil, extendedOn });
    // A deal id typed over by hand with another partner's open deal: no deal of it, so no protection.
    const other = (await step({ kind: 'add', values: { partnerId: w.two.partnerId, customer: 'Birch Co' } })).entityId!;
    const files = (deps.dealBooks as unknown as { files: Map<string, { registrations: Array<{ id: string; dealId: string | null }> }> }).files;
    files.get(fileId)!.registrations.find((r) => r.id === w.northwind)!.dealId = other;
    expect(await northwind()).toMatchObject({ dealId: other, protectedUntil: null, extendedOn: null });
    files.get(fileId)!.registrations.find((r) => r.id === w.northwind)!.dealId = dealId;
    await step({ kind: 'delete', id: dealId });
    expect(await northwind()).toMatchObject({ dealId, protectedUntil: null, extendedOn: null });
    // The stored row keeps them: only the answer leaves them out.
    expect(await stored()).toMatchObject({ protectedUntil, extendedOn });
    expect(AGENT_TOOLS.find((t) => t.name === 'list_registrations')!.description)
      .toContain('protectedUntil and extendedOn while that deal is open; both are null once it is won, lost or removed');
    expect(deps.events.events).toEqual([]);
  });

  it('list_registrations refuses an unknown key, a bad state and a companyId, and answers none for a company without a Deals file', async () => {
    const { deps, ctx } = await setup('read');
    expect(value(await runTool(ctx, 'list_registrations', {}))).toEqual({ items: [], nextCursor: null });
    const create = vi.spyOn(deps.dealBooks, 'create');
    for (const input of [{ nope: 1 }, { state: 'maybe' }, { companyId: BEN_CO }, { accept: true }]) {
      expect({ input, ok: (await runTool(ctx, 'list_registrations', input)).ok }).toEqual({ input, ok: false });
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('list_registrations never answers Ben\'s registrations to Anna, and list_deals answers no registration', async () => {
    const { deps, ctx } = await setup('read');
    const w = await withRegistrations(deps);
    const theirs = await addPartner(deps, ben, BEN_CO, 'Their Partner');
    const made = await ensureDealBook(deps, ben, BEN_CO);
    if (!made.ok) throw new Error('setup');
    await deps.dealBooks.apply({ fileId: made.fileId }, {
      kind: 'register', registeredOn: '2026-11-27', answerHours: 48,
      values: { partnerId: theirs.partnerId, registeredById: 'e_x', customer: 'Secret Buyer', customerWebsite: 'secret.example', workDone: 'x' },
    }, { now: '2026-11-27T09:30:00.000Z', actor: 'Test' });
    const listed = value(await runTool(ctx, 'list_registrations', {})) as { items: Array<{ customer: string }> };
    expect(listed.items.map((r) => r.customer).sort()).toEqual(['Contoso', 'Northwind', 'Tailspin']);
    expect(value(await runTool(ctx, 'list_registrations', { partnerId: theirs.partnerId }))).toEqual({ items: [], nextCursor: null });
    expect(JSON.stringify(value(await runTool(ctx, 'list_deals', {})))).toBe(JSON.stringify({ items: [], nextCursor: null }));
    expect(w.northwind).toBeTruthy();
  });

  it('this_week lists the waiting registrations and says so in its description', async () => {
    const { deps, ctx } = await setup('read');
    const w = await withRegistrations(deps);
    const week = value(await runTool(ctx, 'this_week', {})) as { registrations: Array<{ registrationId: string }> };
    expect(week.registrations.map((r) => r.registrationId)).toEqual([w.contoso, w.northwind]);
    expect(AGENT_TOOLS.find((t) => t.name === 'this_week')!.description).toMatch(/registrations/);
  });

  /** Two partners: one signed 120 days ago straight through the store (quiet), one signed through changePartner today. */
  async function withQuiet() {
    const { deps, ctx } = await setup();
    const quiet = await addPartner(deps, anna, ANNA_CO, 'Quiet Co');
    const busy = await addPartner(deps, anna, ANNA_CO, 'Busy Co');
    await partnerChange(deps, anna, ANNA_CO, { kind: 'markSigned', partnerId: busy.partnerId, signedDate: '2026-06-30' });
    const book = (await deps.directory.partnerBook(ANNA_CO))!;
    const signed = await deps.partnerBooks.apply({ fileId: book.fileId }, { kind: 'markSigned', partnerId: quiet.partnerId, signedDate: '2026-06-30' }, { now: '2026-06-30T08:00:00.000Z', actor: 'Hand' });
    if (!signed.ok) throw new Error('setup');
    return { deps, ctx, quiet, busy };
  }

  it('this_week answers the quiet partners, and says so in its description', async () => {
    const { ctx, quiet } = await withQuiet();
    const week = value(await runTool(ctx, 'this_week', {})) as { quiet: Array<{ partnerId: string }> };
    expect(week.quiet.map((q) => q.partnerId)).toEqual([quiet.partnerId]);
    expect(AGENT_TOOLS.find((t) => t.name === 'this_week')!.description).toMatch(/quiet/);
  });

  it('list_partners with quiet: true lists only the quiet partner, and without it all rows, with no extra read', async () => {
    const { deps, ctx, quiet } = await withQuiet();
    type Page = { items: PartnerRow[] };
    const dealsRead = vi.spyOn(deps.dealBooks, 'read');
    const all = value(await runTool(ctx, 'list_partners', {})) as Page;
    expect(all.items).toHaveLength(2);
    expect(dealsRead).not.toHaveBeenCalled();
    const only = value(await runTool(ctx, 'list_partners', { quiet: true })) as Page;
    expect(only.items.map((r) => r.partnerId)).toEqual([quiet.partnerId]);
    expect(AGENT_TOOLS.find((t) => t.name === 'list_partners')!.description).toMatch(/quiet/);
  });

  it('list_deals answers an empty list for a company without deals, and never Ben\'s deals to Anna', async () => {
    const { deps, ctx } = await setup();
    expect(value(await runTool(ctx, 'list_deals', {}))).toEqual({ items: [], nextCursor: null });
    const theirs = await addPartner(deps, ben, BEN_CO, 'Their Partner');
    const added = await addDeal(deps, ben, { companyId: BEN_CO, values: { partnerId: theirs.partnerId, customer: 'Secret Buyer' } });
    expect(added.ok).toBe(true);
    expect(value(await runTool(ctx, 'list_deals', { partnerId: theirs.partnerId }))).toEqual({ items: [], nextCursor: null });
  });

  it('list_partners pages 120 partners as 50, 50, 20 and filters by stage', async () => {
    const { deps, ctx } = await setup();
    const added: Array<{ accountId: string; partnerId: string }> = [];
    for (let i = 0; i < 120; i++) added.push(await addPartner(deps, anna, ANNA_CO, `Partner ${i}`));
    for (const { partnerId } of added.slice(0, 20)) {
      await partnerChange(deps, anna, ANNA_CO, { kind: 'markSigned', partnerId, signedDate: SIGNED });
    }
    deps.events.events.length = 0;
    type Page = { items: PartnerRow[]; nextCursor: string | null };
    const first = value(await runTool(ctx, 'list_partners', {})) as Page;
    expect(first.items).toHaveLength(50);
    const second = value(await runTool(ctx, 'list_partners', { cursor: first.nextCursor })) as Page;
    expect(second.items).toHaveLength(50);
    const third = value(await runTool(ctx, 'list_partners', { cursor: second.nextCursor })) as Page;
    expect(third.items).toHaveLength(20);
    expect(third.nextCursor).toBeNull();
    const all = [...first.items, ...second.items, ...third.items];
    expect(all.map((r) => r.partnerId)).toEqual(added.map((a) => a.partnerId));
    expect(all[0]).toEqual({
      accountId: added[0]!.accountId, partnerId: added[0]!.partnerId, name: 'Partner 0', partnerType: 'reseller', stage: 'onboarding', step: null,
      closed: null, mapHealth: null, nextDate: null,
    });
    expect(all[20]).toMatchObject({ name: 'Partner 20', stage: 'recruitment', step: 'researched' });

    const onboarding = value(await runTool(ctx, 'list_partners', { stage: 'onboarding' })) as Page;
    expect(onboarding.items.map((r) => r.partnerId)).toEqual(added.slice(0, 20).map((a) => a.partnerId));
    expect(onboarding.nextCursor).toBeNull();
    const small = value(await runTool(ctx, 'list_partners', { stage: 'recruitment', limit: 100 })) as Page;
    expect(small.items).toHaveLength(100);
    expect(deps.events.events).toEqual([]);
  });

  it('list_partners filters by partner type and by market', async () => {
    const { deps, ctx } = await setup();
    const f = await withEverything(deps, anna, ANNA_CO);
    const other = await addPartner(deps, anna, ANNA_CO, 'Beta', 'referral');
    type Page = { items: PartnerRow[] };
    const byType = value(await runTool(ctx, 'list_partners', { partnerType: 'referral' })) as Page;
    expect(byType.items.map((r) => r.partnerId)).toEqual([other.partnerId]);
    const byMarket = value(await runTool(ctx, 'list_partners', { marketId: f.marketId })) as Page;
    expect(byMarket.items.map((r) => r.partnerId)).toEqual([f.partnerId]);
    expect(value(await runTool(ctx, 'list_partners', { marketId: 'mk_nothere' }))).toEqual({ items: [], nextCursor: null });
  });

  it('get_partner returns the account with its partner types, people, calls and market links', async () => {
    const { deps, ctx } = await setup();
    const f = await withEverything(deps, anna, ANNA_CO);
    const reseller = f.partnerId;
    const referral = (await partnerChange(deps, anna, ANNA_CO, {
      kind: 'add', entity: 'partner', values: { accountId: f.accountId, partnerType: 'referral', whyItFits: 'Fits' },
    })).entityId!;
    const elsewhere = await addPartner(deps, anna, ANNA_CO, 'Beta');
    const read = value(await runTool(ctx, 'get_partner', { accountId: f.accountId })) as PartnerAccountRead;
    expect(read.account).toMatchObject({ id: f.accountId, company: 'Acme' });
    expect(read.partners.map((p) => p.id)).toEqual([reseller, referral]);
    expect(read.partners[0]).toMatchObject({ stage: 'onboarding', signedDate: SIGNED });
    expect(read.marketLinks.map((l) => l.marketId)).toEqual([f.marketId]);
    expect(read.partners.map((p) => p.id)).not.toContain(elsewhere.partnerId);
    expect(read).toHaveProperty('people');
    expect(read).toHaveProperty('calls');
    expect(read).toHaveProperty('qualifications');
  });

  it('get_partner with a missing account is not_found', async () => {
    const { ctx } = await setup();
    expect(await runTool(ctx, 'get_partner', { accountId: 'ac_missing' })).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('the list tools page what their commands list', async () => {
    const { deps, ctx } = await setup();
    const f = await withEverything(deps, anna, ANNA_CO);
    const items = async (name: string, input: Record<string, unknown> = {}) =>
      (value(await runTool(ctx, name, input)) as { items: Array<Record<string, unknown>>; nextCursor: string | null });
    expect(await items('list_markets')).toMatchObject({ items: [{ marketId: f.marketId }], nextCursor: null });
    expect(await items('list_programs')).toMatchObject({ items: [{ programId: f.programId }], nextCursor: null });
    expect(await items('list_cases')).toMatchObject({ items: [{ caseId: f.caseId, partnerId: f.partnerId }], nextCursor: null });
    expect(await items('list_cases', { partnerId: 'pt_other' })).toEqual({ items: [], nextCursor: null });
    expect(await items('list_maps')).toMatchObject({ items: [{ mapId: f.mapId, partnerId: f.partnerId }], nextCursor: null });
    expect(await items('list_maps', { partnerId: f.partnerId, limit: 1 })).toMatchObject({ items: [{ mapId: f.mapId }], nextCursor: null });
    expect(await items('list_reviews')).toMatchObject({ items: [{ mapId: f.mapId, reviewId: f.reviewId }], nextCursor: null });
  });

  it('the get tools return what their commands return, ids in place', async () => {
    const { deps, ctx } = await setup();
    const f = await withEverything(deps, anna, ANNA_CO);
    const get = async (name: string, input: Record<string, unknown>) => value(await runTool(ctx, name, input)) as Record<string, unknown>;
    expect(await get('get_map', { mapId: f.mapId })).toMatchObject({ value: { info: { partnerId: f.partnerId } } });
    expect(await get('get_case', { caseId: f.caseId })).toHaveProperty('value');
    expect(await get('get_market', { marketId: f.marketId })).toMatchObject({ value: { info: { marketId: f.marketId, companyId: ANNA_CO } } });
    expect(await get('get_program', { programId: f.programId })).toHaveProperty('value');
    expect(await get('get_review', { mapId: f.mapId, reviewId: f.reviewId })).toMatchObject({ mapId: f.mapId, review: { id: f.reviewId } });
    expect(await get('get_company_facts', {})).toHaveProperty('value');
  });
});

describe('get_partner with include (question 22)', () => {
  /** Anna's Acme with everything, a second partner type (referral) with no MAP, and Beta (another account) with a MAP and a case. */
  async function withTwoTypes() {
    const { deps, ctx } = await setup();
    const f = await withEverything(deps, anna, ANNA_CO);
    const referral = (await partnerChange(deps, anna, ANNA_CO, {
      kind: 'add', entity: 'partner', values: { accountId: f.accountId, partnerType: 'referral', whyItFits: 'Fits' },
    })).entityId!;
    const { programId } = value(await createProgram(deps, anna, { companyId: ANNA_CO, partnerType: 'referral', from: 'fresh' }));
    await partnerChange(deps, anna, ANNA_CO, { kind: 'update', entity: 'partner', id: referral, patch: { programId } });
    const beta = await addPartner(deps, anna, ANNA_CO, 'Beta');
    const betaMap = value(await startMap(deps, anna, { companyId: ANNA_CO, partnerId: beta.partnerId })).mapId;
    const betaCase = value(await createCase(deps, anna, { companyId: ANNA_CO, partnerId: beta.partnerId, programId: f.programId })).caseId;
    const fileOf = async (mapId: string) => (await deps.directory.map(mapId))!.fileId;
    const caseFileOf = async (caseId: string) => (await deps.directory.businessCase(caseId))!.fileId;
    deps.events.events.length = 0;
    const mapReads = vi.spyOn(deps.maps, 'read');
    const caseReads = vi.spyOn(deps.cases, 'read');
    return { deps, ctx, f, referral, beta, betaMap, betaCase, fileOf, caseFileOf, mapReads, caseReads };
  }
  const filesRead = (spy: { mock: { calls: Array<[{ fileId: string }]> } }) => spy.mock.calls.map(([ref]) => ref.fileId);

  it('without include, answers exactly what it did', async () => {
    const { ctx, f, mapReads, caseReads } = await withTwoTypes();
    const read = value(await runTool(ctx, 'get_partner', { accountId: f.accountId })) as PartnerAccountRead;
    expect(Object.keys(read)).toEqual(['account', 'partners', 'people', 'calls', 'qualifications', 'marketLinks']);
    expect(mapReads).not.toHaveBeenCalled();
    expect(caseReads).not.toHaveBeenCalled();
  });

  it('include map reads only the MAPs of the account’s partner types', async () => {
    const { ctx, f, mapReads, caseReads, fileOf } = await withTwoTypes();
    const read = value(await runTool(ctx, 'get_partner', { accountId: f.accountId, include: ['map'] })) as PartnerAccountRead;
    expect(read.maps).toHaveLength(1);
    expect(read.maps![0]).toMatchObject({ partnerId: f.partnerId, mapId: f.mapId, read: { ok: true } });
    expect(read.maps![0]!.read).toEqual(await runTool(ctx, 'get_map', { mapId: f.mapId }));
    expect(read).not.toHaveProperty('cases');
    expect(read).not.toHaveProperty('reviews');
    // Anna's MAP was read twice: once by get_partner, once by get_map above. Beta's MAP never.
    expect(filesRead(mapReads)).toEqual([await fileOf(f.mapId), await fileOf(f.mapId)]);
    expect(caseReads).not.toHaveBeenCalled();
  });

  it('include cases reads each case of the account, newest first, and no MAP', async () => {
    const { deps, ctx, f, referral, betaCase, mapReads, caseReads, caseFileOf } = await withTwoTypes();
    deps.clock = () => '2026-10-29T10:00:00.000Z';
    const second = value(await createCase(deps, anna, { companyId: ANNA_CO, partnerId: referral })).caseId;
    deps.clock = () => '2026-10-30T10:00:00.000Z';
    const third = value(await createCase(deps, anna, { companyId: ANNA_CO, partnerId: f.partnerId })).caseId;
    caseReads.mockClear();
    const read = value(await runTool(ctx, 'get_partner', { accountId: f.accountId, include: ['cases'] })) as PartnerAccountRead;
    expect(read.cases!.map((c) => [c.partnerId, c.caseId])).toEqual([[f.partnerId, third], [referral, second], [f.partnerId, f.caseId]]);
    expect(read.cases!.every((c) => c.read.ok)).toBe(true);
    expect(read.cases![0]!.read).toEqual(await runTool(ctx, 'get_case', { caseId: third }));
    expect(filesRead(caseReads).slice(0, 3)).toEqual([await caseFileOf(third), await caseFileOf(second), await caseFileOf(f.caseId)]);
    expect(filesRead(caseReads)).not.toContain(await caseFileOf(betaCase));
    expect(read).not.toHaveProperty('maps');
    expect(read).not.toHaveProperty('casesTruncated');
    expect(mapReads).not.toHaveBeenCalled();
  });

  it('include cases reads the 20 newest cases and says there are more', async () => {
    const { deps, ctx, f, caseReads } = await withTwoTypes();
    const made: string[] = [];
    for (let day = 1; day <= 21; day++) {
      deps.clock = () => `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`;
      made.push(value(await createCase(deps, anna, { companyId: ANNA_CO, partnerId: f.partnerId })).caseId);
    }
    caseReads.mockClear();
    const read = value(await runTool(ctx, 'get_partner', { accountId: f.accountId, include: ['cases'] })) as PartnerAccountRead;
    // 22 cases (21 made here and the fixture's): the 20 newest, newest first, each read; the 2 oldest neither.
    expect(read.cases!.map((c) => c.caseId)).toEqual([...made].reverse().slice(0, 20));
    expect(read.casesTruncated).toBe(true);
    expect(caseReads).toHaveBeenCalledTimes(20);
  });

  it('a MAP of the account another person in the company owns is neither read nor listed', async () => {
    const { deps, ctx, f, referral, mapReads, fileOf } = await withTwoTypes();
    await deps.directory.addMap({
      mapId: 'mp_carasmap00', fileId: 'file_caras_map', ownerUserId: 'u_cara', companyId: ANNA_CO, partnerId: referral,
      partnerType: 'referral', displayName: 'Acme as referral partner', createdAt: '2026-10-28T09:00:00.000Z', startedOn: '2026-10-28',
    });
    const result = await runTool(ctx, 'get_partner', { accountId: f.accountId, include: ['map', 'reviews'] });
    const read = value(result) as PartnerAccountRead;
    expect(read.maps!.map((m) => m.mapId)).toEqual([f.mapId]);
    expect(read.reviews!.map((r) => r.partnerId)).toEqual([f.partnerId]);
    expect(JSON.stringify(result)).not.toContain('mp_carasmap00');
    expect(filesRead(mapReads)).toEqual([await fileOf(f.mapId), await fileOf(f.mapId)]);
  });

  it('include reviews lists each MAP’s reviews by partner type, and reads no other MAP', async () => {
    const { ctx, f, mapReads, caseReads, fileOf } = await withTwoTypes();
    const read = value(await runTool(ctx, 'get_partner', { accountId: f.accountId, include: ['reviews'] })) as PartnerAccountRead;
    expect(read.reviews).toHaveLength(1);
    expect(read.reviews![0]).toMatchObject({ partnerId: f.partnerId, read: { ok: true } });
    const lines = (read.reviews![0]!.read as { ok: true; value: Array<{ mapId: string; reviewId: string | null }> }).value;
    expect(lines).toEqual([expect.objectContaining({ mapId: f.mapId, reviewId: f.reviewId })]);
    expect(filesRead(mapReads)).toEqual([await fileOf(f.mapId)]);
    expect(caseReads).not.toHaveBeenCalled();
    expect(read).not.toHaveProperty('maps');
    expect(read).not.toHaveProperty('cases');
  });

  it('a case file that can’t be read answers its failure in its item, and the rest still comes', async () => {
    const { deps, ctx, f, referral, caseFileOf, caseReads } = await withTwoTypes();
    const other = value(await createCase(deps, anna, { companyId: ANNA_CO, partnerId: referral })).caseId;
    const broken = await caseFileOf(f.caseId);
    caseReads.mockRestore();
    const real = deps.cases.read.bind(deps.cases);
    vi.spyOn(deps.cases, 'read').mockImplementation(async (ref) =>
      (ref.fileId === broken ? { ok: false, error: 'file_not_found', message: 'gone' } : real(ref)));
    const result = await runTool(ctx, 'get_partner', { accountId: f.accountId, include: ['map', 'cases'] });
    expect(result.ok).toBe(true);
    const read = value(result) as PartnerAccountRead;
    const byId = new Map(read.cases!.map((c) => [c.caseId, c.read]));
    expect(byId.get(f.caseId)).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(byId.get(other)).toMatchObject({ ok: true });
    expect(read.maps![0]!.read.ok).toBe(true);
    expect(read.account.id).toBe(f.accountId);
  });

  it('refuses an unknown include, and reads nothing', async () => {
    const { deps, ctx, f, mapReads, caseReads } = await withTwoTypes();
    const bookReads = vi.spyOn(deps.partnerBooks, 'read');
    for (const include of [['everything'], ['MAP'], [], ['map', 'cases', 'reviews', 'map']]) {
      expect(await runTool(ctx, 'get_partner', { accountId: f.accountId, include })).toMatchObject({ ok: false, error: 'invalid' });
    }
    expect(bookReads).not.toHaveBeenCalled();
    expect(mapReads).not.toHaveBeenCalled();
    expect(caseReads).not.toHaveBeenCalled();
  });

  it('the same include twice reads once', async () => {
    const { ctx, f, mapReads, fileOf } = await withTwoTypes();
    const read = value(await runTool(ctx, 'get_partner', { accountId: f.accountId, include: ['map', 'map'] })) as PartnerAccountRead;
    expect(read.maps).toHaveLength(1);
    expect(filesRead(mapReads)).toEqual([await fileOf(f.mapId)]);
  });

  it('runs only read commands, and Ben’s account answers as a missing one, with nothing of his read', async () => {
    const { deps, ctx, mapReads, caseReads } = await withTwoTypes();
    const bens = await withEverything(deps, ben, BEN_CO, 'Bens Partner');
    mapReads.mockClear();
    caseReads.mockClear();
    const all = ['map', 'cases', 'reviews'];
    const theirs = await runTool(ctx, 'get_partner', { accountId: bens.accountId, include: all });
    expect(theirs).toEqual(await runTool(ctx, 'get_partner', { accountId: 'ac_missing', include: all }));
    expect(theirs).toMatchObject({ ok: false, error: 'not_found' });
    expect(mapReads).not.toHaveBeenCalled();
    expect(caseReads).not.toHaveBeenCalled();
    // Run as Anna herself: a change would leave an event, and reads leave none (owner, 2026-11-14).
    const f = await withEverything(deps, anna, ANNA_CO, 'Corvid');
    const asOwner: AgentContext = { ...ctx, actor: anna as unknown as AgentActor };
    deps.events.events.length = 0;
    mapReads.mockClear();
    caseReads.mockClear();
    value(await runTool(asOwner, 'get_partner', { accountId: f.accountId, include: all }));
    expect(mapReads).toHaveBeenCalled();
    expect(caseReads).toHaveBeenCalled();
    expect(deps.events.events.map((e) => e.command)).toEqual([]);
  });
});

describe('get_review without a reviewId', () => {
  it('a read agent reads the current horizon\'s review, with its prep and scorecard', async () => {
    const { deps, ctx } = await setup('read');
    const f = await withEverything(deps, anna, ANNA_CO);
    const read = value(await runTool(ctx, 'get_review', { mapId: f.mapId })) as Record<string, unknown>;
    expect(read).toMatchObject({ mapId: f.mapId, review: { id: f.reviewId }, status: { kind: 'coming' } });
    expect(read).toHaveProperty('numbers');
    expect(read).toHaveProperty('items');
    expect(read).toEqual(value(await runTool(ctx, 'get_review', { mapId: f.mapId, reviewId: f.reviewId })));
    expect(deps.events.events).toEqual([]);
  });

  it('answers the section Deals as its shown lines only: never the deals, their values or the people it was counted from', async () => {
    const { deps, ctx } = await setup('read');
    const f = await withEverything(deps, anna, ANNA_CO);
    value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId: f.partnerId, customer: 'Northwind', value: 424242 } }));
    value(await addDeal(deps, anna, { companyId: ANNA_CO, values: { partnerId: f.partnerId, customer: 'Contoso', value: 515151, status: 'won', closedOn: '2026-10-01' } }));
    deps.events.events.length = 0;
    const read = value(await runTool(ctx, 'get_review', { mapId: f.mapId })) as { deals: Record<string, unknown> };
    expect(Object.keys(read.deals)).toEqual(['kind', 'lines']);
    expect(read.deals.kind).toBe('live');
    const lines = read.deals.lines as { open: Array<{ customer: string; stage: string }>; closed: Array<{ customer: string; stage: string }> };
    expect(lines.open.map((l) => [l.customer, l.stage])).toEqual([['Northwind', 'registered']]);
    expect(lines.closed.map((l) => [l.customer, l.stage])).toEqual([['Contoso', 'won']]);
    expect(JSON.stringify(read.deals)).not.toMatch(/424242|515151|stageSince|updatedBy|partnerOwnerId/);
    expect(deps.events.events).toEqual([]);
  });

  it('answers the category\'s questions (null for Other) and a channel prep\'s sellers', async () => {
    const { deps, ctx } = await setup('read');
    const f = await withEverything(deps, anna, ANNA_CO);
    const read = value(await runTool(ctx, 'get_review', { mapId: f.mapId })) as { questions: unknown; sellers: { kind: string; lines: unknown[] } | null };
    expect(read.questions).toEqual(OPERATING_MODELS.channel.questions);
    expect(read.sellers).toMatchObject({ kind: 'live' });
    // Other has no model: no questions.
    const other = await addPartner(deps, anna, ANNA_CO, 'Gamma', 'other');
    const { mapId } = value(await startMap(deps, anna, { companyId: ANNA_CO, partnerId: other.partnerId }));
    await partnerChange(deps, anna, ANNA_CO, { kind: 'markSigned', partnerId: other.partnerId, signedDate: SIGNED });
    value(await openReview(deps, anna, { mapId }));
    const none = value(await runTool(ctx, 'get_review', { mapId })) as { questions: unknown; sellers: unknown };
    expect(none.questions).toBeNull();
    expect(none.sellers).toBeNull();
    // Before a prep there is a category too, and so questions.
    expect(AGENT_TOOLS.find((t) => t.name === 'get_review')!.description).toContain('questions holds the review\'s three questions');
  });

  it('before the prep, it answers the coming review\'s status with no review, not a refusal', async () => {
    const { deps, ctx } = await setup('read');
    const { partnerId } = await addPartner(deps, anna, ANNA_CO, 'Acme');
    const { mapId } = value(await startMap(deps, anna, { companyId: ANNA_CO, partnerId }));
    await partnerChange(deps, anna, ANNA_CO, { kind: 'markSigned', partnerId, signedDate: SIGNED });
    const read = value(await runTool(ctx, 'get_review', { mapId })) as Record<string, unknown>;
    expect(read).toMatchObject({ mapId, review: null, status: { kind: 'coming' } });
    expect(deps.events.events.filter((e) => e.command === 'reviews.open')).toEqual([]);
  });
});

describe('another person\'s ids (Review Focus 1)', () => {
  it('get_map with Ben\'s map id by Anna\'s agent is file_not_found, like a missing id', async () => {
    const { deps, ctx } = await setup();
    await withEverything(deps, anna, ANNA_CO);
    const bens = await withEverything(deps, ben, BEN_CO, 'Bens Partner');
    const theirs = await runTool(ctx, 'get_map', { mapId: bens.mapId });
    expect(theirs).toMatchObject({ ok: false, error: 'file_not_found' });
    expect(theirs).toEqual(await runTool(ctx, 'get_map', { mapId: 'mp_missing0000' }));
    expect(deps.events.events).toEqual([]);
  });

  it('every get tool answers Ben\'s id as it answers a missing one, and Anna\'s lists show none of Ben\'s', async () => {
    const { deps, ctx } = await setup();
    await withEverything(deps, anna, ANNA_CO);
    const bens = await withEverything(deps, ben, BEN_CO, 'Bens Partner');
    const pairs: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
      ['get_partner', { accountId: bens.accountId }, { accountId: 'ac_missing' }],
      ['get_market', { marketId: bens.marketId }, { marketId: 'mk_missing' }],
      ['get_program', { programId: bens.programId }, { programId: 'pg_missing' }],
      ['get_case', { caseId: bens.caseId }, { caseId: 'cs_missing' }],
      ['get_map', { mapId: bens.mapId }, { mapId: 'mp_missing' }],
      ['get_review', { mapId: bens.mapId, reviewId: bens.reviewId }, { mapId: 'mp_missing', reviewId: bens.reviewId }],
      ['get_review', { mapId: bens.mapId }, { mapId: 'mp_missing' }],
    ];
    for (const [name, theirs, missing] of pairs) {
      const answer = await runTool(ctx, name, theirs);
      expect({ name, ok: answer.ok }).toEqual({ name, ok: false });
      expect({ name, answer }).toEqual({ name, answer: await runTool(ctx, name, missing) });
    }
    const lists = ['list_partners', 'list_markets', 'list_programs', 'list_cases', 'list_maps', 'list_reviews'];
    const bensIds = new Set(Object.values(bens));
    for (const name of lists) {
      const listed = JSON.stringify(value(await runTool(ctx, name, {})));
      for (const id of bensIds) expect({ name, id, listed: listed.includes(id) }).toEqual({ name, id, listed: false });
    }
    expect(deps.events.events).toEqual([]);
  });
});
