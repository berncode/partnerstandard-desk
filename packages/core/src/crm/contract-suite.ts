// The CRM contract suite: every adapter and the fake CRM pass it. It imports vitest, so it lives apart from index.ts
// and app code never loads it (`@partner-desk/core/crm-contract`). It speaks only through `CrmAdapter` and `CrmSeeder`.
import { describe, expect, it } from 'vitest';
import type { CrmAdapter, CrmCompany, CrmCursor, CrmDeal, CrmSeeder } from './contract';

const NORTHWIND: CrmCompany = { id: 'company-northwind', name: 'Northwind Traders', website: 'northwind.example' };
const CONTOSO: CrmCompany = { id: 'company-contoso', name: 'Contoso', website: 'contoso.example' };
const PARTNER: CrmCompany = { id: 'company-fabrikam', name: 'Fabrikam', website: 'fabrikam.example' };

const aDeal = (id: string, updatedAt: string, over: Partial<CrmDeal> = {}): CrmDeal => ({
  id, name: `Deal ${id}`, company: NORTHWIND, partnerCompanyIds: [PARTNER.id], stage: 'NEW', stageChangedAt: null,
  amount: { value: 1000, currency: 'EUR' }, closeDate: null, ownerName: 'Ruth Meyer', updatedAt, deletedAt: null, ...over,
});

const cursorOf = (deal: CrmDeal): CrmCursor => ({ updatedAt: deal.updatedAt, id: deal.id });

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

/** Runs the contract against a fresh CRM from `make`: no deals, no partner link, no Lost stage. */
export function runCrmContract(
  name: string, make: () => Promise<{ crm: CrmAdapter; seed: CrmSeeder }>,
  /** `writes`: also run the five writes' cases. Off by default, until an adapter has them. */
  options: { writes?: boolean } = {},
): void {
  describe(`CRM contract: ${name}`, () => {
    it('gives its version', async () => {
      const { crm } = await make();
      expect(await crm.check()).toMatchObject({ ok: true, value: { version: expect.any(String) } });
    });

    it('adds the partner link on setup, and Lost only when asked, keeping the stages there are', async () => {
      const { crm } = await make();
      const before = await crm.inspect();
      if (!before.ok) throw new Error(before.message);
      expect(before.value).toMatchObject({ partnerLink: 'missing', lostStage: false, mayChangeModel: null });
      expect(before.value.stages.length).toBeGreaterThan(0);

      const linked = await crm.setUp({ partnerLink: true, lostStage: false });
      expect(linked).toMatchObject({ ok: true, value: { partnerLink: 'present', lostStage: false, mayChangeModel: true } });
      const afterLink = await crm.inspect();
      expect(afterLink).toMatchObject({ ok: true, value: { partnerLink: 'present', lostStage: false, stages: before.value.stages } });

      const lost = await crm.setUp({ partnerLink: true, lostStage: true });
      if (!lost.ok) throw new Error(lost.message);
      expect(lost.value).toMatchObject({ partnerLink: 'present', lostStage: true });
      const stages = lost.value.stages;
      expect(stages.slice(0, before.value.stages.length).map(({ value, label }) => ({ value, label })))
        .toEqual(before.value.stages.map(({ value, label }) => ({ value, label })));
      expect(stages.slice(before.value.stages.length)).toEqual([expect.objectContaining({ value: 'LOST', label: 'Lost' })]);
      expect(await crm.inspect()).toEqual(lost);
    });

    it('changes nothing on a second setup', async () => {
      const { crm } = await make();
      const first = await crm.setUp({ partnerLink: true, lostStage: true });
      expect(first.ok).toBe(true);
      const again = await crm.setUp({ partnerLink: true, lostStage: true });
      expect(again).toEqual(first);
      expect(await crm.inspect()).toEqual(first);
    });

    it('pages every changed deal once, in order, when three share one time at a page edge', async () => {
      const { crm, seed } = await make();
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
      const { crm, seed } = await make();
      await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
      const [first] = await readAll(crm, null, 10);
      await seed.update('deal-a', { stage: 'MEETING', name: 'Warehouse rollout' });
      const [changed, ...rest] = await readAll(crm, cursorOf(first!), 10);
      expect(rest).toEqual([]);
      expect(changed).toMatchObject({ id: 'deal-a', stage: 'MEETING', name: 'Warehouse rollout', deletedAt: null });
      expect(Date.parse(changed!.updatedAt)).toBeGreaterThan(Date.parse(first!.updatedAt));
    });

    it('gives a deal moved to the trash back with the time it was deleted', async () => {
      const { crm, seed } = await make();
      await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
      const read = await readAll(crm, null, 10);
      await seed.remove('deal-a', 'trash');
      const after = await readAll(crm, cursorOf(read.at(-1)!), 10);
      expect(after).toEqual([expect.objectContaining({ id: 'deal-a', deletedAt: expect.any(String) })]);
    });

    it('gives only the deals that name a partner, none in the trash, when asked for partner deals only, from a cursor too', async () => {
      const { crm, seed } = await make();
      await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-alone', '2026-11-01T10:00:00.000Z', { partnerCompanyIds: [] }));
      await seed.putDeal(aDeal('deal-b', '2026-11-01T11:00:00.000Z'));
      await seed.putDeal(aDeal('deal-c', '2026-11-01T12:00:00.000Z'));
      await seed.putDeal(aDeal('deal-d', '2026-11-01T13:00:00.000Z', { partnerCompanyIds: [] }));
      await seed.remove('deal-c', 'trash');
      const read = await readAll(crm, null, 1, { partnersOnly: true });
      expect(read.map((deal) => deal.id)).toEqual(['deal-a', 'deal-b']);
      expect((await readAll(crm, cursorOf(read[0]!), 10, { partnersOnly: true })).map((deal) => deal.id)).toEqual(['deal-b']);
      // Without it, every change: the trash and the deals with no partner too.
      expect((await readAll(crm, null, 10)).map((deal) => deal.id)).toEqual(['deal-a', 'deal-alone', 'deal-b', 'deal-d', 'deal-c']);
    });

    it('reads one deal by its id, as seeded; none for an id it doesn’t have, and none in the trash', async () => {
      const { crm, seed } = await make();
      const deal = aDeal('deal-a', '2026-11-01T09:00:00.000Z', { stage: 'MEETING', closeDate: '2026-12-15' });
      await seed.putDeal(deal);
      await seed.putDeal(aDeal('deal-b', '2026-11-01T10:00:00.000Z'));
      expect(await crm.deal('deal-a')).toEqual({ ok: true, value: deal });
      expect(await crm.deal('deal-unknown')).toEqual({ ok: true, value: null });
      await seed.remove('deal-b', 'trash');
      expect(await crm.deal('deal-b')).toEqual({ ok: true, value: null });
      await seed.update('deal-a', { name: 'Warehouse rollout' });
      expect(await crm.deal('deal-a')).toMatchObject({ ok: true, value: { id: 'deal-a', name: 'Warehouse rollout', stage: 'MEETING' } });
    });

    it('lists only the deals that name a partner, none in the trash and none destroyed', async () => {
      const { crm, seed } = await make();
      await seed.putDeal(aDeal('deal-partner', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-alone', '2026-11-01T09:00:00.000Z', { partnerCompanyIds: [] }));
      await seed.putDeal(aDeal('deal-trashed', '2026-11-01T09:00:00.000Z'));
      await seed.putDeal(aDeal('deal-destroyed', '2026-11-01T09:00:00.000Z'));
      const listed = async () => {
        const out = await crm.partnerDealIds();
        if (!out.ok) throw new Error(out.message);
        return out.value.slice().sort();
      };
      expect(await listed()).toEqual(['deal-destroyed', 'deal-partner', 'deal-trashed']);

      await seed.remove('deal-trashed', 'trash');
      await seed.remove('deal-destroyed', 'destroy');
      expect(await listed()).toEqual(['deal-partner']);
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
  });
}

const must = <T>(out: { ok: true; value: T } | { ok: false; error: string; message: string }): T => {
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out.value;
};

/** The five writes' cases. */
function runWrites(make: () => Promise<{ crm: CrmAdapter; seed: CrmSeeder }>): void {
  it('creates a company, which is then found by its domain; a second with the same website is a conflict', async () => {
    const { crm } = await make();
    const made = must(await crm.createCompany({ name: 'Litware', website: 'litware.example' }));
    expect(made).toMatchObject({ name: 'Litware', website: 'litware.example' });
    expect(must(await crm.findCompanies({ website: 'https://www.litware.example/', name: '' }))).toEqual([made]);
    expect(await crm.createCompany({ name: 'Litware Two', website: 'litware.example' })).toMatchObject({ ok: false, error: 'conflict' });
    expect(must(await crm.createCompany({ name: 'No site', website: '' })).website).toBe('');
  });

  it('creates a deal, which is read back with its partner, stage and amount and comes from changedSince', async () => {
    const { crm, seed } = await make();
    await seed.company(NORTHWIND);
    await seed.company(PARTNER);
    await seed.putDeal(aDeal('deal-old', '2026-11-01T09:00:00.000Z'));
    const last = cursorOf((await readAll(crm, null, 10)).at(-1)!);
    const made = must(await crm.createDeal({
      name: 'Warehouse rollout', companyId: NORTHWIND.id, partnerCompanyId: PARTNER.id, stage: 'MEETING', amount: { value: 5000, currency: 'EUR' },
    }));
    expect(made).toMatchObject({
      name: 'Warehouse rollout', company: NORTHWIND, partnerCompanyIds: [PARTNER.id], stage: 'MEETING', amount: { value: 5000, currency: 'EUR' }, deletedAt: null,
    });
    expect(must(await crm.deal(made.id))).toEqual(made);
    const after = await readAll(crm, last, 10);
    expect(after.map((deal) => deal.id)).toEqual([made.id]);
    const bare = must(await crm.createDeal({ name: 'Bare', companyId: null, partnerCompanyId: PARTNER.id, stage: 'NEW', amount: null }));
    expect(bare).toMatchObject({ company: null, amount: null });
  });

  it('clears and sets a deal’s partner; a deal that isn’t there is not found', async () => {
    const { crm, seed } = await make();
    await seed.company(PARTNER);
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

  it('trashes a deal: changedSince gives it with deletedAt, deal(id) gives none, and a second trash is not found', async () => {
    const { crm, seed } = await make();
    await seed.putDeal(aDeal('deal-a', '2026-11-01T09:00:00.000Z'));
    const cursor = cursorOf((await readAll(crm, null, 10)).at(-1)!);
    expect(await crm.trashDeal('deal-a')).toEqual({ ok: true, value: null });
    expect(await readAll(crm, cursor, 10)).toEqual([expect.objectContaining({ id: 'deal-a', deletedAt: expect.any(String) })]);
    expect(await crm.deal('deal-a')).toEqual({ ok: true, value: null });
    expect(await crm.trashDeal('deal-a')).toMatchObject({ ok: false, error: 'not_found' });
    expect(await crm.trashDeal('deal-unknown')).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('lists a company’s deals, the last changed first, with the partner’s name, none in the trash', async () => {
    const { crm, seed } = await make();
    await seed.company(PARTNER);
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
    const { crm, seed } = await make();
    const ids = Array.from({ length: 25 }, (_, i) => `deal-${String(i).padStart(2, '0')}`);
    // Seeded out of order (7 steps round 25 reach each once), so the order comes from the CRM.
    for (let k = 0; k < ids.length; k += 1) {
      const i = (k * 7) % ids.length;
      await seed.putDeal(aDeal(ids[i]!, `2026-11-01T09:${String(i).padStart(2, '0')}:00.000Z`));
    }
    expect(must(await crm.dealsAt(NORTHWIND.id)).map((deal) => deal.id)).toEqual(ids.slice(5).reverse());
  });
}
