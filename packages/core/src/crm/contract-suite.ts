// The CRM contract suite: every adapter and the fake CRM pass it. It imports vitest, so it lives apart from index.ts
// and app code never loads it (`@partner-desk/core/crm-contract`). It speaks only through `CrmAdapter` and `CrmSeeder`,
// and runs a case only where the CRM's traits say it applies (elsewhere the case shows as skipped).
import { describe, expect, it, type TestContext } from 'vitest';
import {
  pipelineOf, type CrmAccountField, type CrmAdapter, type CrmChoice, type CrmCompany, type CrmCursor, type CrmDeal, type CrmFieldPick,
  type CrmSeeder, type CrmSetup, type CrmTotalsQuery,
} from './contract';

const NORTHWIND: CrmCompany = { id: 'company-northwind', name: 'Northwind Traders', website: 'northwind.example' };
const CONTOSO: CrmCompany = { id: 'company-contoso', name: 'Contoso', website: 'contoso.example' };
const PARTNER: CrmCompany = { id: 'company-fabrikam', name: 'Fabrikam', website: 'fabrikam.example' };

/** Where partners are choices: the partner as Desk's choice, the field Desk makes with it, and the account's own. */
const PARTNER_CHOICE: CrmChoice = { value: PARTNER.id, label: PARTNER.name, hidden: false };
const MAKE: CrmFieldPick = { make: 'Partner', choices: [PARTNER_CHOICE] };
const ACME: CrmChoice = { value: 'x1', label: 'Acme', hidden: false };
const OLD: CrmChoice = { value: 'x2', label: 'Old', hidden: true };
const THEIR_FIELD: CrmAccountField = { name: 'partner', label: 'Partner', type: 'select', choices: [ACME, OLD] };

type Make = () => Promise<{ crm: CrmAdapter; seed: CrmSeeder }>;

const cursorOf = (deal: CrmDeal): CrmCursor => ({ updatedAt: deal.updatedAt, id: deal.id });

const must = <T>(out: { ok: true; value: T } | { ok: false; error: string; message: string }): T => {
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out.value;
};

/** Runs on only where the case applies to this CRM; elsewhere it is skipped, saying why. */
function onlyIf(ctx: TestContext, applies: boolean, why: string): void {
  if (!applies) ctx.skip(why);
}

/** What a setup needs besides: the field to make, where partners are choices (a CRM without choices ignores it). */
const fieldFor = (crm: CrmAdapter): { field?: CrmFieldPick } => (crm.traits.partners === 'choices' ? { field: MAKE } : {});

/** The account's own field, for a CRM whose partners are choices. */
async function theirField(seed: CrmSeeder, field: CrmAccountField): Promise<void> {
  if (seed.accountField === undefined) throw new Error('A CRM whose partners are choices seeds the account’s own field (CrmSeeder.accountField).');
  await seed.accountField(field);
}

/** The CRM's first two open stages, by position: the stages the suite's deals are at. */
function openStages(setup: CrmSetup): [string, string] {
  const open = setup.stages.filter((stage) => stage.outcome === undefined || stage.outcome === 'open').sort((a, b) => a.position - b.position);
  if (open.length < 2) throw new Error('The CRM contract suite needs two open stages at least.');
  return [open[0]!.value, open[1]!.value];
}

interface Ready {
  crm: CrmAdapter;
  seed: CrmSeeder;
  /** The first two open stages. */
  first: string;
  second: string;
  /** A deal with Northwind, at the first open stage, naming the partner. */
  aDeal: (id: string, updatedAt: string, over?: Partial<CrmDeal>) => CrmDeal;
}

/** A fresh CRM from `make`, its stages read, and the partner the suite's deals name seeded. */
async function ready(make: Make): Promise<Ready> {
  const { crm, seed } = await make();
  const [first, second] = openStages(must(await crm.inspect()));
  await seed.partner({ id: PARTNER.id, name: PARTNER.name });
  const aDeal = (id: string, updatedAt: string, over: Partial<CrmDeal> = {}): CrmDeal => ({
    id, name: `Deal ${id}`, company: NORTHWIND, partnerCompanyIds: [PARTNER.id], stage: first, stageChangedAt: null,
    amount: { value: 1000, currency: 'EUR' }, closeDate: null, ownerName: 'Ruth Meyer', updatedAt, deletedAt: null, ...over,
  });
  return { crm, seed, first, second, aDeal };
}

/** Pages through every changed deal from `cursor` and gives them in the order they came. */
async function readAll(crm: CrmAdapter, cursor: CrmCursor | null, limit: number, options?: { partnersOnly?: boolean }): Promise<CrmDeal[]> {
  const deals: CrmDeal[] = [];
  let next = cursor;
  for (let page = 0; page < 20; page += 1) {
    const out = await crm.changedSince(next, limit, undefined, options);
    if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
    expect(out.value.deals.length).toBeLessThanOrEqual(limit);
    deals.push(...out.value.deals);
    next = out.value.next;
    if (next === null) return deals;
  }
  throw new Error('changedSince never said that nothing is left');
}

async function partnerDeals(crm: CrmAdapter): Promise<string[]> {
  return must(await crm.partnerDealIds()).slice().sort();
}

/**
 * Runs the contract against a fresh CRM from `make`: no deals, no partner link (and where partners are choices, no
 * field of the account's own until a case seeds one), Lost only where a stage's outcome says lost.
 */
export function runCrmContract(
  name: string, make: Make,
  /**
   * `writes`: also run the five writes' cases. `totals`: also run the totals' cases. Each off by default, until an
   * adapter has them.
   */
  options: { writes?: boolean; totals?: boolean } = {},
): void {
  describe(`CRM contract: ${name}`, () => {
    it('gives its version, and where its account opens when it says', async () => {
      const { crm } = await make();
      const out = await crm.check();
      expect(out).toMatchObject({ ok: true, value: { version: expect.any(String) } });
      if (out.ok && out.value.home !== undefined) expect(out.value.home).toMatch(/^https:\/\/\S+$/);
    });

    it('adds the partner link on setup, and Lost only when asked, keeping the stages there are', async () => {
      const { crm } = await make();
      const before = must(await crm.inspect());
      expect(before).toMatchObject({ partnerLink: 'missing', mayChangeModel: null });
      expect(before.stages.length).toBeGreaterThan(0);
      expect(before.lostStage).toBe(before.stages.some((stage) => stage.outcome === 'lost'));

      const field = fieldFor(crm);
      const linked = await crm.setUp({ partnerLink: true, lostStage: false, ...field });
      expect(linked).toMatchObject({ ok: true, value: { partnerLink: 'present', lostStage: before.lostStage, mayChangeModel: true } });
      const afterLink = await crm.inspect();
      expect(afterLink).toMatchObject({ ok: true, value: { partnerLink: 'present', lostStage: before.lostStage, stages: before.stages } });

      const lost = must(await crm.setUp({ partnerLink: true, lostStage: true, ...field }));
      expect(lost).toMatchObject({ partnerLink: 'present', lostStage: true });
      const stages = lost.stages;
      expect(stages.slice(0, before.stages.length).map(({ value, label }) => ({ value, label })))
        .toEqual(before.stages.map(({ value, label }) => ({ value, label })));
      // A CRM with Lost from the start gets none added.
      expect(stages.slice(before.stages.length)).toEqual(before.lostStage ? [] : [expect.objectContaining({ value: 'LOST', label: 'Lost' })]);
      expect(await crm.inspect()).toEqual({ ok: true, value: lost });
    });

    it('changes nothing on a second setup', async () => {
      const { crm } = await make();
      const first = await crm.setUp({ partnerLink: true, lostStage: true, ...fieldFor(crm) });
      expect(first.ok).toBe(true);
      const again = await crm.setUp({ partnerLink: true, lostStage: true, ...fieldFor(crm) });
      expect(again).toEqual(first);
      expect(await crm.inspect()).toEqual(first);
    });

    it('gives every stage with its pipeline and outcome, the pipelines in order', async (ctx) => {
      const { crm } = await make();
      const setup = must(await crm.inspect());
      onlyIf(ctx, setup.pipelines !== undefined, 'for a CRM with pipelines');
      const pipelines = setup.pipelines!;
      const ids = pipelines.map((pipeline) => pipeline.id);
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids).size).toBe(ids.length);
      const positions = pipelines.map((pipeline) => pipeline.position);
      expect(positions).toEqual(positions.slice().sort((a, b) => a - b));
      expect(new Set(positions).size).toBe(positions.length);
      // The CRM's own pipeline, where it names one: at most one.
      expect(pipelines.filter((pipeline) => pipeline.isDefault === true).length).toBeLessThanOrEqual(1);

      for (const stage of setup.stages) {
        expect(ids).toContain(stage.pipelineId);
        expect(pipelineOf(stage.value)).toBe(stage.pipelineId);
        expect(['open', 'won', 'lost']).toContain(stage.outcome);
      }
      for (const id of ids) expect(setup.stages.some((stage) => stage.pipelineId === id)).toBe(true);
      // In pipeline order, then each pipeline's own: one pipeline's stages after the other's.
      const byPosition = setup.stages.slice().sort((a, b) => a.position - b.position);
      const order = byPosition.map((stage) => ids.indexOf(stage.pipelineId!));
      expect(order).toEqual(order.slice().sort((a, b) => a - b));
      expect(new Set(setup.stages.map((stage) => stage.value)).size).toBe(setup.stages.length);
    });

    it('makes the field with the label given, and uses the account’s own dropdown when asked', async (ctx) => {
      const { crm } = await make();
      onlyIf(ctx, crm.traits.partners === 'choices', 'for a CRM whose partners are choices');
      const before = must(await crm.inspect());
      expect(before.partnerLink).toBe('missing');
      expect(before.partnerField).toBeUndefined();
      // The link needs a field to name, and a dropdown can't be made empty.
      expect(await crm.setUp({ partnerLink: true, lostStage: false })).toMatchObject({ ok: false, error: 'invalid' });
      expect(await crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Desk partner', choices: [] } })).toMatchObject({ ok: false, error: 'invalid' });
      const wanted = { partnerLink: true, lostStage: false, field: { make: 'Desk partner', choices: [PARTNER_CHOICE] } };
      const made = must(await crm.setUp(wanted));
      expect(made).toMatchObject({ partnerLink: 'present', partnerField: { name: expect.any(String), label: 'Desk partner', ours: true } });
      expect(await crm.choices!.list()).toEqual({ ok: true, value: [PARTNER_CHOICE] });
      expect(await crm.setUp(wanted)).toEqual({ ok: true, value: made });

      const theirs = await make();
      await theirField(theirs.seed, THEIR_FIELD);
      // Another dropdown of the account's, one inspect doesn't name: never the field Desk uses (Ruling 34).
      await theirField(theirs.seed, { name: 'deal_source', label: 'Source', type: 'select', choices: [ACME] });
      const found = must(await theirs.crm.inspect());
      expect(found).toMatchObject({ partnerLink: 'theirs', partnerField: { name: 'partner', label: 'Partner', ours: false } });
      expect(await theirs.crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'deal_source' } })).toMatchObject({ ok: false, error: 'invalid' });
      expect(await theirs.crm.inspect()).toMatchObject({ ok: true, value: { partnerLink: 'theirs', partnerField: found.partnerField } });
      // Its label is taken (trimmed, any case): a new field needs another.
      expect(await theirs.crm.setUp({ partnerLink: true, lostStage: false, field: { make: ' partner ', choices: [PARTNER_CHOICE] } }))
        .toMatchObject({ ok: false, error: 'conflict' });
      const used = must(await theirs.crm.setUp({ partnerLink: true, lostStage: false, field: { use: found.partnerField!.name } }));
      expect(used).toMatchObject({ partnerLink: 'present', partnerField: { name: 'partner', label: 'Partner', ours: false } });
      expect(await theirs.crm.inspect()).toEqual({ ok: true, value: used });
      expect(await theirs.crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD] });

      const text = await make();
      await theirField(text.seed, { name: 'partner_note', label: 'Partner', type: 'text' });
      expect(must(await text.crm.inspect())).toMatchObject({ partnerLink: 'wrong_type', partnerField: { name: 'partner_note', label: 'Partner', ours: false } });
      expect(await text.crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner_note' } })).toMatchObject({ ok: false, error: 'invalid' });
    });

    it('lists and puts choices, keeping the account’s own in place', async (ctx) => {
      const { crm, seed } = await make();
      onlyIf(ctx, crm.traits.partners === 'choices', 'for a CRM whose partners are choices');
      await theirField(seed, THEIR_FIELD);
      const northwind: CrmChoice = { value: 'a_k3m9x2', label: 'Northwind', hidden: false };
      // Before the field is set up, there is none to list or put.
      expect(await crm.choices!.list()).toMatchObject({ ok: false, error: 'not_found' });
      expect(await crm.choices!.put([northwind])).toMatchObject({ ok: false, error: 'not_found' });
      must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } }));
      expect(await crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD] });

      expect(await crm.choices!.put([northwind, ACME])).toEqual({ ok: true, value: { choices: [ACME, OLD, northwind], wrote: true } });
      const renamed = { ...northwind, label: 'Northwind Traders', hidden: true };
      const litware: CrmChoice = { value: 'a_p7q2w5', label: 'Litware', hidden: false };
      expect(await crm.choices!.put([litware, renamed])).toEqual({ ok: true, value: { choices: [ACME, OLD, renamed, litware], wrote: true } });
      expect(await crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD, renamed, litware] });
      // Nothing differs: nothing written, and it says so.
      expect(await crm.choices!.put([renamed, litware])).toEqual({ ok: true, value: { choices: [ACME, OLD, renamed, litware], wrote: false } });
      // Only a choice's hidden flag: written (Ruling 35).
      expect(await crm.choices!.put([{ ...litware, hidden: true }])).toEqual({ ok: true, value: { choices: [ACME, OLD, renamed, { ...litware, hidden: true }], wrote: true } });
    });

    it('keeps choice labels unique, trimmed and in any case: a new choice with a label there is left out, a rename onto one keeps its old label', async (ctx) => {
      const { crm, seed } = await make();
      onlyIf(ctx, crm.traits.partners === 'choices', 'for a CRM whose partners are choices');
      await theirField(seed, THEIR_FIELD);
      must(await crm.setUp({ partnerLink: true, lostStage: false, field: { use: 'partner' } }));
      // The same text, another case, spaces around it: taken, a hidden choice's too (Ruling 32).
      const litware: CrmChoice = { value: 'a_4', label: 'Litware', hidden: false };
      expect(await crm.choices!.put([
        { value: 'a_1', label: 'Acme', hidden: false }, { value: 'a_2', label: ' old', hidden: false }, { value: 'a_3', label: 'ACME ', hidden: false }, litware,
      ])).toEqual({ ok: true, value: { choices: [ACME, OLD, litware], wrote: true } });
      expect(await crm.choices!.put([{ ...litware, label: 'OLD', hidden: true }])).toEqual({ ok: true, value: { choices: [ACME, OLD, { ...litware, hidden: true }], wrote: true } });
      expect(await crm.choices!.list()).toEqual({ ok: true, value: [ACME, OLD, { ...litware, hidden: true }] });

      const other = await make();
      must(await other.crm.setUp({ partnerLink: true, lostStage: false, field: { make: 'Partner', choices: [PARTNER_CHOICE, { value: 'a_2', label: ` ${PARTNER.name.toUpperCase()}`, hidden: true }] } }));
      expect(await other.crm.choices!.list()).toEqual({ ok: true, value: [PARTNER_CHOICE] });
    });

    it('pages every changed deal once, in order, when three share one time at a page edge', async () => {
      const { crm, seed, aDeal } = await ready(make);
      const shared = '2026-11-02T09:00:00.000Z';
      // Seeded out of order, so the order comes from the CRM.
      const deals = [
        aDeal('deal-e', '2026-11-03T09:00:00.000Z', { partnerCompanyIds: [] }),
        aDeal('deal-c', shared), aDeal('deal-a', '2026-11-01T09:00:00.000Z'), aDeal('deal-d', shared), aDeal('deal-b', shared),
      ];
      for (const deal of deals) await seed.putDeal(deal);

      const read = await readAll(crm, null, 2);
      expect(read.map((deal) => deal.id)).toEqual(['deal-a', 'deal-b', 'deal-c', 'deal-d', 'deal-e']);
      expect(read.find((deal) => deal.id === 'deal-c')).toEqual(deals[1]);

      const fromMiddle = await readAll(crm, { updatedAt: shared, id: 'deal-b' }, 2);
      expect(fromMiddle.map((deal) => deal.id)).toEqual(['deal-c', 'deal-d', 'deal-e']);
      expect(await crm.changedSince(cursorOf(read.at(-1)!), 2)).toEqual({ ok: true, value: { deals: [], next: null } });
      expect(await crm.changedSince(null, 10)).toMatchObject({ ok: true, value: { next: null } });
    });

    it('gives a changed deal back after the cursor, with its new values', async () => {
      const { crm, seed, aDeal, second } = await ready(make);
      await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
      const [first] = await readAll(crm, null, 10);
      await seed.update('deal-a', { stage: second, name: 'Warehouse rollout' });
      const [changed, ...rest] = await readAll(crm, cursorOf(first!), 10);
      expect(rest).toEqual([]);
      expect(changed).toMatchObject({ id: 'deal-a', stage: second, name: 'Warehouse rollout', deletedAt: null });
      expect(Date.parse(changed!.updatedAt)).toBeGreaterThan(Date.parse(first!.updatedAt));
    });

    it('gives a deal moved to the trash back with the time it was deleted', async (ctx) => {
      const { crm, seed, aDeal } = await ready(make);
      onlyIf(ctx, crm.traits.trashInChanges, 'for a CRM that gives its trash in its changes');
      await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
      const read = await readAll(crm, null, 10);
      await seed.remove('deal-a', 'trash');
      const after = await readAll(crm, cursorOf(read.at(-1)!), 10);
      expect(after).toEqual([expect.objectContaining({ id: 'deal-a', deletedAt: expect.any(String) })]);
    });

    it('keeps a deal moved to the trash out of its changes, its partner deals and deal(id)', async (ctx) => {
      const { crm, seed, aDeal } = await ready(make);
      onlyIf(ctx, !crm.traits.trashInChanges, 'for a CRM that keeps its trash out of its changes');
      await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
      const read = await readAll(crm, null, 10);
      await seed.remove('deal-a', 'trash');
      expect(await readAll(crm, cursorOf(read.at(-1)!), 10)).toEqual([]);
      expect((await readAll(crm, null, 10)).map((deal) => deal.id)).toEqual(['deal-b']);
      expect(await partnerDeals(crm)).toEqual(['deal-b']);
      expect(await crm.deal('deal-a')).toEqual({ ok: true, value: null });
    });

    it('gives only the deals that name a partner, none in the trash, when asked for partner deals only, from a cursor too', async () => {
      const { crm, seed, aDeal } = await ready(make);
      await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-alone', '2026-11-01T10:00:00.000Z', { partnerCompanyIds: [] }));
      await seed.putDeal(aDeal('deal-b', '2026-11-01T11:00:00.000Z'));
      await seed.putDeal(aDeal('deal-c', '2026-11-01T12:00:00.000Z'));
      await seed.putDeal(aDeal('deal-d', '2026-11-01T13:00:00.000Z', { partnerCompanyIds: [] }));
      await seed.remove('deal-c', 'trash');
      const read = await readAll(crm, null, 1, { partnersOnly: true });
      expect(read.map((deal) => deal.id)).toEqual(['deal-a', 'deal-b']);
      expect((await readAll(crm, cursorOf(read[0]!), 10, { partnersOnly: true })).map((deal) => deal.id)).toEqual(['deal-b']);
      // Without it, every change: the deals with no partner too, and the trash where the CRM gives it.
      expect((await readAll(crm, null, 10)).map((deal) => deal.id))
        .toEqual(['deal-a', 'deal-alone', 'deal-b', 'deal-d', ...(crm.traits.trashInChanges ? ['deal-c'] : [])]);
    });

    it('says where it is caught up when a walk through the partner deals ends, so a deal changed from then on comes next (Ruling 31)', async () => {
      const { crm, seed, aDeal } = await ready(make);
      // Set up, as a connection is before its first walk.
      must(await crm.setUp({ partnerLink: true, lostStage: false, ...fieldFor(crm) }));
      // Old deals that name no partner: a walk through the partner deals finds none of them.
      await seed.putDeal(aDeal('deal-old-a', '2026-11-01T09:00:00.000Z', { partnerCompanyIds: [] }));
      await seed.putDeal(aDeal('deal-old-b', '2026-11-01T10:00:00.000Z', { partnerCompanyIds: [] }));
      const walk = must(await crm.changedSince(null, 10, undefined, { partnersOnly: true }));
      expect(walk).toMatchObject({ deals: [], next: null, caughtUp: { updatedAt: expect.any(String), id: expect.any(String) } });
      const caughtUp = walk.caughtUp!;
      // Never before the deals it walked past.
      expect(Date.parse(caughtUp.updatedAt)).toBeGreaterThanOrEqual(Date.parse('2026-11-01T10:00:00.000Z'));
      // A deal changed at the caught-up time comes from it, and none changed before it.
      await seed.putDeal(aDeal('deal-later', caughtUp.updatedAt));
      const after = await readAll(crm, caughtUp, 10);
      expect(after.map((deal) => deal.id)).toContain('deal-later');
      expect(after.every((deal) => Date.parse(deal.updatedAt) >= Date.parse(caughtUp.updatedAt))).toBe(true);
      expect(after.map((deal) => deal.id)).not.toContain('deal-old-a');

      // Only a walk's last page says it: not a walk's page with more, nor a read of every change.
      await seed.putDeal(aDeal('deal-p', '2026-11-01T11:00:00.000Z'));
      const first = must(await crm.changedSince(null, 1, undefined, { partnersOnly: true }));
      expect(first.next).not.toBeNull();
      expect(first.caughtUp).toBeUndefined();
      expect(must(await crm.changedSince(null, 10)).caughtUp).toBeUndefined();
    });

    it('reads one deal by its id, as seeded; none for an id it doesn’t have, and none in the trash', async () => {
      const { crm, seed, aDeal, second } = await ready(make);
      const deal = aDeal('deal-a', '2026-11-01T09:00:00.000Z', { stage: second, closeDate: '2026-12-15' });
      await seed.putDeal(deal);
      await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
      expect(await crm.deal('deal-a')).toEqual({ ok: true, value: deal });
      expect(await crm.deal('deal-unknown')).toEqual({ ok: true, value: null });
      await seed.remove('deal-b', 'trash');
      expect(await crm.deal('deal-b')).toEqual({ ok: true, value: null });
      await seed.update('deal-a', { name: 'Warehouse rollout' });
      expect(await crm.deal('deal-a')).toMatchObject({ ok: true, value: { id: 'deal-a', name: 'Warehouse rollout', stage: second } });
    });

    it('lists only the deals that name a partner, none in the trash and none destroyed', async () => {
      const { crm, seed, aDeal } = await ready(make);
      await seed.putDeal(aDeal('deal-partner', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-alone', '2026-11-01T09:00:00.000Z', { partnerCompanyIds: [] }));
      await seed.putDeal(aDeal('deal-trashed', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-destroyed', '2026-11-01T09:00:00.000Z'));
      expect(await partnerDeals(crm)).toEqual(['deal-destroyed', 'deal-partner', 'deal-trashed']);

      await seed.remove('deal-trashed', 'trash');
      await seed.remove('deal-destroyed', 'destroy');
      expect(await partnerDeals(crm)).toEqual(['deal-partner']);
      expect((await readAll(crm, null, 10)).map((deal) => deal.id)).not.toContain('deal-destroyed');
    });

    it('finds companies by their domain, whatever the address looks like', async () => {
      const { crm, seed } = await make();
      await seed.company(NORTHWIND);
      await seed.company(CONTOSO);
      const found = await crm.findCompanies({ website: 'https://www.northwind.example/about', name: '' });
      if (!found.ok) throw new Error(found.message);
      expect(found.value).toEqual([NORTHWIND]);
    });

    it('searches companies by name: every word, in any case and order, at most 20, by name', async () => {
      const { crm, seed } = await make();
      for (const company of [NORTHWIND, CONTOSO, PARTNER, { id: 'company-nwp', name: 'Northwind Partners Ltd', website: '' }]) await seed.company(company);
      const names = async (query: string) => {
        const out = await crm.searchCompanies(query);
        if (!out.ok) throw new Error(out.message);
        return out.value.map((company) => company.name);
      };
      expect(await names('north')).toEqual(['Northwind Partners Ltd', 'Northwind Traders']);
      expect(await names('TRADERS north')).toEqual(['Northwind Traders']);
      expect(await names('  contoso! ')).toEqual(['Contoso']);
      expect(await names('litware')).toEqual([]);
      expect(await names('"%_')).toEqual([]);
      const found = await crm.searchCompanies('fabrikam');
      expect(found).toEqual({ ok: true, value: [PARTNER] });
      for (let i = 10; i < 35; i += 1) await seed.company({ id: `company-acme-${i}`, name: `Acme ${i}`, website: '' });
      expect(await names('acme')).toHaveLength(20);
    });

    it('links each deal to the CRM', async () => {
      const { crm } = await make();
      expect(crm.dealUrl('deal-a')).toMatch(/^https?:\/\/.+deal-a/);
    });

    if (options.writes) runWrites(make);
    if (options.totals) runTotals(make);
  });
}

/**
 * The stages the totals' cases count: a won one (one whose outcome says won, else the last), the first two open ones
 * besides it, and a third open one matched to neither.
 */
function totalsStages(setup: CrmSetup): { won: string; open: [string, string]; unmatched: string } {
  const byPosition = setup.stages.slice().sort((a, b) => a.position - b.position);
  const won = (byPosition.find((stage) => stage.outcome === 'won') ?? byPosition.at(-1))?.value;
  const open = byPosition.filter((stage) => stage.value !== won && (stage.outcome === undefined || stage.outcome === 'open')).map((stage) => stage.value);
  if (won === undefined || open.length < 3) throw new Error('The CRM contract suite’s totals need a won stage and three open stages besides it.');
  return { won, open: [open[0]!, open[1]!], unmatched: open[2]! };
}

/** Today, for the totals' cases, and the three ranges they ask for: two quarters and the year, which holds both. */
const TODAY = '2026-11-30';
const RANGES: CrmTotalsQuery['ranges'] = [
  { key: 'last-quarter', from: '2026-07-01', to: '2026-09-30' },
  { key: 'this-quarter', from: '2026-10-01', to: '2026-12-31' },
  { key: 'this-year', from: '2026-01-01', to: '2026-12-31' },
];
const NONE = { deals: 0, value: 0, otherCurrency: 0 };

/**
 * A fresh CRM from `make` with the suite's partner, the totals' stages (`first` and `second` the open ones), and the
 * query of them, in euros.
 */
async function readyForTotals(make: Make): Promise<Ready & { query: CrmTotalsQuery; won: string; unmatched: string }> {
  const r = await ready(make);
  const { won, open: [first, second], unmatched } = totalsStages(must(await r.crm.inspect()));
  const query = { wonStages: [won], openStages: [first, second], ranges: RANGES, today: TODAY, currency: 'EUR' };
  return { ...r, first, second, won, unmatched, query };
}

/** The totals' cases. */
function runTotals(make: Make): void {
  it('adds up won deals per range and open deals, in the currency asked', async () => {
    const { crm, seed, aDeal, query, won, first, second, unmatched } = await readyForTotals(make);
    const at = '2026-11-01T09:00:00.000Z';
    const euros = (value: number) => ({ amount: { value, currency: 'EUR' } });
    for (const deal of [
      // Two won last quarter, on its first and last day; one with no partner: the totals are of every deal.
      aDeal('won-a1', at, { stage: won, closeDate: '2026-07-01', ...euros(1000) }),
      aDeal('won-a2', at, { stage: won, closeDate: '2026-09-30', partnerCompanyIds: [], ...euros(2500) }),
      // One won this quarter, today.
      aDeal('won-b', at, { stage: won, closeDate: TODAY, ...euros(4000) }),
      // Won before both quarters: in the year only.
      aDeal('won-before', at, { stage: won, closeDate: '2026-06-30', ...euros(500) }),
      // Won with no close date, and with one after today: in no range, undated.
      aDeal('won-undated', at, { stage: won, closeDate: null, ...euros(700) }),
      aDeal('won-later', at, { stage: won, closeDate: '2026-12-01', ...euros(800) }),
      // Open, whatever their close date; one in dollars counts in the number, not the value.
      aDeal('open-1', at, { stage: first, closeDate: '2026-08-01', ...euros(1000) }),
      aDeal('open-2', at, { stage: second, partnerCompanyIds: [], ...euros(3000) }),
      aDeal('open-usd', at, { stage: first, amount: { value: 2000, currency: 'USD' } }),
      // A stage matched to neither: counted nowhere.
      aDeal('unmatched', at, { stage: unmatched, closeDate: '2026-08-01', ...euros(9000) }),
    ]) await seed.putDeal(deal);

    const totals = must(await crm.totals(query));
    expect(totals).toEqual({
      won: {
        'last-quarter': { deals: 2, value: 3500, otherCurrency: 0 },
        'this-quarter': { deals: 1, value: 4000, otherCurrency: 0 },
        'this-year': { deals: 4, value: 8000, otherCurrency: 0 },
      },
      open: { deals: 3, value: 4000, otherCurrency: 1 },
      undated: 2,
    });
    // The currency in any case.
    expect(await crm.totals({ ...query, currency: 'eur' })).toEqual({ ok: true, value: totals });
    // In dollars, the euros are another currency.
    expect(must(await crm.totals({ ...query, currency: 'USD' })).open).toEqual({ deals: 3, value: 2000, otherCurrency: 2 });
  });

  it('never counts a deal in the trash', async () => {
    const { crm, seed, aDeal, query, won, first } = await readyForTotals(make);
    const at = '2026-11-01T09:00:00.000Z';
    await seed.putDeal(aDeal('won-kept', at, { stage: won, closeDate: '2026-08-15' }));
    await seed.putDeal(aDeal('won-trashed', at, { stage: won, closeDate: '2026-08-15' }));
    await seed.putDeal(aDeal('undated-trashed', at, { stage: won, closeDate: null }));
    await seed.putDeal(aDeal('open-trashed', at, { stage: first }));
    for (const id of ['won-trashed', 'undated-trashed', 'open-trashed']) await seed.remove(id, 'trash');

    expect(must(await crm.totals(query))).toEqual({
      won: { 'last-quarter': { deals: 1, value: 1000, otherCurrency: 0 }, 'this-quarter': NONE, 'this-year': { deals: 1, value: 1000, otherCurrency: 0 } },
      open: NONE,
      undated: 0,
    });
  });

  it('counts a won deal with no amount in the number only', async () => {
    const { crm, seed, aDeal, query, won, first } = await readyForTotals(make);
    const at = '2026-11-01T09:00:00.000Z';
    await seed.putDeal(aDeal('won-bare', at, { stage: won, closeDate: '2026-10-15', amount: null }));
    await seed.putDeal(aDeal('won-priced', at, { stage: won, closeDate: '2026-10-20' }));
    await seed.putDeal(aDeal('open-bare', at, { stage: first, amount: null }));

    expect(must(await crm.totals(query))).toEqual({
      won: { 'last-quarter': NONE, 'this-quarter': { deals: 2, value: 1000, otherCurrency: 0 }, 'this-year': { deals: 2, value: 1000, otherCurrency: 0 } },
      open: { deals: 1, value: 0, otherCurrency: 0 },
      undated: 0,
    });
  });
}

/** The five writes' cases. */
function runWrites(make: Make): void {
  it('creates a company, which is then found by its domain; a second with the same website is a conflict', async (ctx) => {
    const { crm } = await make();
    onlyIf(ctx, crm.traits.uniqueWebsites, 'for a CRM whose websites are unique');
    const made = must(await crm.createCompany({ name: 'Litware', website: 'litware.example' }));
    expect(made).toMatchObject({ name: 'Litware', website: 'litware.example' });
    expect(must(await crm.findCompanies({ website: 'https://www.litware.example/', name: '' }))).toEqual([made]);
    expect(await crm.createCompany({ name: 'Litware Two', website: 'litware.example' })).toMatchObject({ ok: false, error: 'conflict' });
    expect(must(await crm.createCompany({ name: 'No site', website: '' })).website).toBe('');
  });

  it('creates a company, which is then found by its domain; a second with the same website is made too', async (ctx) => {
    const { crm } = await make();
    onlyIf(ctx, !crm.traits.uniqueWebsites, 'for a CRM whose websites needn’t be unique');
    const made = must(await crm.createCompany({ name: 'Litware', website: 'litware.example' }));
    expect(made).toMatchObject({ name: 'Litware', website: 'litware.example' });
    expect(must(await crm.findCompanies({ website: 'https://www.litware.example/', name: '' }))).toEqual([made]);
    const second = must(await crm.createCompany({ name: 'Litware Two', website: 'litware.example' }));
    expect(second).toMatchObject({ name: 'Litware Two', website: 'litware.example' });
    expect(second.id).not.toBe(made.id);
    const both = must(await crm.findCompanies({ website: 'litware.example', name: '' }));
    expect(both.map((company) => company.id).sort()).toEqual([made.id, second.id].sort());
    expect(must(await crm.createCompany({ name: 'No site', website: '' })).website).toBe('');
  });

  it('creates a deal, which is read back with its partner, stage and amount and comes from changedSince', async () => {
    const { crm, seed, aDeal, first, second } = await ready(make);
    await seed.company(NORTHWIND);
    await seed.putDeal(aDeal('deal-old', '2026-11-01T09:00:00.000Z'));
    const last = cursorOf((await readAll(crm, null, 10)).at(-1)!);
    const made = must(await crm.createDeal({
      name: 'Warehouse rollout', companyId: NORTHWIND.id, partnerCompanyId: PARTNER.id, stage: second, amount: { value: 5000, currency: 'EUR' },
    }));
    expect(made).toMatchObject({
      name: 'Warehouse rollout', company: NORTHWIND, partnerCompanyIds: [PARTNER.id], stage: second, amount: { value: 5000, currency: 'EUR' }, deletedAt: null,
    });
    expect(must(await crm.deal(made.id))).toEqual(made);
    const after = await readAll(crm, last, 10);
    expect(after.map((deal) => deal.id)).toEqual([made.id]);
    const bare = must(await crm.createDeal({ name: 'Bare', companyId: null, partnerCompanyId: PARTNER.id, stage: first, amount: null }));
    expect(bare).toMatchObject({ company: null, amount: null });
  });

  it('creates a deal in a currency it takes, and refuses one it doesn’t, where it says which (Ruling 33)', async (ctx) => {
    const { crm, seed, aDeal, first } = await ready(make);
    onlyIf(ctx, crm.takes !== undefined, 'for a CRM that says which currencies a deal may be in');
    await seed.company(NORTHWIND);
    await seed.putDeal(aDeal('deal-old', '2026-11-01T09:00:00.000Z'));
    for (const currency of ['EUR', 'XTS']) {
      const input = { name: `Rollout ${currency}`, companyId: NORTHWIND.id, partnerCompanyId: PARTNER.id, stage: first, amount: { value: 5000, currency } };
      if (must(await crm.takes!(currency))) expect(must(await crm.createDeal(input)).amount).toEqual({ value: 5000, currency });
      else expect(await crm.createDeal(input)).toMatchObject({ ok: false, error: 'invalid', currency });
    }
    // The suite's deals are in euros.
    expect(must(await crm.takes!('EUR'))).toBe(true);
  });

  it('clears and sets a deal’s partner; a deal that isn’t there is not found', async () => {
    const { crm, seed, aDeal } = await ready(make);
    await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const first = must(await crm.deal('deal-a'))!;
    const cleared = must(await crm.setPartner('deal-a', null));
    expect(cleared.partnerCompanyIds).toEqual([]);
    expect(Date.parse(cleared.updatedAt)).toBeGreaterThan(Date.parse(first.updatedAt));
    expect(must(await crm.partnerDealIds())).toEqual([]);
    expect((await readAll(crm, cursorOf(first), 10)).map((deal) => deal.id)).toEqual(['deal-a']);
    expect(must(await crm.setPartner('deal-a', PARTNER.id)).partnerCompanyIds).toEqual([PARTNER.id]);
    expect(must(await crm.partnerDealIds())).toEqual(['deal-a']);
    await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
    await seed.remove('deal-b', 'trash');
    expect(await crm.setPartner('deal-b', null)).toMatchObject({ ok: false, error: 'not_found' });
    expect(await crm.setPartner('deal-unknown', null)).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('trashes a deal: changedSince gives it with deletedAt, deal(id) gives none, and a second trash is not found', async (ctx) => {
    const { crm, seed, aDeal } = await ready(make);
    onlyIf(ctx, crm.traits.trashInChanges, 'for a CRM that gives its trash in its changes');
    await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const cursor = cursorOf((await readAll(crm, null, 10)).at(-1)!);
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
    expect(await readAll(crm, cursor, 10)).toEqual([expect.objectContaining({ id: 'deal-a', deletedAt: expect.any(String) })]);
    expect(await crm.deal('deal-a')).toEqual({ ok: true, value: null });
    expect(await crm.trashDeal('deal-a')).toMatchObject({ ok: false, error: 'not_found' });
    expect(await crm.trashDeal('deal-unknown')).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('trashes a deal: changedSince, partnerDealIds and deal(id) give it no more, and a second trash changes nothing', async (ctx) => {
    const { crm, seed, aDeal } = await ready(make);
    onlyIf(ctx, !crm.traits.trashInChanges, 'for a CRM that keeps its trash out of its changes');
    await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
    const cursor = cursorOf((await readAll(crm, null, 10)).at(-1)!);
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
    expect(await readAll(crm, cursor, 10)).toEqual([]);
    expect((await readAll(crm, null, 10)).map((deal) => deal.id)).toEqual(['deal-b']);
    expect(await crm.deal('deal-a')).toEqual({ ok: true, value: null });
    expect(await partnerDeals(crm)).toEqual(['deal-b']);
    // In the trash already, or never there: done, or not found where the CRM tells.
    for (const id of ['deal-a', 'deal-unknown']) {
      const again = await crm.trashDeal(id);
      if (again.ok) expect(again.value).toBeNull();
      else expect(again.error).toBe('not_found');
    }
    expect(await partnerDeals(crm)).toEqual(['deal-b']);
  });

  it('lists a company’s deals, the last changed first, with the partner’s name, none in the trash', async () => {
    const { crm, seed, aDeal } = await ready(make);
    await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z', { partnerCompanyIds: [] }));
    await seed.putDeal(aDeal('deal-c', '2026-11-01T11:00:00.000Z'));
    await seed.putDeal(aDeal('deal-d', '2026-11-01T12:00:00.000Z', { company: CONTOSO }));
    await seed.remove('deal-c', 'trash');
    const deals = must(await crm.dealsAt(NORTHWIND.id));
    expect(deals.map((deal) => deal.id)).toEqual(['deal-b', 'deal-a']);
    expect(deals.map((deal) => deal.partnerName)).toEqual(['', 'Fabrikam']);
    expect(must(await crm.dealsAt('company-unknown'))).toEqual([]);
  });

  it('lists 20 of a company’s deals at most: the 20 last changed, the last first', async () => {
    const { crm, seed, aDeal } = await ready(make);
    const ids = Array.from({ length: 25 }, (_, i) => `deal-${String(i).padStart(2, '0')}`);
    // Seeded out of order (7 steps round 25 reach each once), so the order comes from the CRM.
    for (let k = 0; k < ids.length; k += 1) {
      const i = (k * 7) % ids.length;
      await seed.putDeal(aDeal(ids[i]!, `2026-11-01T09:${String(i).padStart(2, '0')}:00.000Z`));
    }
    expect(must(await crm.dealsAt(NORTHWIND.id)).map((deal) => deal.id)).toEqual(ids.slice(5).reverse());
  });

  it('names a deal’s partner by a choice, read back from changedSince and dealsAt with its label', async (ctx) => {
    const { crm, seed, aDeal, first } = await ready(make);
    onlyIf(ctx, crm.traits.partners === 'choices', 'for a CRM whose partners are choices');
    await seed.company(NORTHWIND);
    const other: CrmChoice = { value: 'a_p7q2w5', label: 'Contoso Partners', hidden: false };
    await seed.partner({ id: other.value, name: other.label });
    await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const [read] = await readAll(crm, null, 10);
    expect(read).toMatchObject({ id: 'deal-a', partnerCompanyIds: [PARTNER.id] });

    const input = { name: 'Warehouse rollout', companyId: NORTHWIND.id, partnerCompanyId: other.value, stage: first, amount: null };
    // A value that is no choice of the field is refused.
    expect(await crm.createDeal({ ...input, partnerCompanyId: 'a_unknown' })).toMatchObject({ ok: false, error: 'invalid' });
    const made = must(await crm.createDeal(input));
    expect(made.partnerCompanyIds).toEqual([other.value]);
    expect(await readAll(crm, cursorOf(read!), 10)).toEqual([made]);
    const names = async () => must(await crm.dealsAt(NORTHWIND.id)).map((deal) => [deal.id, deal.partnerName]);
    expect(await names()).toEqual([[made.id, 'Contoso Partners'], ['deal-a', 'Fabrikam']]);

    // Renamed and hidden, the choice still names its deals, by its label now.
    must(await crm.choices!.put([{ value: PARTNER.id, label: 'Fabrikam Group', hidden: true }]));
    expect((await names()).find(([id]) => id === 'deal-a')).toEqual(['deal-a', 'Fabrikam Group']);
    // Cleared, the deal names no partner.
    expect(must(await crm.setPartner(made.id, null)).partnerCompanyIds).toEqual([]);
    expect((await names()).find(([id]) => id === made.id)).toEqual([made.id, '']);
    expect(await partnerDeals(crm)).toEqual(['deal-a']);
  });
}
