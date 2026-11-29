import { describe, expect, it } from 'vitest';
import { COPY } from '@partner-desk/copy';
import { EARLIER, NOW, stamp } from '../test-builders';
import { applyDealChange } from './changes';
import {
  applyDealFlowChange, DEAL_LEADS, dealFlowOf, dealFlowSchema, leadsOf, shownLead, shownLeadFor, type DealFlow, type DealFlowChange, type DealFlowLeads,
} from './deal-flow';
import type { DealBook } from './types';

const NONE: DealFlowLeads = { registered: null, first_call: null, demo: null, negotiation: null };
const book = (...dealFlows: DealFlow[]): DealBook => ({ companyId: 'co_abcdefghij', deals: [], registrations: [], dealFlows, crm: [] });
const flow = (over: Partial<DealFlow> = {}): DealFlow => ({
  id: 'df_aaaaaa', partnerId: 'p_res001', ...NONE, updatedAt: EARLIER, updatedBy: 'Sam', ...over,
});
const set = (leads: Partial<DealFlowLeads>, expectedUpdatedAt: string | null, partnerId = 'p_res001'): DealFlowChange => ({
  kind: 'setFlow', partnerId, leads: { ...NONE, ...leads }, expectedUpdatedAt,
});
/** A stamp that makes real ids, as a store's does. */
const real = { now: NOW, actor: 'Ruth' };

describe('DEAL_LEADS', () => {
  it('the three leads, in order', () => {
    expect([...DEAL_LEADS]).toEqual(['us', 'partner', 'together']);
  });
});

describe('applyDealFlowChange', () => {
  it('set: a new agreement, then a second set from the same read is a conflict', () => {
    const first = applyDealFlowChange(book(), set({ registered: 'partner', demo: 'together', negotiation: 'us' }, null), real);
    if (!first.ok) throw new Error(first.message);
    const [made] = first.value.dealFlows;
    expect(made).toEqual({
      id: expect.stringMatching(/^df_[0-9a-z]{6}$/), partnerId: 'p_res001', registered: 'partner', first_call: null, demo: 'together',
      negotiation: 'us', updatedAt: NOW, updatedBy: 'Ruth',
    });
    expect(first.entityId).toBe(made!.id);
    // Through the Deals file's own change too.
    expect(applyDealChange(book(), set({ demo: 'us' }, null), stamp())).toMatchObject({ ok: true, entityId: 'dealFlow_new' });

    // The same read again: the partner has a row now.
    const again = applyDealFlowChange(first.value, set({ demo: 'us' }, null), real);
    expect(again).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    // A time that is not the row's, and one for a partner without a row, are conflicts too.
    expect(applyDealFlowChange(first.value, set({ demo: 'us' }, EARLIER), real)).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(applyDealFlowChange(book(), set({ demo: 'us' }, EARLIER), real)).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });

    // With its updatedAt: updated in place, the same id.
    const later = { now: '2026-10-29T08:00:00.000Z', actor: 'Desk Agent for Ruth' };
    const second = applyDealFlowChange(first.value, set({ registered: 'partner', first_call: 'together' }, made!.updatedAt), later);
    if (!second.ok) throw new Error(second.message);
    expect(second.value.dealFlows).toEqual([{
      ...made, registered: 'partner', first_call: 'together', demo: null, negotiation: null, updatedAt: later.now, updatedBy: later.actor,
    }]);
    expect(second.entityId).toBe(made!.id);
  });

  it('clearing all four keeps the row', () => {
    const out = applyDealFlowChange(book(flow({ demo: 'us' })), set({}, EARLIER), stamp());
    if (!out.ok) throw new Error(out.message);
    expect(out.value.dealFlows).toEqual([{ ...flow(), ...NONE, updatedAt: NOW, updatedBy: 'Ruth' }]);
  });

  it('a lead not one of the three is refused at its stage', () => {
    const b = book(flow());
    const out = applyDealFlowChange(b, { kind: 'setFlow', partnerId: 'p_res001', leads: { ...NONE, demo: 'boss' } as unknown as DealFlowLeads, expectedUpdatedAt: EARLIER }, stamp());
    expect(out).toMatchObject({ ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: { demo: expect.any(String) } });
    expect(out.ok || Object.keys(out.fieldErrors ?? {})).toEqual(['demo']);
    // A stage left out is no lead either: all four are sent.
    const missing = { registered: 'us', first_call: null, demo: null } as unknown as DealFlowLeads;
    expect(applyDealFlowChange(b, { kind: 'setFlow', partnerId: 'p_res001', leads: missing, expectedUpdatedAt: EARLIER }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { negotiation: expect.any(String) } });
    // Nothing else of a lead's object is taken.
    const extra = { ...NONE, won: 'us' } as unknown as DealFlowLeads;
    const kept = applyDealFlowChange(b, { kind: 'setFlow', partnerId: 'p_res001', leads: extra, expectedUpdatedAt: EARLIER }, stamp());
    expect(kept.ok && kept.value.dealFlows[0]).toEqual({ ...flow(), updatedAt: NOW, updatedBy: 'Ruth' });
    expect(b.dealFlows).toEqual([flow()]);
  });

  it('the partner’s first row is read and set, a second left as it is', () => {
    const second = flow({ id: 'df_bbbbbb', demo: 'partner', updatedAt: '2026-10-02T09:00:00.000Z' });
    const other = flow({ id: 'df_cccccc', partnerId: 'p_ref001', demo: 'us' });
    const b = book(flow({ demo: 'together' }), other, second);
    expect(dealFlowOf(b, 'p_res001')).toEqual(flow({ demo: 'together' }));
    expect(dealFlowOf(b, 'p_ref001')).toEqual(other);
    expect(dealFlowOf(b, 'p_none01')).toBeNull();
    // The second row's time is not the agreement's.
    expect(applyDealFlowChange(b, set({ demo: 'us' }, second.updatedAt), stamp())).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    const out = applyDealFlowChange(b, set({ demo: 'us' }, EARLIER), stamp());
    if (!out.ok) throw new Error(out.message);
    expect(out.value.dealFlows).toEqual([{ ...flow(), demo: 'us', updatedAt: NOW, updatedBy: 'Ruth' }, other, second]);
  });

  it('the schema reads a row with its four leads, each one of the three or none', () => {
    expect(dealFlowSchema.safeParse(flow({ registered: 'us', first_call: 'partner', demo: 'together' })).success).toBe(true);
    expect(dealFlowSchema.safeParse(flow({ partnerId: '' })).success).toBe(false);
    expect(dealFlowSchema.safeParse({ ...flow(), demo: 'Together' }).success).toBe(false);
  });
});

describe('shownLead', () => {
  const agreed = flow({ demo: 'together' });
  const open = (over: { stage?: 'registered' | 'first_call' | 'demo' | 'negotiation' | null; lead?: 'us' | 'partner' | 'together' | null } = {}) =>
    ({ status: 'open' as const, stage: 'demo' as const, lead: null, ...over });

  it('shownLead: the deal’s own lead for its stage, else the agreement’s; none once won or lost', () => {
    expect(shownLead(open(), agreed)).toEqual({ lead: 'together', changed: false });
    expect(shownLead(open({ lead: 'us' }), agreed)).toEqual({ lead: 'us', changed: true });
    expect(shownLead(open({ lead: 'together' }), agreed)).toEqual({ lead: 'together', changed: false });
    // Nothing set for the stage, in the agreement or on the deal.
    expect(shownLead(open({ stage: 'negotiation' }), agreed)).toBeNull();
    expect(shownLead(open(), null)).toBeNull();
    // A lead of the deal's own with no agreement for its stage is a change too.
    expect(shownLead(open({ stage: 'negotiation', lead: 'partner' }), agreed)).toEqual({ lead: 'partner', changed: true });
    expect(shownLead(open({ lead: 'us' }), null)).toEqual({ lead: 'us', changed: true });
    // No stage reads Registered's.
    expect(shownLead(open({ stage: null }), flow({ registered: 'partner' }))).toEqual({ lead: 'partner', changed: false });
    // Won or lost: none, even with a lead in the file.
    expect(shownLead({ status: 'won', stage: 'demo', lead: 'us' }, agreed)).toBeNull();
    expect(shownLead({ status: 'lost', stage: 'demo', lead: null }, agreed)).toBeNull();
  });

  it('shownLeadFor: the same rule from the agreement’s lead for the deal’s stage alone, as a deal row has it', () => {
    expect(shownLeadFor(open(), 'together')).toEqual({ lead: 'together', changed: false });
    expect(shownLeadFor(open({ lead: 'us' }), 'together')).toEqual({ lead: 'us', changed: true });
    expect(shownLeadFor(open({ lead: 'together' }), 'together')).toEqual({ lead: 'together', changed: false });
    expect(shownLeadFor(open(), null)).toBeNull();
    expect(shownLeadFor(open({ lead: 'partner' }), null)).toEqual({ lead: 'partner', changed: true });
    expect(shownLeadFor({ status: 'won', stage: 'demo', lead: 'us' }, 'us')).toBeNull();
    expect(shownLeadFor({ status: 'lost', stage: 'demo', lead: null }, 'together')).toBeNull();
  });
});

describe('leadsOf', () => {
  it('leadsOf without one: four nulls', () => {
    expect(leadsOf(null)).toEqual(NONE);
    expect(leadsOf(flow({ first_call: 'us' }))).toEqual({ ...NONE, first_call: 'us' });
  });
});
