import { describe, expect, it } from 'vitest';
import { applyDealChanges, type DealBookChange } from '../deals/changes';
import type { CrmRow } from '../deals/crm-rows';
import type { Registration } from '../deals/registrations';
import type { Deal, DealBook } from '../deals/types';
import { EARLIER, NOW } from '../test-builders';
import type { CrmDeal } from './contract';
import { planCrmRead, type CrmReadInput } from './read-plan';

const TODAY = '2026-11-29';
/** The partner's account in Desk, its two partner types, and its company in the CRM. */
const ACCOUNT = 'a_fabrik';
const RESELLER = 'p_resell';
const REFERRAL = 'p_referl';
const FABRIKAM = 'company-fabrikam';
const NORTHWIND = { id: 'company-northwind', name: 'Northwind', website: 'northwind.example' };

const crmRow = (id: string, kind: CrmRow['kind'], crmId: string, desk: string, crmName = ''): CrmRow => ({
  id, kind, crmId, crmName, desk, updatedAt: EARLIER, updatedBy: 'Ruth',
});
const problemRow = (id: string, desk: string, crmId = 'opp-1', crmName = 'Warehouse rollout') => crmRow(id, 'problem', crmId, desk, crmName);

/** Twenty's stages matched as Desk proposes, and the partner company matched to its account. */
const MATCH: CrmRow[] = [
  crmRow('cr_stage1', 'stage', 'NEW', 'registered', 'New'),
  crmRow('cr_stage2', 'stage', 'SCREENING', 'first_call', 'Screening'),
  crmRow('cr_stage3', 'stage', 'MEETING', 'demo', 'Meeting'),
  crmRow('cr_stage4', 'stage', 'PROPOSAL', 'negotiation', 'Proposal'),
  crmRow('cr_stage5', 'stage', 'CUSTOMER', 'won', 'Customer'),
  crmRow('cr_stage6', 'stage', 'LOST', 'lost', 'Lost'),
  crmRow('cr_match1', 'partner', FABRIKAM, ACCOUNT, 'Fabrikam'),
];

function crmDeal(over: Partial<CrmDeal> = {}): CrmDeal {
  return {
    id: 'opp-1', name: 'Warehouse rollout', company: NORTHWIND, partnerCompanyIds: [FABRIKAM], stage: 'MEETING',
    stageChangedAt: '2026-11-20T10:00:00.000Z', amount: { value: 18000, currency: 'EUR' }, closeDate: null, ownerName: 'Ruth Meyer',
    updatedAt: '2026-11-28T09:00:00.000Z', deletedAt: null, ...over,
  };
}

/** The Desk row `crmDeal()` gives, with the Desk-only fields a person set. */
function deskDeal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: RESELLER, customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Warehouse rollout',
    value: 18000, status: 'open', stage: 'demo', stageSince: '2026-11-20', closedOn: null, broughtBy: 'partner', ourOwner: 'Ruth Meyer',
    partnerOwnerId: 'e_abc123', nextStep: 'Send the offer', lead: null, crmId: 'opp-1', updatedAt: EARLIER, updatedBy: 'From Twenty', ...over,
  };
}

const book = (deals: Deal[] = [], crm: CrmRow[] = [], registrations: Registration[] = []): DealBook => ({
  companyId: 'co_abcdefghij', deals, registrations, dealFlows: [], crm: [...MATCH, ...crm],
});

const ONE_TYPE = [{ id: RESELLER, accountId: ACCOUNT, active: true }];
const TWO_TYPES = [{ id: RESELLER, accountId: ACCOUNT, active: true }, { id: REFERRAL, accountId: ACCOUNT, active: true }];

function input(over: Partial<CrmReadInput> = {}): CrmReadInput {
  let count = 0;
  return {
    book: book(), deals: [crmDeal()], partners: ONE_TYPE, currency: 'EUR', today: TODAY, newId: () => `cr_new${(count += 1)}`, ...over,
  };
}

/** What the plan sets for `crmDeal()`. */
const VALUES = {
  partnerId: RESELLER, crmId: 'opp-1', customer: 'Northwind', customerWebsite: 'northwind.example', name: 'Warehouse rollout',
  value: 18000, status: 'open', stage: 'demo', stageSince: '2026-11-20', closedOn: null, ourOwner: 'Ruth Meyer',
} as const;

const put = (id: string, desk: string, crmId = 'opp-1', crmName = 'Warehouse rollout'): DealBookChange => ({
  kind: 'crmPut', row: { id, kind: 'problem', crmId, crmName, desk },
});

/** What a `kept` row holds of `deskDeal()`: its Desk id, its partner type and its Desk-only fields. */
const KEPT: { id: string; partnerId: string; broughtBy: string; lead: string | null; leadStage: string | null; partnerOwnerId: string | null; nextStep: string } = {
  id: 'd_aaaaaa', partnerId: RESELLER, broughtBy: 'partner', lead: null, leadStage: 'demo', partnerOwnerId: 'e_abc123', nextStep: 'Send the offer',
};
const keep = (id: string, over: Partial<typeof KEPT> = {}, crmId = 'opp-1', crmName = 'Warehouse rollout'): DealBookChange => ({
  kind: 'crmPut', row: { id, kind: 'kept', crmId, crmName, desk: JSON.stringify({ ...KEPT, ...over }) },
});
const keptRow = (id: string, over: Partial<typeof KEPT> = {}, crmId = 'opp-1') => crmRow(id, 'kept', crmId, JSON.stringify({ ...KEPT, ...over }), 'Warehouse rollout');
/** What a deal gets back from `KEPT`. */
const BACK = { id: 'd_aaaaaa', broughtBy: 'partner', lead: null, partnerOwnerId: 'e_abc123', nextStep: 'Send the offer' } as const;

/** Applies `changes` to `b`, as the commands write them; a new deal gets `d_newone`. */
function applied(b: DealBook, changes: DealBookChange[]): DealBook {
  const out = applyDealChanges(b, changes, { now: NOW, actor: 'From Twenty', newId: (kind) => (kind === 'deal' ? 'd_newone' : 'cr_newone') });
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out.value;
}

describe('planCrmRead', () => {
  it('adds a deal that names a known partner, with what the CRM holds', () => {
    expect(planCrmRead(input())).toEqual([{ kind: 'crmSet', values: VALUES }]);
  });

  describe('a deal that leaves the list', () => {
    const withProblems = () => book([deskDeal()], [problemRow('cr_prob1', 'currency:USD'), crmRow('cr_pick1', 'pick', 'opp-1', RESELLER)]);

    it('goes with its problems when its partner is cleared, its Desk id and Desk-only fields kept on the CRM tab', () => {
      expect(planCrmRead(input({ book: withProblems(), deals: [crmDeal({ partnerCompanyIds: [] })] }))).toEqual([
        keep('cr_new1'), { kind: 'crmRemove', id: 'd_aaaaaa' }, { kind: 'crmDrop', id: 'cr_prob1' },
      ]);
    });

    it('comes back with its Desk id and Desk-only fields when the partner is set again under the same partner type', () => {
      const lead = deskDeal({ lead: 'together' });
      const left = applied(book([lead]), planCrmRead(input({ book: book([lead]), deals: [crmDeal({ partnerCompanyIds: [] })] })));
      expect(left.deals).toEqual([]);
      expect(left.crm.filter((row) => row.kind === 'kept')).toHaveLength(1);
      // Read again while it still has no partner: nothing more.
      expect(planCrmRead(input({ book: left, deals: [crmDeal({ partnerCompanyIds: [] })] }))).toEqual([]);

      const changes = planCrmRead(input({ book: left }));
      expect(changes).toEqual([
        { kind: 'crmSet', values: VALUES, restore: { ...BACK, lead: 'together' } }, { kind: 'crmDrop', id: 'cr_new1' },
      ]);
      const back = applied(left, changes);
      expect(back.deals).toEqual([expect.objectContaining({
        id: 'd_aaaaaa', crmId: 'opp-1', broughtBy: 'partner', lead: 'together', partnerOwnerId: 'e_abc123', nextStep: 'Send the offer',
      })]);
      expect(back.crm.some((row) => row.kind === 'kept')).toBe(false);
      expect(planCrmRead(input({ book: back }))).toEqual([]);
    });

    it('is kept, too, when it can’t be placed: a partner with no match, two partners, no partner type that runs, or none picked', () => {
      const cases: Array<[Partial<CrmReadInput>, string]> = [
        [{ deals: [crmDeal({ partnerCompanyIds: ['company-other'] })] }, 'partner:company-other'],
        [{ deals: [crmDeal({ partnerCompanyIds: [FABRIKAM, 'company-other'] })] }, 'two_partners'],
        [{ partners: [{ id: 'p_endedx', accountId: ACCOUNT, active: false }, { id: 'p_other1', accountId: 'a_other1', active: true }], book: book([deskDeal({ partnerId: 'p_other1' })]) }, `partner:${FABRIKAM}`],
        [{ partners: [...TWO_TYPES, { id: 'p_other1', accountId: 'a_other1', active: true }], book: book([deskDeal({ partnerId: 'p_other1' })]) }, `type:${ACCOUNT}`],
      ];
      for (const [over, code] of cases) {
        const parked = over.book?.deals[0]?.partnerId ?? RESELLER;
        expect(planCrmRead(input({ book: book([deskDeal()]), ...over })), code).toEqual([
          keep('cr_new1', { partnerId: parked }), { kind: 'crmRemove', id: 'd_aaaaaa' }, put('cr_new2', code),
        ]);
      }
    });

    it('starts fresh when it comes back under another partner type; the other type’s kept row stays for its return (ruling F2)', () => {
      const b = book([], [keptRow('cr_kept1', { partnerId: REFERRAL })]);
      expect(planCrmRead(input({ book: b }))).toEqual([{ kind: 'crmSet', values: VALUES }]);
    });

    it('keeps one kept row per partner type: leaving the list under one leaves the other type’s kept row as it is', () => {
      const b = book([deskDeal()], [keptRow('cr_kept1', { id: 'd_refer1', partnerId: REFERRAL, nextStep: 'Call Ben' })]);
      expect(planCrmRead(input({ book: b, deals: [crmDeal({ partnerCompanyIds: [] })] }))).toEqual([
        keep('cr_new1'), { kind: 'crmRemove', id: 'd_aaaaaa' },
      ]);
      // Its own type's kept row is reused, a second one of that type (a copy typed by hand) goes.
      const twice = book([deskDeal()], [keptRow('cr_kept1', { nextStep: 'Old' }), keptRow('cr_kept2', { partnerId: REFERRAL }), keptRow('cr_kept3', { nextStep: 'Copy' })]);
      expect(planCrmRead(input({ book: twice, deals: [crmDeal({ partnerCompanyIds: [] })] }))).toEqual([
        keep('cr_kept1'), { kind: 'crmDrop', id: 'cr_kept3' }, { kind: 'crmRemove', id: 'd_aaaaaa' },
      ]);
    });

    it('gets its lead back only at the stage it was set for', () => {
      const b = book([], [keptRow('cr_kept1', { lead: 'us', leadStage: 'first_call' })]);
      expect(planCrmRead(input({ book: b, deals: [crmDeal({ stage: 'SCREENING' })] }))[0]).toMatchObject({ restore: { ...BACK, lead: 'us' } });
      expect(planCrmRead(input({ book: b }))[0]).toMatchObject({ restore: { ...BACK, lead: null } });
      expect(planCrmRead(input({ book: b, deals: [crmDeal({ stage: 'CUSTOMER' })] }))[0]).toMatchObject({ restore: { ...BACK, lead: null } });
    });

    it('takes a new Desk id when its old one is taken, and starts fresh from a kept row it can’t read', () => {
      const taken = applied(book([deskDeal({ id: 'd_aaaaaa', crmId: null })], [keptRow('cr_kept1')]), planCrmRead(input({ book: book([deskDeal({ id: 'd_aaaaaa', crmId: null })], [keptRow('cr_kept1')]) })));
      expect(taken.deals.map((d) => [d.id, d.crmId, d.nextStep])).toEqual([['d_aaaaaa', null, 'Send the offer'], ['d_newone', 'opp-1', 'Send the offer']]);
      const unreadable = book([], [crmRow('cr_kept1', 'kept', 'opp-1', '{"id":"d_aaaaaa"')]);
      expect(planCrmRead(input({ book: unreadable }))).toEqual([{ kind: 'crmSet', values: VALUES }, { kind: 'crmDrop', id: 'cr_kept1' }]);
    });

    it('goes with its problems and its kept row when it is moved to the CRM’s trash', () => {
      expect(planCrmRead(input({ book: withProblems(), deals: [crmDeal({ deletedAt: '2026-11-28T10:00:00.000Z' })] }))).toEqual([
        { kind: 'crmRemove', id: 'd_aaaaaa' }, { kind: 'crmDrop', id: 'cr_prob1' },
      ]);
      const parked = book([], [keptRow('cr_kept1')]);
      expect(planCrmRead(input({ book: parked, deals: [crmDeal({ deletedAt: '2026-11-28T10:00:00.000Z' })] }))).toEqual([{ kind: 'crmDrop', id: 'cr_kept1' }]);
    });

    it('goes with its problems on a full pass when the CRM no longer lists it, kept unless the CRM said it is gone; the rest stays', () => {
      const b = book(
        [deskDeal(), deskDeal({ id: 'd_gone01', crmId: 'opp-gone' }), deskDeal({ id: 'd_listed', crmId: 'opp-2' }), deskDeal({ id: 'd_own001', crmId: null })],
        [problemRow('cr_prob1', 'two_partners', 'opp-gone'), problemRow('cr_prob2', 'two_partners', 'opp-2')],
      );
      expect(planCrmRead(input({ book: b, deals: [], allPartnerDealIds: ['opp-1', 'opp-2'] }))).toEqual([
        keep('cr_new1', { id: 'd_gone01' }, 'opp-gone'), { kind: 'crmRemove', id: 'd_gone01' }, { kind: 'crmDrop', id: 'cr_prob1' },
      ]);
      expect(planCrmRead(input({ book: b, deals: [], allPartnerDealIds: ['opp-1', 'opp-2'], goneDealIds: ['opp-gone'] }))).toEqual([
        { kind: 'crmRemove', id: 'd_gone01' }, { kind: 'crmDrop', id: 'cr_prob1' },
      ]);
      // A deal read in this pass is judged by what was read.
      expect(planCrmRead(input({ book: book([deskDeal()]), allPartnerDealIds: [] }))).toEqual([]);
    });

    it('drops a kept row on a full pass only when the CRM said the deal is gone', () => {
      const b = book([], [keptRow('cr_kept1'), keptRow('cr_kept2', {}, 'opp-gone')]);
      expect(planCrmRead(input({ book: b, deals: [], allPartnerDealIds: [] }))).toEqual([]);
      expect(planCrmRead(input({ book: b, deals: [], allPartnerDealIds: [], goneDealIds: ['opp-gone'] }))).toEqual([{ kind: 'crmDrop', id: 'cr_kept2' }]);
    });

    it('drops a made row with its deal when the CRM deal is in the trash or gone', () => {
      const made = crmRow('cr_made1', 'made', 'opp-1', 'dr_prot01', 'Warehouse rollout');
      const b = book([deskDeal()], [made]);
      const remove: DealBookChange = { kind: 'crmRemove', id: 'd_aaaaaa' };
      const trashed = crmDeal({ deletedAt: '2026-11-28T10:00:00.000Z' });
      expect(planCrmRead(input({ book: b, deals: [trashed] }))).toEqual([remove, { kind: 'crmDrop', id: 'cr_made1' }]);
      expect(planCrmRead(input({ book: b, deals: [], allPartnerDealIds: [], goneDealIds: ['opp-1'] }))).toEqual([remove, { kind: 'crmDrop', id: 'cr_made1' }]);
      // It stays while the deal is on the list, and while it is only off the list: Twenty still has the deal Desk made.
      expect(planCrmRead(input({ book: b }))).toEqual([]);
      expect(planCrmRead(input({ book: b, deals: [crmDeal({ partnerCompanyIds: [] })] }))).toEqual([keep('cr_new1'), remove]);
      expect(planCrmRead(input({ book: b, deals: [], allPartnerDealIds: [] }))).toEqual([keep('cr_new1'), remove]);
      // Off the list first, then in the trash or gone: it goes with the kept row.
      const parked = book([], [made, keptRow('cr_kept1')]);
      expect(planCrmRead(input({ book: parked, deals: [trashed] }))).toEqual([{ kind: 'crmDrop', id: 'cr_kept1' }, { kind: 'crmDrop', id: 'cr_made1' }]);
      expect(planCrmRead(input({ book: parked, deals: [], allPartnerDealIds: [], goneDealIds: ['opp-1'] }))).toEqual([
        { kind: 'crmDrop', id: 'cr_kept1' }, { kind: 'crmDrop', id: 'cr_made1' },
      ]);
    });
  });

  describe('a deal a registration protects', () => {
    /** Accepted onto `deskDeal()` (d_aaaaaa) and protected until 20 Dec; the reads below are on 1 Dec unless they say. */
    const REG = 'dr_prot01';
    const PROTECTED = `protected:${REG}`;
    function registration(over: Partial<Registration> = {}): Registration {
      return {
        id: REG, partnerId: RESELLER, registeredById: 'e_abc123', customer: 'Northwind', customerWebsite: 'northwind.example',
        name: 'Warehouse rollout', value: 18000, workDone: 'Two calls with their IT lead.', registeredAt: '2026-09-21T09:00:00.000Z',
        registeredOn: '2026-09-21', answerBy: '2026-09-23T09:00:00.000Z', state: 'accepted', answeredOn: '2026-09-22', reason: null, note: '',
        protectedUntil: '2026-12-20', extendedOn: null, dealId: 'd_aaaaaa', updatedAt: EARLIER, updatedBy: 'Ruth', ...over,
      };
    }
    const protectedBook = (over: Partial<Registration> = {}) => book([deskDeal()], [], [registration(over)]);
    const read = (b: DealBook, over: Partial<CrmReadInput> = {}) => planCrmRead(input({ book: b, today: '2026-12-01', ...over }));
    const cleared = crmDeal({ partnerCompanyIds: [] });
    const leaves: DealBookChange[] = [keep('cr_new1'), { kind: 'crmRemove', id: 'd_aaaaaa' }];
    /** The file once Twenty cleared the partner: the deal off the list, its kept row `cr_new1`, the problem `cr_new2`. */
    const off = () => applied(protectedBook(), read(protectedBook(), { deals: [cleared] }));

    /** Twenty names Contoso, another partner's company, on the deal now. */
    const CONTOSO = [...ONE_TYPE, { id: 'p_contos', accountId: 'a_contos', active: true }];
    const contosoBook = () => book([deskDeal()], [crmRow('cr_match2', 'partner', 'company-contoso', 'a_contos')], [registration()]);
    const toContoso = crmDeal({ partnerCompanyIds: ['company-contoso'] });
    /**
     * The file once Twenty named Contoso: the deal under Contoso as `d_newone`, its reseller row kept as `cr_new1`
     * (ruling F2), the problem `cr_new2`.
     */
    const moved = () => applied(contosoBook(), read(contosoBook(), { partners: CONTOSO, deals: [toContoso] }));
    /** A read's new ids, `cr_late1` on, or with another `prefix`: ids the rows of `moved()` don't have. */
    const laterIds = (prefix = 'cr_late') => {
      let count = 0;
      return () => `${prefix}${(count += 1)}`;
    };

    it('raises the protection problem when Twenty clears the partner of a protected deal', () => {
      expect(read(protectedBook(), { deals: [cleared] })).toEqual([...leaves, put('cr_new2', PROTECTED)]);
      // Read again without a partner, or on a full pass that no longer lists it: the kept row's Desk id finds the
      // registration, and the problem stays.
      expect(read(off(), { deals: [cleared] })).toEqual([]);
      expect(read(off(), { deals: [], allPartnerDealIds: [] })).toEqual([]);
      // Its last day counts; the day after, and for a registration of another deal, nothing.
      expect(read(protectedBook(), { deals: [cleared], today: '2026-12-20' })).toEqual([...leaves, put('cr_new2', PROTECTED)]);
      expect(read(protectedBook(), { deals: [cleared], today: '2026-12-21' })).toEqual(leaves);
      expect(read(protectedBook({ dealId: 'd_other1' }), { deals: [cleared] })).toEqual(leaves);
    });

    it('raises it too when the deal can’t be placed, or a full pass finds Twenty lists it with no partner', () => {
      expect(read(protectedBook(), { deals: [crmDeal({ partnerCompanyIds: ['company-other'] })] })).toEqual([
        ...leaves, put('cr_new2', 'partner:company-other'), put('cr_new3', PROTECTED),
      ]);
      expect(read(protectedBook(), { deals: [], allPartnerDealIds: [] })).toEqual([...leaves, put('cr_new2', PROTECTED)]);
    });

    it('raises it too when Twenty names another partner', () => {
      expect(read(contosoBook(), { partners: CONTOSO, deals: [toContoso] })).toEqual([
        keep('cr_new1'), { kind: 'crmRemove', id: 'd_aaaaaa' }, { kind: 'crmSet', values: { ...VALUES, partnerId: 'p_contos' } }, put('cr_new2', PROTECTED),
      ]);
      // The reseller's row is kept on the CRM tab (ruling F2), with the Desk id the registration names: the problem stays.
      const after = moved();
      expect(after.deals.map((d) => [d.id, d.partnerId])).toEqual([['d_newone', 'p_contos']]);
      expect(after.crm.filter((row) => row.kind === 'kept').map((row) => JSON.parse(row.desk))).toEqual([KEPT]);
      expect(read(after, { partners: CONTOSO, deals: [toContoso] })).toEqual([]);
      expect(read(after, { partners: CONTOSO, deals: [] })).toEqual([]);
      expect(read(after, { partners: CONTOSO, deals: [], allPartnerDealIds: ['opp-1'] })).toEqual([]);
    });

    it('drops the protection problem when the deal is back under that partner, in the trash, or the protection ended', () => {
      // Back under the reseller: its Desk id and fields come back with it, from no partner or from another partner (F2).
      expect(read(off())).toEqual([{ kind: 'crmSet', values: VALUES, restore: BACK }, { kind: 'crmDrop', id: 'cr_new1' }, { kind: 'crmDrop', id: 'cr_new2' }]);
      expect(read(moved(), { partners: CONTOSO, newId: laterIds() })).toEqual([
        keep('cr_late1', { id: 'd_newone', partnerId: 'p_contos', broughtBy: 'unset', leadStage: 'demo', partnerOwnerId: null, nextStep: '' }),
        { kind: 'crmRemove', id: 'd_newone' }, { kind: 'crmSet', values: VALUES, restore: BACK }, { kind: 'crmDrop', id: 'cr_new1' },
        { kind: 'crmDrop', id: 'cr_new2' },
      ]);
      // In Twenty's trash, or gone for good.
      const gone: DealBookChange[] = [{ kind: 'crmDrop', id: 'cr_new2' }, { kind: 'crmDrop', id: 'cr_new1' }];
      expect(read(off(), { deals: [crmDeal({ deletedAt: '2026-11-30T10:00:00.000Z' })] })).toEqual(gone);
      expect(read(off(), { deals: [], allPartnerDealIds: [], goneDealIds: ['opp-1'] })).toEqual(gone);
      // The protection ended: on a read of the deal, on a full pass, and on a read that brought other deals only.
      const late = { today: '2026-12-21' };
      expect(read(off(), { ...late, deals: [cleared] })).toEqual([{ kind: 'crmDrop', id: 'cr_new2' }]);
      expect(read(off(), { ...late, deals: [], allPartnerDealIds: [] })).toEqual([{ kind: 'crmDrop', id: 'cr_new2' }]);
      expect(read(moved(), { ...late, partners: CONTOSO, deals: [] })).toEqual([{ kind: 'crmDrop', id: 'cr_new2' }]);
      expect(read(moved(), { ...late, partners: CONTOSO, deals: [], allPartnerDealIds: ['opp-1'] })).toEqual([{ kind: 'crmDrop', id: 'cr_new2' }]);
      // Its registration removed: the problem goes with it.
      expect(read({ ...off(), registrations: [] }, { deals: [cleared] })).toEqual([{ kind: 'crmDrop', id: 'cr_new2' }]);
    });

    it('gives a deal Twenty moved to another partner and back its Desk id, its Desk-only fields and its registration again (F2)', () => {
      const after = moved();
      const back = applied(after, read(after, { partners: CONTOSO, newId: laterIds() }));
      expect(back.deals).toEqual([expect.objectContaining({
        id: 'd_aaaaaa', partnerId: RESELLER, crmId: 'opp-1', broughtBy: 'partner', partnerOwnerId: 'e_abc123', nextStep: 'Send the offer',
      })]);
      // The registration names its deal again, and Twenty names its partner: no problem.
      expect(back.registrations.map((r) => r.dealId)).toEqual(['d_aaaaaa']);
      expect(back.crm.filter((row) => row.kind === 'problem')).toEqual([]);
      // Contoso's row is kept for a return under Contoso; read again, nothing more.
      expect(back.crm.filter((row) => row.kind === 'kept').map((row) => JSON.parse(row.desk))).toEqual([expect.objectContaining({ id: 'd_newone', partnerId: 'p_contos' })]);
      expect(read(back, { partners: CONTOSO })).toEqual([]);
      // Cleared later in Twenty: the protection problem comes again, as for any protected deal.
      expect(read(back, { partners: CONTOSO, deals: [cleared], newId: laterIds('cr_next') })).toEqual([
        keep('cr_next1'), { kind: 'crmRemove', id: 'd_aaaaaa' }, put('cr_next2', PROTECTED),
      ]);
    });

    it('raises nothing for a deal a person removed: that is no read', () => {
      // Removed in Desk with its rows on the CRM tab, then Twenty has the deal without a partner (Remove, "keep it").
      expect(read(book([], [], [registration()]), { deals: [cleared] })).toEqual([]);
    });
  });

  describe('the partner a deal goes to', () => {
    it('is none for a partner company with no match: a problem instead, its Desk-only fields kept', () => {
      expect(planCrmRead(input({ book: book([deskDeal()]), deals: [crmDeal({ partnerCompanyIds: ['company-other'] })] }))).toEqual([
        keep('cr_new1'), { kind: 'crmRemove', id: 'd_aaaaaa' }, put('cr_new2', 'partner:company-other'),
      ]);
    });

    it('is the account’s one active partner type, never an exited one', () => {
      const partners = [
        { id: REFERRAL, accountId: ACCOUNT, active: false }, { id: RESELLER, accountId: ACCOUNT, active: true },
        { id: 'p_other1', accountId: 'a_other1', active: true },
      ];
      expect(planCrmRead(input({ partners }))).toEqual([{ kind: 'crmSet', values: VALUES }]);
    });

    it('is the one picked, when the account has several', () => {
      const b = book([], [crmRow('cr_pick1', 'pick', 'opp-1', REFERRAL)]);
      expect(planCrmRead(input({ book: b, partners: TWO_TYPES }))).toEqual([{ kind: 'crmSet', values: { ...VALUES, partnerId: REFERRAL } }]);
    });

    it('is none when the account has several and none is picked: a problem instead', () => {
      const b = book([], [crmRow('cr_pick1', 'pick', 'opp-other', REFERRAL)]);
      expect(planCrmRead(input({ book: b, partners: TWO_TYPES }))).toEqual([put('cr_new1', `type:${ACCOUNT}`)]);
    });

    it('stays the one a deal has, when its account gets a second partner type', () => {
      expect(planCrmRead(input({ book: book([deskDeal()]), partners: TWO_TYPES }))).toEqual([]);
    });

    it('stays the one a deal has after that type ended, while the account has another active one', () => {
      const partners = [{ id: RESELLER, accountId: ACCOUNT, active: false }, { id: REFERRAL, accountId: ACCOUNT, active: true }];
      expect(planCrmRead(input({ book: book([deskDeal()]), partners }))).toEqual([]);
      const won = book([deskDeal({ status: 'won', stage: null, closedOn: '2026-11-25' })]);
      expect(planCrmRead(input({ book: won, partners, deals: [crmDeal({ stage: 'CUSTOMER', closeDate: '2026-11-25' })] }))).toEqual([]);
    });

    it('stays the one a deal has after that type ended, when the account has no active one left', () => {
      const partners = [{ id: RESELLER, accountId: ACCOUNT, active: false }];
      expect(planCrmRead(input({ book: book([deskDeal()]), partners }))).toEqual([]);
      expect(planCrmRead(input({ book: book([deskDeal()]), partners, deals: [crmDeal({ amount: { value: 20000, currency: 'EUR' } })] }))).toEqual([
        { kind: 'crmSet', id: 'd_aaaaaa', values: { ...VALUES, value: 20000 } },
      ]);
    });

    it('stays the one a deal has when the read can’t see that partner type (its Partners row unreadable): only the CRM’s values change', () => {
      const unseen = book([deskDeal({ partnerId: 'p_unseen' })]);
      // The account's other type runs, and the account has none the read can see: the row stays where it is either way.
      for (const partners of [ONE_TYPE, TWO_TYPES, []]) {
        expect(planCrmRead(input({ book: unseen, partners })), JSON.stringify(partners)).toEqual([]);
        expect(planCrmRead(input({ book: unseen, partners, deals: [crmDeal({ amount: { value: 20000, currency: 'EUR' } })] }))).toEqual([
          { kind: 'crmSet', id: 'd_aaaaaa', values: { ...VALUES, partnerId: 'p_unseen', value: 20000 } },
        ]);
      }
    });

    it('[builder’s call] is none for a new deal of an account with no active partner type: a partner problem instead', () => {
      expect(planCrmRead(input({ partners: [{ id: RESELLER, accountId: ACCOUNT, active: false }] }))).toEqual([put('cr_new1', `partner:${FABRIKAM}`)]);
    });

    it('is a new row’s active type, not the ended type of a row of another account', () => {
      const partners = [...ONE_TYPE, { id: 'p_endedx', accountId: 'a_other1', active: false }];
      const b = book([deskDeal({ partnerId: 'p_endedx' })]);
      expect(planCrmRead(input({ book: b, partners }))).toEqual([
        keep('cr_new1', { partnerId: 'p_endedx' }), { kind: 'crmRemove', id: 'd_aaaaaa' }, { kind: 'crmSet', values: VALUES },
      ]);
    });

    it('is none for a deal that names two partner companies: a problem instead, its Desk-only fields kept', () => {
      expect(planCrmRead(input({ book: book([deskDeal()]), deals: [crmDeal({ partnerCompanyIds: [FABRIKAM, 'company-other'] })] }))).toEqual([
        keep('cr_new1'), { kind: 'crmRemove', id: 'd_aaaaaa' }, put('cr_new2', 'two_partners'),
      ]);
    });

    it('moves a deal to a new partner as a new row, with fresh Desk-only fields; the old row is kept for its return (F2)', () => {
      const partners = [...ONE_TYPE, { id: 'p_contos', accountId: 'a_contos', active: true }];
      const b = book([deskDeal()], [crmRow('cr_match2', 'partner', 'company-contoso', 'a_contos')]);
      const changes = planCrmRead(input({ book: b, partners, deals: [crmDeal({ partnerCompanyIds: ['company-contoso'] })] }));
      expect(changes).toEqual([keep('cr_new1'), { kind: 'crmRemove', id: 'd_aaaaaa' }, { kind: 'crmSet', values: { ...VALUES, partnerId: 'p_contos' } }]);
      const applied = applyDealChanges(b, changes, { now: NOW, actor: 'From Twenty', newId: () => 'd_bbbbbb' });
      expect(applied.ok && applied.value.deals).toEqual([expect.objectContaining({
        id: 'd_bbbbbb', partnerId: 'p_contos', crmId: 'opp-1', broughtBy: 'unset', nextStep: '', partnerOwnerId: null, lead: null,
      })]);
    });
  });

  describe('the stage', () => {
    it('comes through the match', () => {
      expect(planCrmRead(input({ deals: [crmDeal({ stage: 'SCREENING' })] }))).toEqual([{ kind: 'crmSet', values: { ...VALUES, stage: 'first_call' } }]);
    });

    it('sets won or lost and clears the stage', () => {
      const won = planCrmRead(input({ book: book([deskDeal()]), deals: [crmDeal({ stage: 'CUSTOMER', closeDate: '2026-11-25' })] }));
      expect(won).toEqual([{ kind: 'crmSet', id: 'd_aaaaaa', values: { ...VALUES, status: 'won', stage: null, closedOn: '2026-11-25' } }]);
      const lost = planCrmRead(input({ deals: [crmDeal({ stage: 'LOST', closeDate: '2026-11-25' })] }));
      expect(lost).toEqual([{ kind: 'crmSet', values: { ...VALUES, status: 'lost', stage: null, closedOn: '2026-11-25' } }]);
    });

    it('keeps a deal’s last stage when the CRM’s has no match, with a problem', () => {
      const b = book([deskDeal({ stage: 'negotiation', stageSince: '2026-11-10' })]);
      const deal = crmDeal({ stage: 'DISQUALIFIED', stageChangedAt: '2026-11-27T08:00:00.000Z' });
      expect(planCrmRead(input({ book: b, deals: [deal] }))).toEqual([put('cr_new1', 'stage:DISQUALIFIED')]);
    });

    it('starts a new deal at Registered when the CRM’s stage has no match, with a problem', () => {
      expect(planCrmRead(input({ deals: [crmDeal({ stage: 'DISQUALIFIED' })] }))).toEqual([
        { kind: 'crmSet', values: { ...VALUES, stage: 'registered', stageSince: TODAY } }, put('cr_new1', 'stage:DISQUALIFIED'),
      ]);
    });

    it('keeps the Desk stage when a seller only renames a Twenty stage', () => {
      // Matched NEW → registered when it was called New; it is called Fresh lead now, and a deal at NEW is read again.
      const b = book([deskDeal({ stage: 'registered', stageSince: '2026-11-02' })]);
      const deal = crmDeal({ stage: 'NEW', stageChangedAt: '2026-11-02T08:00:00.000Z', updatedAt: '2026-11-29T08:00:00.000Z' });
      expect(planCrmRead(input({ book: b, deals: [deal] }))).toEqual([]);
    });

    it('is dated from the CRM, else today when it moved, else as it was', () => {
      const b = book([deskDeal()]);
      expect(planCrmRead(input({ book: b, deals: [crmDeal({ stage: 'PROPOSAL', stageChangedAt: '2026-11-27T22:00:00.000Z' })] }))).toEqual([
        { kind: 'crmSet', id: 'd_aaaaaa', values: { ...VALUES, stage: 'negotiation', stageSince: '2026-11-27' } },
      ]);
      expect(planCrmRead(input({ book: b, deals: [crmDeal({ stage: 'PROPOSAL', stageChangedAt: null })] }))).toEqual([
        { kind: 'crmSet', id: 'd_aaaaaa', values: { ...VALUES, stage: 'negotiation', stageSince: TODAY } },
      ]);
      expect(planCrmRead(input({ book: b, deals: [crmDeal({ stageChangedAt: null, amount: { value: 20000, currency: 'EUR' } })] }))).toEqual([
        { kind: 'crmSet', id: 'd_aaaaaa', values: { ...VALUES, value: 20000 } },
      ]);
    });

    it('[builder’s call] is never dated later than today', () => {
      expect(planCrmRead(input({ deals: [crmDeal({ stageChangedAt: '2026-11-30T01:00:00.000Z' })] }))).toEqual([
        { kind: 'crmSet', values: { ...VALUES, stageSince: TODAY } },
      ]);
    });
  });

  it('takes the value in the company’s currency, and none in another, with a problem', () => {
    expect(planCrmRead(input({ deals: [crmDeal({ amount: { value: 18000, currency: 'eur' } })] }))).toEqual([{ kind: 'crmSet', values: VALUES }]);
    expect(planCrmRead(input({ deals: [crmDeal({ amount: { value: 18000, currency: 'USD' } })] }))).toEqual([
      { kind: 'crmSet', values: { ...VALUES, value: null } }, put('cr_new1', 'currency:USD'),
    ]);
    expect(planCrmRead(input({ deals: [crmDeal({ amount: null })] }))).toEqual([{ kind: 'crmSet', values: { ...VALUES, value: null } }]);
  });

  it('closes a won or lost deal on the CRM’s close date, today when it has none or a later one, never while open', () => {
    const at = (closeDate: string | null, stage = 'CUSTOMER') => planCrmRead(input({ deals: [crmDeal({ stage, closeDate })] }))[0];
    expect(at('2026-11-25')).toMatchObject({ values: { status: 'won', closedOn: '2026-11-25' } });
    expect(at(null)).toMatchObject({ values: { status: 'won', closedOn: TODAY } });
    expect(at('2026-12-15')).toMatchObject({ values: { status: 'won', closedOn: TODAY } });
    expect(at('2026-11-25', 'MEETING')).toMatchObject({ values: { status: 'open', closedOn: null } });
  });

  it('[builder’s call] keeps the day Desk saw a deal close, when the CRM gives no close date', () => {
    const b = book([deskDeal({ status: 'won', stage: null, closedOn: '2026-11-26' })]);
    expect(planCrmRead(input({ book: b, deals: [crmDeal({ stage: 'CUSTOMER', closeDate: null })] }))).toEqual([put('cr_new1', 'close_date')]);
  });

  it('asks for the close date of a won deal with none or a later one', () => {
    const won = { ...VALUES, status: 'won', stage: null, closedOn: TODAY } as const;
    // None, or one after today: the problem, the deal closed on the day closedOnOf gives it.
    expect(planCrmRead(input({ deals: [crmDeal({ stage: 'CUSTOMER', closeDate: null })] }))).toEqual([
      { kind: 'crmSet', values: won }, put('cr_new1', 'close_date'),
    ]);
    expect(planCrmRead(input({ deals: [crmDeal({ stage: 'CUSTOMER', closeDate: '2026-11-30' })] }))).toEqual([
      { kind: 'crmSet', values: won }, put('cr_new1', 'close_date'),
    ]);
    // Today or before, a lost deal, an open one: none.
    for (const deal of [crmDeal({ stage: 'CUSTOMER', closeDate: TODAY }), crmDeal({ stage: 'LOST', closeDate: null }), crmDeal({ closeDate: null })]) {
      expect(planCrmRead(input({ deals: [deal] })).filter((change) => change.kind === 'crmPut'), deal.stage).toEqual([]);
    }
    // While it holds, a read changes nothing; once the CRM has a close date, the deal takes it and the problem goes.
    const held = book([deskDeal({ status: 'won', stage: null, closedOn: TODAY })], [problemRow('cr_prob1', 'close_date')]);
    expect(planCrmRead(input({ book: held, deals: [crmDeal({ stage: 'CUSTOMER', closeDate: null })] }))).toEqual([]);
    expect(planCrmRead(input({ book: held, deals: [crmDeal({ stage: 'CUSTOMER', closeDate: '2026-11-25' })] }))).toEqual([
      { kind: 'crmSet', id: 'd_aaaaaa', values: { ...won, closedOn: '2026-11-25' } }, { kind: 'crmDrop', id: 'cr_prob1' },
    ]);
  });

  it('names the customer after the company, else the deal, and cuts long names', () => {
    const long = planCrmRead(input({ deals: [crmDeal({ company: { ...NORTHWIND, name: 'N'.repeat(250) }, name: 'R'.repeat(150) })] }));
    expect(long[0]).toMatchObject({ values: { customer: 'N'.repeat(200), name: 'R'.repeat(120) } });
    const unnamed = planCrmRead(input({ deals: [crmDeal({ company: { ...NORTHWIND, name: ' ' } })] }));
    expect(unnamed[0]).toMatchObject({ values: { customer: 'Warehouse rollout', customerWebsite: 'northwind.example' } });
  });

  it('shows a deal with no company under the deal’s name', () => {
    expect(planCrmRead(input({ deals: [crmDeal({ company: null })] }))).toEqual([
      { kind: 'crmSet', values: { ...VALUES, customer: 'Warehouse rollout', customerWebsite: '' } },
    ]);
  });

  it('flags a new deal that may be a won or lost deal Desk had before, without a CRM ID', () => {
    const b = book([
      deskDeal({ id: 'd_hist01', crmId: null, status: 'won', stage: null, closedOn: '2026-10-01', customerWebsite: 'https://www.northwind.example' }),
      deskDeal({ id: 'd_hist02', crmId: null }),
      deskDeal({ id: 'd_hist03', crmId: null, partnerId: REFERRAL, status: 'won', stage: null, closedOn: '2026-10-01' }),
      deskDeal({ id: 'd_hist04', crmId: null, status: 'lost', stage: null, closedOn: '2026-10-01' }),
      deskDeal({ id: 'd_hist05', crmId: null, status: 'won', stage: null, closedOn: '2026-10-01', customerWebsite: 'contoso.example' }),
    ]);
    expect(planCrmRead(input({ book: b, deals: [crmDeal({ stage: 'CUSTOMER', closeDate: '2026-11-25' })] }))).toEqual([
      { kind: 'crmSet', values: { ...VALUES, status: 'won', stage: null, closedOn: '2026-11-25' } }, put('cr_new1', 'same:d_hist01'),
    ]);
    expect(planCrmRead(input({ book: b }))).toEqual([{ kind: 'crmSet', values: VALUES }]);
  });

  it('drops the problems that no longer hold, and keeps the ones that do', () => {
    const b = book([deskDeal({ value: null })], [problemRow('cr_prob1', 'stage:DISQUALIFIED'), problemRow('cr_prob2', 'currency:USD')]);
    expect(planCrmRead(input({ book: b, deals: [crmDeal({ amount: { value: 18000, currency: 'USD' } })] }))).toEqual([
      { kind: 'crmDrop', id: 'cr_prob1' },
    ]);
  });

  it('renames a problem with its deal', () => {
    const b = book([deskDeal({ value: null })], [problemRow('cr_prob1', 'currency:USD', 'opp-1', 'Old name')]);
    expect(planCrmRead(input({ book: b, deals: [crmDeal({ amount: { value: 18000, currency: 'USD' } })] }))).toEqual([
      put('cr_prob1', 'currency:USD'),
    ]);
  });

  const sameInput = input({
    book: book([deskDeal({ value: null })], [problemRow('cr_prob1', 'currency:USD')]),
    deals: [crmDeal({ amount: { value: 18000, currency: 'USD' } })],
  });
  it('plans nothing for a deal Desk already shows as computed', () => expect(planCrmRead(sameInput)).toEqual([]));

  it('[builder’s call] takes the last copy of a deal read twice', () => {
    expect(planCrmRead(input({ deals: [crmDeal({ stage: 'NEW' }), crmDeal()] }))).toEqual([{ kind: 'crmSet', values: VALUES }]);
  });

  it('plans nothing more once its changes are applied', () => {
    const b = book([deskDeal({ id: 'd_moved1', crmId: 'opp-2', partnerId: REFERRAL })], [problemRow('cr_prob1', 'stage:OLD', 'opp-3')]);
    const first = input({
      book: b,
      deals: [
        crmDeal(),
        crmDeal({ id: 'opp-2', stage: 'CUSTOMER', closeDate: null, amount: { value: 5, currency: 'USD' } }),
        crmDeal({ id: 'opp-3', stage: 'NEW', company: null, stageChangedAt: null }),
        crmDeal({ id: 'opp-4', partnerCompanyIds: ['company-other'] }),
        crmDeal({ id: 'opp-5', stage: 'DISQUALIFIED', company: { id: 'company-x', name: ` ${'X'.repeat(210)} `, website: 'x.example' } }),
      ],
    });
    const changes = planCrmRead(first);
    expect(changes.length).toBeGreaterThan(0);
    const applied = applyDealChanges(b, changes, { now: NOW, actor: 'From Twenty' });
    if (!applied.ok) throw new Error(`${applied.error}: ${applied.message}`);
    expect(planCrmRead({ ...first, book: applied.value })).toEqual([]);
  });
});
