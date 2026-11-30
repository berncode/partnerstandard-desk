import { FOUR_C } from '@partner-desk/method';
import { COPY } from '@partner-desk/copy';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Actor, AgentLevel } from '../actor';
import { addDeal, readDeals } from '../deals';
import { changeMarket, createMarket } from '../markets';
import { changePartner, readPartners } from '../partners';
import { rejectProposal } from '../proposals';
import { FORBIDDEN } from '../result';
import { makeTestDeps } from '../testing';
import { agentContext } from './context';
import type { PartnerAccountRead } from './read-tools';
import { AGENT_TOOLS, findTool, runTool } from './tools';

const CO = 'co_aaaaaaaaaa';
const ruth: Actor = { kind: 'owner', userId: 'u_bern', displayName: 'Ruth' };
const SPEC_4C = 'Proposes desk check 4C scores for one partner type, each letter with a score from 0 to 3 and its evidence, for example '
  + 'from a web search or from a call\'s notes. The person accepts or rejects each letter in PartnerStandard Desk. The confirmed check is the '
  + 'person\'s own; this tool never changes it.';

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

/** Ruth's Partners file with Acme (a reseller in Recruitment) and a market with one hypothesis; their agent at `level`. */
async function setup(level: AgentLevel = 'propose') {
  const deps = makeTestDeps({ companies: { u_bern: CO } });
  await readPartners(deps, ruth, { companyId: CO });
  deps.proposals.allowApp('u_bern', 'c_claude', 'Claude');
  const change = async (c: Record<string, unknown>) => value(await changePartner(deps, ruth, { companyId: CO, change: c })).entityId!;
  const accountId = await change({ kind: 'add', entity: 'account', values: { company: 'Acme' } });
  const partnerId = await change({ kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } });
  const { marketId } = value(await createMarket(deps, ruth, {
    companyId: CO, info: { marketName: 'Austria', partnerType: 'reseller', ourProduct: 'Tool', ourTargetCustomers: 'Banks' },
  }));
  const hypothesisId = value(await changeMarket(deps, ruth, {
    marketId, change: { kind: 'add', entity: 'hypothesis', values: { name: 'Banks' } },
  })).entityId!;
  const ctx = await agentContext(deps, { userId: 'u_bern', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' } });
  deps.events.events.length = 0;
  return { deps, ctx, accountId, partnerId, marketId, hypothesisId };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** The partner type's and the market's updatedAt as an agent reads them, with the read tools. */
async function readAts(s: Setup) {
  const account = value(await runTool(s.ctx, 'get_partner', { accountId: s.accountId })) as PartnerAccountRead;
  const market = value(await runTool(s.ctx, 'get_market', { marketId: s.marketId })) as {
    value: { info: { updatedAt: string | null }; hypotheses: Array<{ id: string; updatedAt: string | null }> };
  };
  return {
    partner: account.partners[0]!.updatedAt,
    market: market.value.info.updatedAt,
    hypothesis: market.value.hypotheses.find((h) => h.id === s.hypothesisId)!.updatedAt,
  };
}

/** Each propose tool with an input it accepts. */
async function proposals(s: Setup): Promise<Record<string, Record<string, unknown>>> {
  const at = await readAts(s);
  return {
    propose_4c_scores: { partnerId: s.partnerId, expectedUpdatedAt: at.partner, letters: { customerBase: { score: 3, evidence: 'Serves 400 banks.' } } },
    propose_stage: { partnerId: s.partnerId, expectedUpdatedAt: at.partner, to: 'discovery_call', reason: 'They answered our email.' },
    propose_close: { partnerId: s.partnerId, expectedUpdatedAt: at.partner, as: 'not_now', reason: 'No budget this year.' },
    propose_signed: { partnerId: s.partnerId, expectedUpdatedAt: at.partner, signedDate: '2026-10-27', reason: 'Signed yesterday.' },
    propose_partners: { marketId: s.marketId, companies: [{ company: 'Acme' }, { company: 'Globex', website: 'globex.example' }], reason: 'A web search.' },
    propose_hypothesis_status: { marketId: s.marketId, hypothesisId: s.hypothesisId, expectedUpdatedAt: at.hypothesis, to: 'holds', reason: 'Three calls agree.' },
    propose_market_status: { marketId: s.marketId, expectedUpdatedAt: at.market, to: 'validated', note: 'Two partners signed.', reason: 'Both signed.' },
    propose_deals: { partnerId: s.partnerId, deals: [{ customer: 'Contoso', deal: 'Rollout', value: '12000' }], reason: 'Read from Pipedrive.' },
  };
}

const PROPOSE_TOOLS = [
  'propose_4c_scores', 'propose_stage', 'propose_close', 'propose_signed', 'propose_partners', 'propose_hypothesis_status',
  'propose_market_status', 'propose_deals', 'withdraw_proposal',
];
/** The tool's description, as the plan words it (Task 8), with where a new deal's stage is set (final wave S8). */
const DEALS_DESCRIPTION = 'Proposes 1 to 50 deals of one partner type (partnerId from list_partners) with the deal table\'s columns. alreadyOnList '
  + 'in the answer lists, by their place (0 first), the ones that look like an open deal of that partner Desk has. The person picks which to add '
  + 'in PartnerStandard Desk; nothing is added before. A new proposal of yours for the same partner replaces your waiting one: send the whole '
  + 'list. Refused while a CRM is connected: it fills the deals. A new open deal starts at Registered; set its stage with update_deal after it '
  + 'is added.';

describe('the propose tools', () => {
  it('are the seven of spec 6.1, propose_deals and withdraw_proposal, at level propose, with the plan’s routes', () => {
    expect(AGENT_TOOLS.filter((t) => t.level === 'propose').map((t) => `${t.name} ${t.rest.method} ${t.rest.path}`)).toEqual([
      'propose_4c_scores POST /proposals/4c-scores',
      'propose_stage POST /proposals/stage',
      'propose_close POST /proposals/close',
      'propose_signed POST /proposals/signed',
      'propose_partners POST /proposals/partners',
      'propose_hypothesis_status POST /proposals/hypothesis-status',
      'propose_market_status POST /proposals/market-status',
      'propose_deals POST /proposals/deals',
      'withdraw_proposal POST /proposals/{proposalId}/withdraw',
    ]);
    expect(findTool('propose_deals')!.description).toBe(DEALS_DESCRIPTION);
    expect(findTool('list_proposals')).toMatchObject({ level: 'read', rest: { method: 'GET', path: '/proposals' } });
  });

  it('each input is strict, names a reason where the plan does, and the target’s expectedUpdatedAt', () => {
    const fields = (name: string) => {
      const schema = z.toJSONSchema(findTool(name)!.input, { io: 'input' }) as { properties: Record<string, unknown>; required?: string[]; additionalProperties: unknown };
      expect(schema.additionalProperties, name).toBe(false);
      return { all: Object.keys(schema.properties).sort(), required: [...(schema.required ?? [])].sort() };
    };
    expect(fields('propose_4c_scores')).toEqual({ all: ['expectedUpdatedAt', 'letters', 'partnerId'], required: ['expectedUpdatedAt', 'letters', 'partnerId'] });
    expect(fields('propose_stage').all).toEqual(['expectedUpdatedAt', 'partnerId', 'reason', 'to']);
    expect(fields('propose_close').all).toEqual(['as', 'expectedUpdatedAt', 'partnerId', 'reason']);
    expect(fields('propose_signed').all).toEqual(['expectedUpdatedAt', 'partnerId', 'reason', 'signedDate']);
    expect(fields('propose_partners')).toEqual({ all: ['companies', 'hypothesisId', 'marketId', 'reason'], required: ['companies', 'marketId', 'reason'] });
    expect(fields('propose_hypothesis_status').all).toEqual(['expectedUpdatedAt', 'hypothesisId', 'marketId', 'reason', 'to']);
    expect(fields('propose_market_status').all).toEqual(['expectedUpdatedAt', 'marketId', 'note', 'reason', 'to']);
    expect(fields('propose_deals')).toEqual({ all: ['deals', 'partnerId', 'reason'], required: ['deals', 'partnerId', 'reason'] });
    expect(fields('withdraw_proposal').all).toEqual(['proposalId']);
    expect(fields('list_proposals')).toEqual({ all: ['cursor', 'limit', 'proposalId', 'status'], required: [] });
    for (const name of ['propose_stage', 'propose_close', 'propose_signed', 'propose_hypothesis_status', 'propose_market_status']) {
      expect(fields(name).required, name).toEqual(fields(name).all);
    }
  });

  it('propose_4c_scores has no confirmed letter in its schema, and its description is the spec’s', async () => {
    const tool = findTool('propose_4c_scores')!;
    expect(tool.description).toBe(SPEC_4C);
    const schema = z.toJSONSchema(tool.input, { io: 'input' }) as unknown as { properties: { letters: { properties: Record<string, { properties: object }> } } };
    expect(JSON.stringify(schema)).not.toMatch(/confirmed/i);
    expect(Object.keys(schema.properties.letters.properties)).toEqual([...FOUR_C]);
    for (const c of FOUR_C) expect(Object.keys(schema.properties.letters.properties[c]!.properties).sort()).toEqual(['evidence', 'score']);

    const s = await setup();
    const at = await readAts(s);
    const letter = { score: 2, evidence: 'Known brand.' };
    for (const bad of [
      { partnerId: s.partnerId, expectedUpdatedAt: at.partner, letters: { credibility: letter }, confirmed: { credibility: letter } },
      { partnerId: s.partnerId, expectedUpdatedAt: at.partner, letters: { credibility: letter, confirmed: letter } },
      { partnerId: s.partnerId, expectedUpdatedAt: at.partner, letters: { credibility: { ...letter, check: 'confirmed' } } },
    ]) {
      expect(await runTool(s.ctx, 'propose_4c_scores', bad)).toMatchObject({ ok: false, error: 'invalid' });
    }
    expect(s.deps.proposals.rows).toEqual([]);
  });

  it('propose_4c_scores with no letter names the letters field: "Propose at least one letter."', async () => {
    const s = await setup();
    const at = await readAts(s);
    const result = await runTool(s.ctx, 'propose_4c_scores', { partnerId: s.partnerId, expectedUpdatedAt: at.partner, letters: {} });
    expect(result).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { letters: COPY.PROPOSAL_NO_LETTER } });
  });

  it('each propose tool makes a waiting proposal, answers its id, status and the line for the person, and changes nothing else', async () => {
    const s = await setup();
    const inputs = await proposals(s);
    const before = value(await readPartners(s.deps, ruth, { companyId: CO })).value;
    for (const [name, input] of Object.entries(inputs)) {
      const answer = value(await runTool(s.ctx, name, input)) as Record<string, unknown>;
      const known = { propose_partners: ['alreadyPartners'], propose_deals: ['alreadyOnList'] }[name] ?? [];
      expect({ name, keys: Object.keys(answer).sort() }).toEqual({ name, keys: [...known, 'message', 'proposalId', 'status'].sort() });
      expect(answer).toMatchObject({ proposalId: expect.stringMatching(/^prp_/), status: 'waiting', message: 'Proposed. It waits for Ruth in PartnerStandard Desk.' });
    }
    // Acme is a reseller already; Globex is new.
    expect(s.deps.proposals.rows.map((r) => [r.kind, r.status])).toEqual([
      ['fourC', 'waiting'], ['stage', 'waiting'], ['close', 'waiting'], ['signed', 'waiting'], ['partners', 'waiting'],
      ['hypothesisStatus', 'waiting'], ['marketStatus', 'waiting'], ['deals', 'waiting'],
    ]);
    const after = value(await readPartners(s.deps, ruth, { companyId: CO })).value;
    expect(after.partners).toEqual(before.partners);
    expect(after.accounts).toEqual(before.accounts);
  });

  it('propose_partners answers which companies are partners already, by index; no hypothesis is null', async () => {
    const s = await setup();
    const answer = value(await runTool(s.ctx, 'propose_partners', (await proposals(s)).propose_partners)) as { alreadyPartners: number[] };
    expect(answer.alreadyPartners).toEqual([0]);
    expect(s.deps.proposals.rows[0]).toMatchObject({ kind: 'partners', marketId: s.marketId, hypothesisId: null });
  });

  it('propose_partners takes a hypothesisId of null as none', async () => {
    const s = await setup();
    value(await runTool(s.ctx, 'propose_partners', { ...(await proposals(s)).propose_partners, hypothesisId: null }));
    expect(s.deps.proposals.rows[0]).toMatchObject({ kind: 'partners', marketId: s.marketId, hypothesisId: null });
  });

  it('the 4C tool asks for every letter in one proposal', () => {
    const schema = z.toJSONSchema(findTool('propose_4c_scores')!.input, { io: 'input' }) as unknown as { properties: { letters: { description: string } } };
    expect(schema.properties.letters.description).toMatch(/Send every letter in one proposal\.$/);
  });

  it('propose_stage to exit answers invalid with "Only a person moves a partner into Exit."', async () => {
    const s = await setup();
    const at = await readAts(s);
    expect(await runTool(s.ctx, 'propose_stage', { partnerId: s.partnerId, expectedUpdatedAt: at.partner, to: 'exit', reason: 'Done.' }))
      .toEqual({ ok: false, error: 'invalid', message: COPY.PROPOSAL_NO_EXIT });
    expect(s.deps.proposals.rows).toEqual([]);
  });

  it('an old expectedUpdatedAt is a conflict that says to read again', async () => {
    const s = await setup();
    expect(await runTool(s.ctx, 'propose_close', { partnerId: s.partnerId, expectedUpdatedAt: '2026-01-01T00:00:00.000Z', as: 'no', reason: 'x' }))
      .toEqual({ ok: false, error: 'conflict', message: COPY.AGENT_CONFLICT });
  });

  it('a change-level agent’s propose call is forbidden, and nothing is written', async () => {
    for (const level of ['read', 'change'] as const) {
      const s = await setup(level);
      const inputs = await proposals(s);
      for (const name of PROPOSE_TOOLS) {
        const input = name === 'withdraw_proposal' ? { proposalId: 'prp_aaaaaaaaaa' } : inputs[name];
        expect({ level, name, result: await runTool(s.ctx, name, input) }).toEqual({ level, name, result: FORBIDDEN });
      }
      expect(s.deps.proposals.rows).toEqual([]);
      expect(s.deps.events.events).toEqual([]);
    }
  });

  it('withdraw_proposal withdraws its own waiting proposal; again answers the same', async () => {
    const s = await setup();
    const { proposalId } = value(await runTool(s.ctx, 'propose_stage', (await proposals(s)).propose_stage)) as { proposalId: string };
    expect(value(await runTool(s.ctx, 'withdraw_proposal', { proposalId }))).toEqual({ proposalId, status: 'withdrawn' });
    expect(value(await runTool(s.ctx, 'withdraw_proposal', { proposalId }))).toEqual({ proposalId, status: 'withdrawn' });
    expect(await runTool(s.ctx, 'withdraw_proposal', { proposalId: 'prp_zzzzzzzzzz' })).toMatchObject({ ok: false, error: 'not_found' });
  });
});

describe('propose_deals', () => {
  type Made = { proposalId: string; status: string; message: string; alreadyOnList: number[] };
  const deals = (customers: string[]) => customers.map((customer) => ({ customer, deal: 'Rollout' }));

  it('proposes deals of one partner and says which look like deals Desk has', async () => {
    const s = await setup();
    // Desk has an open Rollout with Northwind, and a won one with Contoso: only an open deal is on the list.
    value(await addDeal(s.deps, ruth, { companyId: CO, values: { partnerId: s.partnerId, customer: 'Northwind', name: 'Rollout' } }));
    value(await addDeal(s.deps, ruth, { companyId: CO, values: { partnerId: s.partnerId, customer: 'Contoso', name: 'Rollout', status: 'won', closedOn: '2026-10-01' } }));
    const before = value(await readDeals(s.deps, ruth, { companyId: CO })).value.deals;
    s.deps.events.events.length = 0;

    const made = value(await runTool(s.ctx, 'propose_deals', {
      partnerId: s.partnerId, reason: 'Read from Pipedrive.',
      deals: [{ customer: 'Contoso', deal: 'Rollout', status: 'Won', closedOn: '2026-10-01' }, { customer: 'northwind', deal: 'rollout' }, { customer: 'Fabrikam' }],
    })) as Made;

    expect(made).toEqual({
      proposalId: expect.stringMatching(/^prp_/), status: 'waiting', message: 'Proposed. It waits for Ruth in PartnerStandard Desk.', alreadyOnList: [1],
    });
    const items = value(await readPartners(s.deps, ruth, { companyId: CO })).value.proposalItems;
    expect(items.map((i) => [i.kind, i.what, i.proposed, i.about, i.partnerId, i.status])).toEqual([
      ['deals', 'deal', 'Contoso', 'Acme', s.partnerId, 'waiting'], ['deals', 'deal', 'northwind', 'Acme', s.partnerId, 'waiting'],
      ['deals', 'deal', 'Fabrikam', 'Acme', s.partnerId, 'waiting'],
    ]);
    expect(s.deps.proposals.rows).toEqual([expect.objectContaining({
      id: made.proposalId, kind: 'deals', accountId: s.accountId, partnerId: s.partnerId, marketId: null, hypothesisId: null, status: 'waiting',
    })]);
    // Nothing is added before the person decides.
    expect(value(await readDeals(s.deps, ruth, { companyId: CO })).value.deals).toEqual(before);
    expect(s.deps.events.events.map((e) => e.command)).toEqual(['proposals.create']);
  });

  it('replaces its waiting proposal for the same partner, not another partner’s', async () => {
    const s = await setup();
    const other = value(await changePartner(s.deps, ruth, { companyId: CO, change: { kind: 'add', entity: 'partner', values: { accountId: s.accountId, partnerType: 'distributor' } } })).entityId!;
    const first = value(await runTool(s.ctx, 'propose_deals', { partnerId: s.partnerId, deals: deals(['Contoso']), reason: 'Monday.' })) as Made;
    const theirs = value(await runTool(s.ctx, 'propose_deals', { partnerId: other, deals: deals(['Fabrikam']), reason: 'Monday.' })) as Made;
    const again = value(await runTool(s.ctx, 'propose_deals', { partnerId: s.partnerId, deals: deals(['Contoso', 'Tailspin']), reason: 'Tuesday.' })) as Made;

    expect(s.deps.proposals.rows.map((r) => [r.id, r.partnerId, r.status])).toEqual([
      [first.proposalId, s.partnerId, 'replaced'], [theirs.proposalId, other, 'waiting'], [again.proposalId, s.partnerId, 'waiting'],
    ]);
    const items = value(await readPartners(s.deps, ruth, { companyId: CO })).value.proposalItems;
    expect(items.map((i) => [i.proposalId, i.proposed, i.status])).toEqual([
      [first.proposalId, 'Contoso', 'replaced'], [theirs.proposalId, 'Fabrikam', 'waiting'],
      [again.proposalId, 'Contoso', 'waiting'], [again.proposalId, 'Tailspin', 'waiting'],
    ]);
  });

  it('refuses 51 deals', async () => {
    const s = await setup();
    const many = Array.from({ length: 51 }, (_, i) => ({ customer: `Customer ${i}` }));
    expect(await runTool(s.ctx, 'propose_deals', { partnerId: s.partnerId, deals: many, reason: 'All of them.' })).toMatchObject({ ok: false, error: 'invalid' });
    expect(s.deps.proposals.rows).toEqual([]);
    expect(value(await readPartners(s.deps, ruth, { companyId: CO })).value.proposalItems).toEqual([]);
    // 50 is the most (Ruling 1).
    expect(await runTool(s.ctx, 'propose_deals', { partnerId: s.partnerId, deals: many.slice(0, 50), reason: 'All of them.' })).toMatchObject({ ok: true });
  });

  it('refuses while a CRM is connected', async () => {
    const s = await setup();
    const connection = await s.deps.crmConnections.save({ userId: 'u_bern', companyId: CO, kind: 'hubspot', baseUrl: 'https://api.hubapi.com', key: 'k-1234' });
    // Before the match, Desk's deals list works as without a CRM: an agent may propose.
    expect(await runTool(s.ctx, 'propose_deals', { partnerId: s.partnerId, deals: deals(['Contoso']), reason: 'Monday.' })).toMatchObject({ ok: true });
    s.deps.proposals.rows.length = 0;
    await s.deps.crmConnections.markMatched(connection.id, '2026-10-28T10:00:00.000Z');
    s.deps.events.events.length = 0;
    const items = value(await readPartners(s.deps, ruth, { companyId: CO })).value.proposalItems;

    expect(await runTool(s.ctx, 'propose_deals', { partnerId: s.partnerId, deals: deals(['Fabrikam']), reason: 'Tuesday.' }))
      .toEqual({ ok: false, error: 'invalid', message: 'HubSpot fills the deals, so an agent can’t propose them.' });
    expect(COPY.PROPOSAL_DEALS_IN_CRM('HubSpot')).toBe('HubSpot fills the deals, so an agent can’t propose them.');
    expect(s.deps.proposals.rows).toEqual([]);
    expect(value(await readPartners(s.deps, ruth, { companyId: CO })).value.proposalItems).toEqual(items);
    expect(s.deps.events.events).toEqual([]);
  });
});

describe('list_proposals', () => {
  type Listed = { items: Array<Record<string, unknown>>; nextCursor: string | null };

  it('list_proposals after a reject shows the person’s note', async () => {
    const s = await setup();
    const inputs = await proposals(s);
    const stage = value(await runTool(s.ctx, 'propose_stage', inputs.propose_stage)) as { proposalId: string };
    const fourC = value(await runTool(s.ctx, 'propose_4c_scores', inputs.propose_4c_scores)) as { proposalId: string };
    value(await rejectProposal(s.deps, ruth, { companyId: CO, proposalId: stage.proposalId, note: 'Not before the budget call.' }));

    const listed = value(await runTool(s.ctx, 'list_proposals', {})) as Listed;
    expect(listed.nextCursor).toBeNull();
    expect(listed.items).toEqual(expect.arrayContaining([
      {
        proposalId: stage.proposalId, kind: 'stage', status: 'rejected', accountId: s.accountId, partnerId: s.partnerId, marketId: null,
        hypothesisId: null, createdAt: expect.any(String), answeredAt: expect.any(String), expiresAt: expect.any(String),
        answerNote: 'Not before the budget call.',
      },
      expect.objectContaining({ proposalId: fourC.proposalId, kind: 'fourC', status: 'waiting', answeredAt: null, answerNote: null }),
    ]));
    // Nothing of our database's own is in it: no person, client id or file.
    expect(JSON.stringify(listed)).not.toMatch(/u_bern|c_claude|fileId|userId|madeBy/);

    // One by id, and by status.
    const one = value(await runTool(s.ctx, 'list_proposals', { proposalId: stage.proposalId })) as Listed;
    expect(one.items.map((i) => i.answerNote)).toEqual(['Not before the budget call.']);
    const waiting = value(await runTool(s.ctx, 'list_proposals', { status: 'waiting' })) as Listed;
    expect(waiting.items.map((i) => i.proposalId)).toEqual([fourC.proposalId]);
    expect(await runTool(s.ctx, 'list_proposals', { proposalId: 'prp_zzzzzzzzzz' })).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('reads the Partners file only when an answered proposal is in the page, and pages as the other lists', async () => {
    const s = await setup();
    const inputs = await proposals(s);
    const made: string[] = [];
    for (const name of ['propose_stage', 'propose_close', 'propose_signed']) {
      made.push((value(await runTool(s.ctx, name, inputs[name])) as { proposalId: string }).proposalId);
    }
    const read = vi.spyOn(s.deps.partnerBooks, 'read');
    const first = value(await runTool(s.ctx, 'list_proposals', { limit: 2 })) as Listed;
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = value(await runTool(s.ctx, 'list_proposals', { limit: 2, cursor: first.nextCursor })) as Listed;
    expect(second.items).toHaveLength(1);
    expect([...first.items, ...second.items].map((i) => i.proposalId).sort()).toEqual([...made].sort());
    expect(read).not.toHaveBeenCalled();

    value(await rejectProposal(s.deps, ruth, { companyId: CO, proposalId: made[0]! }));
    read.mockClear();
    const all = value(await runTool(s.ctx, 'list_proposals', {})) as Listed;
    expect(read).toHaveBeenCalledTimes(1);
    // Rejected without a note: no note to show.
    expect(all.items.find((i) => i.proposalId === made[0])).toMatchObject({ status: 'rejected', answerNote: null });
  });

  it('a read-level agent sees an empty list; another agent of the person sees none of Claude’s', async () => {
    const s = await setup();
    value(await runTool(s.ctx, 'propose_stage', (await proposals(s)).propose_stage));
    const reader = await agentContext(s.deps, { userId: 'u_bern', displayName: 'Ruth', agentName: 'n8n', level: 'read', via: { kind: 'key', keyId: 'k_n8n' } });
    expect(value(await runTool(reader, 'list_proposals', {}))).toEqual({ items: [], nextCursor: null });
  });
});

describe('this_week', () => {
  it('this_week answers proposalsWaiting, all agents together', async () => {
    const s = await setup();
    expect(value(await runTool(s.ctx, 'this_week', {}))).toMatchObject({ proposalsWaiting: 0 });
    const inputs = await proposals(s);
    value(await runTool(s.ctx, 'propose_stage', inputs.propose_stage));
    s.deps.proposals.addKey('u_bern', 'k_n8n', 'n8n');
    const key = await agentContext(s.deps, { userId: 'u_bern', displayName: 'Ruth', agentName: 'n8n', level: 'propose', via: { kind: 'key', keyId: 'k_n8n' } });
    value(await runTool(key, 'propose_close', inputs.propose_close));
    // A read-level agent sees the count too: it is the person's, not the agent's.
    const reader = await agentContext(s.deps, { userId: 'u_bern', displayName: 'Ruth', agentName: 'n8n', level: 'read', via: { kind: 'key', keyId: 'k_n8n' } });
    expect(value(await runTool(reader, 'this_week', {}))).toMatchObject({ proposalsWaiting: 2 });
  });
});
