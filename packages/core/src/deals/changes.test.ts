import { describe, expect, it } from 'vitest';
import { COPY, CRM_NAMES, DEAL_BROUGHT_BY_LABELS, DEAL_STAGE_LABELS } from '@partner-desk/copy';
import { newId } from '../ids';
import { EARLIER, NOW, stamp } from '../test-builders';
import { applyDealChange, applyDealChanges, partnerNextStepBlock, remapDealChange, type DealChange } from './changes';
import type { CrmDealValues } from './changes';
import type { Deal, DealBook } from './types';

function deal(over: Partial<Deal> = {}): Deal {
  return {
    id: 'd_aaaaaa', partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open',
    closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', updatedAt: EARLIER, updatedBy: 'Sam',
    stage: 'registered', stageSince: '2026-11-01', lead: null, crmId: null, ...over,
  };
}
const book = (...deals: Deal[]): DealBook => ({ companyId: 'co_abcdefghij', deals, registrations: [], dealFlows: [], crm: [] });

function ok(b: DealBook, change: DealChange) {
  const out = applyDealChange(b, change, stamp());
  if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
  return out;
}

describe('applyDealChange', () => {
  it('adds a deal with defaults and the stamp', () => {
    const out = ok(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'Northwind' } });
    expect(out.value.deals).toEqual([{
      id: 'deal_new', partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open',
      closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', updatedAt: NOW, updatedBy: 'Ruth',
      stage: 'registered', stageSince: NOW.slice(0, 10), lead: null, crmId: null,
    }]);
    expect(out.entityId).toBe('deal_new');
  });

  it('makes ids that start with d_', () => {
    const out = applyDealChange(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'Northwind' } }, { now: NOW, actor: 'Ruth' });
    expect(out.ok && out.entityId).toMatch(/^d_[0-9a-z]{6}$/);
    expect(newId('deal')).toMatch(/^d_/);
  });

  it('refuses a missing or blank customer', () => {
    for (const values of [{ partnerId: 'p_1' }, { partnerId: 'p_1', customer: '   ' }]) {
      expect(applyDealChange(book(), { kind: 'add', values }, stamp()))
        .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { customer: COPY.REQUIRED('Customer') } });
    }
  });

  it('refuses a missing partner', () => {
    expect(applyDealChange(book(), { kind: 'add', values: { customer: 'Northwind' } }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: expect.any(String) } });
  });

  it('refuses a negative value', () => {
    expect(applyDealChange(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'N', value: -1 } }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { value: COPY.NOT_NEGATIVE } });
  });

  it('ignores id, updatedAt and updatedBy in values and patches', () => {
    const added = ok(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'N', id: 'd_hack', updatedAt: EARLIER, updatedBy: 'Evil' } });
    expect(added.value.deals[0]).toMatchObject({ id: 'deal_new', updatedAt: NOW, updatedBy: 'Ruth' });
    const updated = ok(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { id: 'd_hack', updatedAt: EARLIER, updatedBy: 'Evil', nextStep: 'Call' } });
    expect(updated.value.deals[0]).toMatchObject({ id: 'd_aaaaaa', updatedAt: NOW, updatedBy: 'Ruth', nextStep: 'Call' });
  });

  it('sets closedOn to the stamp date when a deal is won without one', () => {
    const out = ok(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { status: 'won' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'won', closedOn: NOW.slice(0, 10) });
  });

  it('keeps a closedOn that comes with the change', () => {
    const out = ok(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { status: 'won', closedOn: '2026-10-01' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'won', closedOn: '2026-10-01' });
  });

  it('keeps the close date when another field of a closed deal changes', () => {
    const closed = deal({ status: 'lost', closedOn: '2026-09-01' });
    const out = ok(book(closed), { kind: 'update', id: 'd_aaaaaa', patch: { nextStep: 'Revisit' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'lost', closedOn: '2026-09-01' });
  });

  it('clears closedOn when a deal goes back to open', () => {
    const closed = deal({ status: 'won', closedOn: '2026-09-01' });
    const out = ok(book(closed), { kind: 'update', id: 'd_aaaaaa', patch: { status: 'open' } });
    expect(out.value.deals[0]).toMatchObject({ status: 'open', closedOn: null });
  });

  it('never moves a deal to another partner', () => {
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { partnerId: 'p_2' } }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { partnerId: COPY.DEAL_PARTNER_FIXED } });
  });

  it('returns a conflict when expectedUpdatedAt is not the row\'s', () => {
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { name: 'x' }, expectedUpdatedAt: NOW }, stamp()))
      .toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { name: 'x' }, expectedUpdatedAt: EARLIER }, stamp()).ok).toBe(true);
  });

  it('returns not_found for an unknown id', () => {
    expect(applyDealChange(book(deal()), { kind: 'update', id: 'd_zzzzzz', patch: {} }, stamp()))
      .toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(applyDealChange(book(deal()), { kind: 'delete', id: 'd_zzzzzz' }, stamp()))
      .toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
  });

  it('refuses to delete a deal from the CRM, and a CRM removal takes it; one that Desk made itself is not its to take', () => {
    const fromCrm = book(deal({ crmId: 'opp-1' }));
    expect(applyDealChange(fromCrm, { kind: 'delete', id: 'd_aaaaaa' }, stamp()))
      .toEqual({ ok: false, error: 'invalid', message: 'Remove it in Twenty, or clear its partner there.' });
    const out = applyDealChange(fromCrm, { kind: 'crmRemove', id: 'd_aaaaaa' }, stamp());
    expect(out.ok && out.value.deals).toEqual([]);
    expect(applyDealChange(book(deal()), { kind: 'crmRemove', id: 'd_aaaaaa' }, stamp())).toMatchObject({ ok: false, error: 'invalid' });
    expect(applyDealChange(fromCrm, { kind: 'crmRemove', id: 'd_zzzzzz' }, stamp())).toMatchObject({ ok: false, error: 'not_found' });
  });

  it('deletes a deal', () => {
    const out = ok(book(deal(), deal({ id: 'd_bbbbbb' })), { kind: 'delete', id: 'd_aaaaaa' });
    expect(out.value.deals.map((d) => d.id)).toEqual(['d_bbbbbb']);
  });
});

describe('applyDealChange: a deal’s stage', () => {
  /** A stamp late in the day (UTC), so its day is the stamp's own, not a time zone's. */
  const at = (day: string) => stamp({ now: `${day}T22:30:00.000Z` });
  /** Open at Registered since 1 Nov. */
  const START = deal();
  /** `from` after `patch` on `day`. */
  function moved(from: Deal, patch: Record<string, unknown>, day = '2026-12-03'): Deal {
    const out = applyDealChange(book(from), { kind: 'update', id: from.id, patch }, at(day));
    if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
    return out.value.deals[0]!;
  }

  it('an add starts at Registered, since the stamp’s day, whatever it was given', () => {
    const add = (values: Record<string, unknown>) => {
      const out = applyDealChange(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'Northwind', ...values } }, at('2026-12-03'));
      if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
      return out.value.deals[0]!;
    };
    expect(add({ stage: 'demo', stageSince: '2020-01-01' })).toMatchObject({ status: 'open', stage: 'registered', stageSince: '2026-12-03' });
    expect(add({ status: 'won', closedOn: '2026-11-30' })).toMatchObject({
      status: 'won', closedOn: '2026-11-30', stage: 'registered', stageSince: '2026-12-03',
    });
  });

  it('a new stage sets since to that day; the same stage, or another field, keeps it', () => {
    const demo = moved(START, { stage: 'demo' });
    expect(demo).toMatchObject({ status: 'open', stage: 'demo', stageSince: '2026-12-03' });
    expect(moved(demo, { stage: 'demo' }, '2026-12-05')).toMatchObject({ stage: 'demo', stageSince: '2026-12-03' });
    expect(moved(demo, { nextStep: 'x' }, '2026-12-05')).toMatchObject({ stage: 'demo', stageSince: '2026-12-03', nextStep: 'x' });
    // A stage may be skipped, and a deal moved back.
    const negotiation = moved(START, { stage: 'negotiation' }, '2026-12-05');
    expect(negotiation).toMatchObject({ status: 'open', stage: 'negotiation', stageSince: '2026-12-05' });
    expect(moved(negotiation, { stage: 'first_call' }, '2026-12-07')).toMatchObject({ status: 'open', stage: 'first_call', stageSince: '2026-12-07' });
  });

  it('won or lost keeps the stage and its day; back to open returns to it, since that day', () => {
    const demo = moved(START, { stage: 'demo' });
    const won = moved(demo, { status: 'won' }, '2026-12-10');
    expect(won).toMatchObject({ status: 'won', stage: 'demo', stageSince: '2026-12-03', closedOn: '2026-12-10' });
    expect(moved(won, { status: 'open' }, '2026-12-12')).toMatchObject({ status: 'open', stage: 'demo', stageSince: '2026-12-12', closedOn: null });
  });

  it('a stage without a status opens a won or lost deal at that stage', () => {
    const lost = deal({ status: 'lost', closedOn: '2026-12-01', stage: 'demo', stageSince: '2026-11-20' });
    expect(moved(lost, { stage: 'first_call' }, '2026-12-12')).toMatchObject({
      status: 'open', stage: 'first_call', stageSince: '2026-12-12', closedOn: null,
    });
  });

  it('a stage and Won together close it at that stage, and its day does not move', () => {
    expect(moved(START, { status: 'won', stage: 'negotiation' })).toMatchObject({
      status: 'won', stage: 'negotiation', stageSince: '2026-11-01', closedOn: '2026-12-03',
    });
  });

  it('a deal from before the stages keeps no stage and no day until one is picked', () => {
    const old = deal({ stage: null, stageSince: null });
    expect(moved(old, { nextStep: 'x' })).toMatchObject({ stage: null, stageSince: null, nextStep: 'x' });
    expect(moved(old, { stage: 'registered' })).toMatchObject({ stage: 'registered', stageSince: '2026-12-03' });
  });

  it('since is the app’s: a patch that sends one changes nothing', () => {
    expect(moved(START, { stageSince: '2020-01-01' })).toEqual({ ...START, updatedAt: '2026-12-03T22:30:00.000Z', updatedBy: 'Ruth' });
  });

  /** The refusal of an update whose stage is not one of the four. */
  const PICK = { ok: false, error: 'invalid', message: COPY.DEAL_STAGE_PICK, fieldErrors: { stage: COPY.DEAL_STAGE_PICK } };

  it('an unknown stage is refused at its field, and a lost deal stays lost', () => {
    expect(applyDealChange(book(START), { kind: 'update', id: START.id, patch: { stage: 'won' } }, at('2026-12-03'))).toEqual(PICK);
    const lost = deal({ status: 'lost', closedOn: '2026-12-01', stage: 'demo', stageSince: '2026-11-20' });
    const b = book(lost);
    expect(applyDealChange(b, { kind: 'update', id: lost.id, patch: { stage: 'Demo' } }, at('2026-12-03'))).toEqual(PICK);
    expect(b.deals).toEqual([lost]);
  });

  it('a stage of null is refused, and a won deal stays won with its Closed on', () => {
    const won = deal({ status: 'won', closedOn: '2026-12-01', stage: 'demo', stageSince: '2026-11-20' });
    // Nothing clears a stage: on an open deal, on a closed one, and with a status beside it.
    for (const [from, patch] of [[START, { stage: null }], [won, { stage: null }], [won, { status: 'won', stage: null }]] as const) {
      const b = book(from);
      expect(applyDealChange(b, { kind: 'update', id: from.id, patch }, at('2026-12-03')), JSON.stringify(patch)).toEqual(PICK);
      expect(b.deals).toEqual([from]);
    }
    // A batch with it writes nothing either.
    expect(applyDealChanges(book(won), [{ kind: 'update', id: won.id, patch: { nextStep: 'x' } }, { kind: 'update', id: won.id, patch: { stage: null } }], at('2026-12-03')))
      .toMatchObject({ ok: false, error: 'invalid', valid: 1, fieldErrors: { stage: COPY.DEAL_STAGE_PICK } });
    // The sentence names every stage.
    for (const label of Object.values(DEAL_STAGE_LABELS)) expect(COPY.DEAL_STAGE_PICK).toContain(label);
  });
});

describe('applyDealChange: a deal’s lead', () => {
  /** Open at Demo since 1 Nov, with a lead of its own: we lead this stage. */
  const OURS = deal({ stage: 'demo', lead: 'us' });
  function moved(from: Deal, patch: Record<string, unknown>): Deal {
    const out = applyDealChange(book(from), { kind: 'update', id: from.id, patch }, stamp());
    if (!out.ok) throw new Error(`${out.error}: ${out.message}`);
    return out.value.deals[0]!;
  }

  it('a lead holds for its stage', () => {
    expect(moved(OURS, { stage: 'negotiation' })).toMatchObject({ stage: 'negotiation', lead: null });
    expect(moved(OURS, { stage: 'negotiation', lead: 'partner' })).toMatchObject({ stage: 'negotiation', lead: 'partner' });
    expect(moved(OURS, { status: 'won' })).toMatchObject({ status: 'won', lead: null });
    expect(moved(OURS, { status: 'lost' })).toMatchObject({ status: 'lost', lead: null });
    // A won deal with a lead in the file (typed by hand), opened again: its new stage follows the agreement.
    const won = deal({ status: 'won', closedOn: '2026-11-20', stage: 'demo', lead: 'us' });
    expect(moved(won, { stage: 'demo' })).toMatchObject({ status: 'open', stage: 'demo', lead: null });
    expect(moved(won, { status: 'open' })).toMatchObject({ status: 'open', lead: null });
    // Another field, or the same stage again, keeps it; a lead may be set and cleared at its stage.
    expect(moved(OURS, { nextStep: 'Demo on Friday' })).toMatchObject({ stage: 'demo', lead: 'us', nextStep: 'Demo on Friday' });
    expect(moved(OURS, { stage: 'demo' })).toMatchObject({ stage: 'demo', lead: 'us' });
    expect(moved(OURS, { lead: 'together' })).toMatchObject({ stage: 'demo', lead: 'together' });
    expect(moved(OURS, { lead: null })).toMatchObject({ stage: 'demo', lead: null });
    // A deal from before the stages reads as Registered: picking Registered is no move.
    const old = deal({ stage: null, stageSince: null, lead: 'partner' });
    expect(moved(old, { stage: 'registered' })).toMatchObject({ stage: 'registered', lead: 'partner' });
  });

  it('won or lost takes no lead', () => {
    const won = deal({ status: 'won', closedOn: '2026-11-20', stage: 'demo' });
    const CLOSED = { ok: false, error: 'invalid', message: COPY.DEAL_LEAD_CLOSED, fieldErrors: { lead: COPY.DEAL_LEAD_CLOSED } };
    for (const [from, patch] of [
      [won, { lead: 'us' }], [deal({ ...won, status: 'lost' }), { lead: 'partner' }], [OURS, { status: 'won', lead: 'us' }],
      [OURS, { status: 'lost', lead: 'together' }],
    ] as const) {
      const b = book(from);
      expect(applyDealChange(b, { kind: 'update', id: from.id, patch }, stamp()), JSON.stringify(patch)).toEqual(CLOSED);
      expect(b.deals).toEqual([from]);
    }
    // A lead in the file of a won deal, typed by hand, never locks it: its other fields still save, and it can be cleared.
    const typed = deal({ ...won, lead: 'us' });
    expect(moved(typed, { nextStep: 'Ask for a reference' })).toMatchObject({ status: 'won', nextStep: 'Ask for a reference', lead: 'us' });
    expect(moved(typed, { lead: null })).toMatchObject({ status: 'won', lead: null });
    // Opened again with a lead for its new stage: taken.
    expect(moved(won, { stage: 'first_call', lead: 'partner' })).toMatchObject({ status: 'open', stage: 'first_call', lead: 'partner' });
    // A lead not one of the three is refused at its field.
    expect(applyDealChange(book(OURS), { kind: 'update', id: OURS.id, patch: { lead: 'boss' } }, stamp()))
      .toMatchObject({ ok: false, error: 'invalid', fieldErrors: { lead: expect.any(String) } });
  });

  it('an add drops a lead', () => {
    const out = applyDealChange(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'Northwind', lead: 'us' } }, stamp());
    expect(out.ok && out.value.deals[0]).toMatchObject({ stage: 'registered', lead: null });
  });
});

describe('applyDealChange: setNextStep (the partner’s owner, from their own page)', () => {
  /** Lena's open deal at Demo, of the reseller type p_res001. */
  const NORTHWIND = deal({
    partnerId: 'p_res001', partnerOwnerId: 'e_lena01', nextStep: 'Demo on Friday', value: 12000, ourOwner: 'Anna', stage: 'demo', stageSince: '2026-11-20',
  });
  const TAILSPIN = deal({ id: 'd_bbbbbb', customer: 'Tailspin', partnerId: 'p_fab001', partnerOwnerId: 'e_sara01' });
  const by = stamp({ actor: 'Lena Ortiz (by link)' });
  const change = (over: Partial<Extract<DealChange, { kind: 'setNextStep' }>> = {}): DealChange => ({
    kind: 'setNextStep', id: NORTHWIND.id, nextStep: '  Call on Monday ', expectedNextStep: 'Demo on Friday', partnerOwnerId: 'e_lena01',
    partnerIds: ['p_res001'], ...over,
  });

  it('writes the next step of the owner’s open deal and nothing else', () => {
    const out = applyDealChange(book(NORTHWIND, TAILSPIN), change(), by);
    expect(out).toMatchObject({ ok: true, entityId: NORTHWIND.id });
    if (!out.ok) return;
    expect(out.value.deals).toEqual([{ ...NORTHWIND, nextStep: 'Call on Monday', updatedAt: NOW, updatedBy: 'Lena Ortiz (by link)' }, TAILSPIN]);
  });

  it('refuses, writing nothing', () => {
    const won = { ...NORTHWIND, status: 'won', closedOn: '2026-11-20' } as const;
    const refusals: Array<[string, Deal, DealChange, Record<string, unknown>]> = [
      ['another owner', NORTHWIND, change({ partnerOwnerId: 'e_benk01' }), { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_YOURS }],
      ['no owner', { ...NORTHWIND, partnerOwnerId: null }, change(), { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_NOT_YOURS }],
      ['a won deal', won, change(), { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_CLOSED }],
      ['a lost deal', { ...won, status: 'lost' }, change(), { ok: false, error: 'invalid', message: COPY.PARTNER_NEXT_STEP_CLOSED }],
      ['another partner type', NORTHWIND, change({ partnerIds: ['p_ref001'] }), { ok: false, error: 'not_found', message: COPY.GONE }],
      ['no partner type', NORTHWIND, change({ partnerIds: [] }), { ok: false, error: 'not_found', message: COPY.GONE }],
      ['an unknown id', NORTHWIND, change({ id: 'd_zzzzzz' }), { ok: false, error: 'not_found', message: COPY.GONE }],
      ['a next step changed since', NORTHWIND, change({ expectedNextStep: 'Old' }), { ok: false, error: 'conflict', message: COPY.CONFLICT }],
      ['a next step changed since, by its spaces', NORTHWIND, change({ expectedNextStep: 'Demo on Friday ' }), { ok: false, error: 'conflict', message: COPY.CONFLICT }],
    ];
    for (const [name, from, c, expected] of refusals) {
      const b = book(from, TAILSPIN);
      expect(applyDealChange(b, c, by), name).toEqual(expected);
      expect(b.deals, name).toEqual([from, TAILSPIN]);
    }
    // Another company's deal in the same file: a person of Litware never reaches Fabrikam's, even by its id.
    expect(applyDealChange(book(NORTHWIND, TAILSPIN), change({ id: TAILSPIN.id, partnerOwnerId: 'e_sara01', expectedNextStep: '' }), by))
      .toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
  });

  it('holds the next step to 300 characters, after its spaces are trimmed', () => {
    const b = book(NORTHWIND);
    expect(applyDealChange(b, change({ nextStep: 'x'.repeat(301) }), by)).toMatchObject({
      ok: false, error: 'invalid', fieldErrors: { nextStep: COPY.DEAL_TOO_LONG(300) },
    });
    expect(b.deals).toEqual([NORTHWIND]);
    const out = applyDealChange(b, change({ nextStep: ` ${'x'.repeat(300)}  ` }), by);
    expect(out.ok && out.value.deals[0]!.nextStep).toBe('x'.repeat(300));
  });

  it('takes an empty next step, and one where there was none', () => {
    const emptied = applyDealChange(book(NORTHWIND), change({ nextStep: '   ' }), by);
    expect(emptied.ok && emptied.value.deals[0]!.nextStep).toBe('');
    const none = { ...NORTHWIND, nextStep: '' };
    const added = applyDealChange(book(none), change({ expectedNextStep: '' }), by);
    expect(added.ok && added.value.deals[0]).toEqual({ ...none, nextStep: 'Call on Monday', updatedAt: NOW, updatedBy: 'Lena Ortiz (by link)' });
  });

  it('remapDealChange leaves it as it is', () => {
    const c = change();
    expect(remapDealChange(c, { [NORTHWIND.id]: 'd_other1' })).toBe(c);
  });
});

describe('partnerNextStepBlock', () => {
  it('says why the partner’s owner may not change a deal’s next step, or null: they may', () => {
    const open = deal({ partnerOwnerId: 'e_lena01' });
    expect(partnerNextStepBlock(open, 'e_lena01')).toBeNull();
    expect(partnerNextStepBlock(open, 'e_benk01')).toBe('notYours');
    expect(partnerNextStepBlock({ ...open, partnerOwnerId: null }, 'e_lena01')).toBe('notYours');
    expect(partnerNextStepBlock({ ...open, status: 'won' }, 'e_lena01')).toBe('closed');
    expect(partnerNextStepBlock({ ...open, status: 'lost' }, 'e_lena01')).toBe('closed');
    // Not theirs comes first: a closed deal of someone else is not theirs.
    expect(partnerNextStepBlock({ ...open, status: 'won' }, 'e_benk01')).toBe('notYours');
  });
});

describe('applyDealChanges', () => {
  it('writes nothing when one change in three is bad', () => {
    const out = applyDealChanges(book(), [
      { kind: 'add', values: { partnerId: 'p_1', customer: 'A' } },
      { kind: 'add', values: { partnerId: 'p_1', customer: ' ' } },
      { kind: 'add', values: { partnerId: 'p_1', customer: 'C' } },
    ], stamp());
    expect(out).toMatchObject({ ok: false, error: 'invalid', valid: 1, fieldErrors: { customer: expect.any(String) } });
  });

  it('applies all and reports the ids; later changes follow a provisional id', () => {
    const out = applyDealChanges(book(), [
      { kind: 'add', values: { id: 'local', partnerId: 'p_1', customer: 'A' } },
      { kind: 'update', id: 'local', patch: { nextStep: 'Call' } },
    ], stamp(), (_kind, provisional) => `d_${provisional}`);
    expect(out).toMatchObject({ ok: true, entityIds: ['d_local', 'd_local'] });
    if (out.ok) expect(out.value.deals).toMatchObject([{ id: 'd_local', nextStep: 'Call' }]);
  });
});

describe('remapDealChange', () => {
  it('rewrites the target id and leaves adds alone', () => {
    const ids = { local: 'd_real' };
    expect(remapDealChange({ kind: 'update', id: 'local', patch: {} }, ids)).toEqual({ kind: 'update', id: 'd_real', patch: {} });
    expect(remapDealChange({ kind: 'delete', id: 'local' }, ids)).toEqual({ kind: 'delete', id: 'd_real' });
    const add: DealChange = { kind: 'add', values: { id: 'local' } };
    expect(remapDealChange(add, ids)).toBe(add);
  });
});

const crmValues = (over: Partial<CrmDealValues> = {}): CrmDealValues => ({
  partnerId: 'p_1', crmId: 'opp-1', customer: 'Northwind', customerWebsite: '', name: 'Rollout', value: 1000, status: 'open',
  stage: 'demo', stageSince: '2026-11-20', closedOn: null, ourOwner: 'Ruth', ...over,
});

describe('a deal from a CRM', () => {
  it('refuses a change to a field the CRM holds on a deal from the CRM', () => {
    const out = applyDealChange(book(deal({ id: 'd_aaaaaa', crmId: 'opp-1' })), { kind: 'update', id: 'd_aaaaaa', patch: { value: 5 } }, stamp());
    const message = COPY.CRM_HELD(CRM_NAMES.twenty);
    expect(message).toBe('Change this in Twenty.');
    expect(out).toEqual({ ok: false, error: 'invalid', message, fieldErrors: { value: message } });
  });

  it('still changes a Desk-only field on a deal from the CRM', () => {
    const out = applyDealChange(
      book(deal({ id: 'd_aaaaaa', crmId: 'opp-1' })),
      { kind: 'update', id: 'd_aaaaaa', patch: { nextStep: 'Call Tuesday', broughtBy: 'partner' } }, stamp(),
    );
    expect(out.ok && out.value.deals[0]).toMatchObject({ nextStep: 'Call Tuesday', broughtBy: 'partner' });
  });

  it('still changes a CRM-held field on a deal Desk holds', () => {
    const out = applyDealChange(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { value: 5 } }, stamp());
    expect(out.ok && out.value.deals[0]).toMatchObject({ value: 5 });
  });

  it('never takes a CRM id from a screen: an add and an update leave it alone', () => {
    const added = ok(book(), { kind: 'add', values: { partnerId: 'p_1', customer: 'A', crmId: 'opp-9' } });
    expect(added.value.deals[0]!.crmId).toBeNull();
    const updated = ok(book(deal()), { kind: 'update', id: 'd_aaaaaa', patch: { crmId: 'opp-9', nextStep: 'x' } });
    expect(updated.value.deals[0]).toMatchObject({ crmId: null, nextStep: 'x' });
  });

  it('adds a deal from the CRM with brought by not set yet', () => {
    const out = applyDealChange(book(), { kind: 'crmSet', values: crmValues({ crmId: 'opp-1' }) }, stamp());
    expect(out.ok && out.value.deals[0]).toMatchObject({
      id: 'deal_new', crmId: 'opp-1', broughtBy: 'unset', nextStep: '', lead: null, partnerOwnerId: null, updatedAt: NOW, updatedBy: 'Ruth',
    });
  });

  it('a crmSet on an existing deal keeps its Desk-only fields', () => {
    const existing = deal({ crmId: 'opp-1', nextStep: 'Call', broughtBy: 'us', lead: 'us', partnerOwnerId: 'e_abc123', value: 1, stage: 'demo' });
    const out = applyDealChange(book(existing), { kind: 'crmSet', id: 'd_aaaaaa', values: crmValues({ value: 9000, stage: 'demo', customer: 'Northwind Ltd' }) }, stamp());
    expect(out.ok && out.value.deals[0]).toMatchObject({
      id: 'd_aaaaaa', nextStep: 'Call', broughtBy: 'us', lead: 'us', partnerOwnerId: 'e_abc123', value: 9000, stage: 'demo', customer: 'Northwind Ltd',
      updatedAt: NOW,
    });
  });

  it('a crmSet clears the lead set for a stage once the CRM moves the deal on, closes it, or opens it again', () => {
    const at = (current: Partial<Deal>, values: Partial<CrmDealValues>) => {
      const out = applyDealChange(book(deal({ crmId: 'opp-1', lead: 'us', ...current })), { kind: 'crmSet', id: 'd_aaaaaa', values: crmValues(values) }, stamp());
      return out.ok ? out.value.deals[0]!.lead : out;
    };
    // A move to another stage: the deal follows the agreement again.
    expect(at({ stage: 'registered' }, { stage: 'demo' })).toBeNull();
    // Won or lost: a closed deal shows no lead.
    expect(at({ stage: 'demo' }, { status: 'won', stage: null, closedOn: '2026-11-25' })).toBeNull();
    expect(at({ stage: 'demo' }, { status: 'lost', stage: null, closedOn: '2026-11-25' })).toBeNull();
    // Opened again in the CRM: a lead kept on a won row by hand doesn't come back.
    expect(at({ status: 'won', stage: null, closedOn: '2026-11-25' }, { stage: 'demo' })).toBeNull();
    // The same stage: the lead stays.
    expect(at({ stage: 'demo' }, { stage: 'demo', value: 9000 })).toBe('us');
    // A deal at no stage shows Registered, so Registered is no move.
    expect(at({ stage: null }, { stage: 'registered' })).toBe('us');
  });

  it('a crmSet that moves the stage sets stageSince from the values, not from the stamp', () => {
    const out = applyDealChange(book(deal({ crmId: 'opp-1' })), { kind: 'crmSet', id: 'd_aaaaaa', values: crmValues({ stage: 'demo', stageSince: '2026-11-20' }) }, stamp());
    expect(out.ok && out.value.deals[0]).toMatchObject({ stage: 'demo', stageSince: '2026-11-20' });
  });

  it('refuses a crmSet for a deal that is gone, and one whose values do not fit', () => {
    expect(applyDealChange(book(), { kind: 'crmSet', id: 'd_zzzzzz', values: crmValues() }, stamp())).toMatchObject({ ok: false, error: 'not_found' });
    expect(applyDealChange(book(), { kind: 'crmSet', values: crmValues({ customer: ' ' }) }, stamp())).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('refuses to add a CRM deal a second time: two reads at once never show one deal twice', () => {
    const out = applyDealChange(book(deal({ crmId: 'opp-1' })), { kind: 'crmSet', values: crmValues({ crmId: 'opp-1' }) }, stamp());
    expect(out).toEqual({ ok: false, error: 'conflict', message: 'Updated elsewhere since you opened it' });
    // Gone first in the same batch, as a read moves a deal to another partner type: then it is added again.
    const moved = applyDealChanges(book(deal({ crmId: 'opp-1' })), [{ kind: 'crmRemove', id: 'd_aaaaaa' }, { kind: 'crmSet', values: crmValues({ crmId: 'opp-1' }) }], stamp());
    expect(moved.ok && moved.value.deals.map((d) => d.crmId)).toEqual(['opp-1']);
  });

  it('labels brought by', () => expect(DEAL_BROUGHT_BY_LABELS.unset).toBe('Not set yet'));

  it('links a Desk deal to a CRM id once', () => {
    const b = book(deal(), deal({ id: 'd_bbbbbb', crmId: 'opp-2' }));
    const linked = ok(b, { kind: 'crmLink', id: 'd_aaaaaa', crmId: 'opp-1' });
    expect(linked.entityId).toBe('d_aaaaaa');
    expect(linked.value.deals).toEqual([{ ...deal(), crmId: 'opp-1', updatedAt: NOW, updatedBy: 'Ruth' }, b.deals[1]]);
    // A second link: the deal is in the CRM already, linked elsewhere since the person looked (a conflict).
    expect(applyDealChange(linked.value, { kind: 'crmLink', id: 'd_aaaaaa', crmId: 'opp-3' }, stamp()))
      .toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    // A deal won or lost meanwhile is history: never linked.
    for (const status of ['won', 'lost'] as const) {
      const closed = book(deal({ status, stage: null, closedOn: '2026-11-25' }));
      expect(applyDealChange(closed, { kind: 'crmLink', id: 'd_aaaaaa', crmId: 'opp-1' }, stamp()), status)
        .toEqual({ ok: false, error: 'invalid', message: COPY.REGISTRATION_ONTO_CLOSED });
    }
    // A CRM deal another deal shows already.
    expect(applyDealChange(b, { kind: 'crmLink', id: 'd_aaaaaa', crmId: 'opp-2' }, stamp())).toEqual({ ok: false, error: 'conflict', message: COPY.CONFLICT });
    expect(applyDealChange(b, { kind: 'crmLink', id: 'd_zzzzzz', crmId: 'opp-1' }, stamp())).toEqual({ ok: false, error: 'not_found', message: COPY.GONE });
    expect(applyDealChange(b, { kind: 'crmLink', id: 'd_aaaaaa', crmId: '' }, stamp())).toMatchObject({ ok: false, error: 'invalid', fieldErrors: { crmId: expect.any(String) } });
  });

  it('names the connected CRM in its refusals when the change says which; Twenty when it doesn’t (fix wave F7)', () => {
    const fromCrm = book(deal({ crmId: 'opp-1' }));
    const held = COPY.CRM_HELD(CRM_NAMES.hubspot);
    expect(held).toBe('Change this in HubSpot.');
    expect(applyDealChange(fromCrm, { kind: 'update', id: 'd_aaaaaa', patch: { value: 5 }, crmName: CRM_NAMES.hubspot }, stamp()))
      .toEqual({ ok: false, error: 'invalid', message: held, fieldErrors: { value: held } });
    const remove = COPY.CRM_REMOVE_THERE(CRM_NAMES.hubspot);
    expect(remove).toBe('Remove it in HubSpot, or clear its partner there.');
    expect(applyDealChange(fromCrm, { kind: 'delete', id: 'd_aaaaaa', crmName: CRM_NAMES.hubspot }, stamp())).toEqual({ ok: false, error: 'invalid', message: remove });
    // Its name goes with a change a batch renames.
    expect(remapDealChange({ kind: 'delete', id: 'local', crmName: CRM_NAMES.hubspot }, { local: 'd_real' })).toEqual({ kind: 'delete', id: 'd_real', crmName: CRM_NAMES.hubspot });
  });

  it('changes and removes a CRM deal as a Desk deal with crmOff', () => {
    const fromCrm = book(deal({ crmId: 'opp-1' }));
    const updated = ok(fromCrm, { kind: 'update', id: 'd_aaaaaa', patch: { value: 5, stage: 'demo', crmId: null }, crmOff: true });
    // Its CRM id stays: a screen never sets it.
    expect(updated.value.deals[0]).toMatchObject({ value: 5, stage: 'demo', crmId: 'opp-1', updatedAt: NOW });
    expect(ok(fromCrm, { kind: 'delete', id: 'd_aaaaaa', crmOff: true }).value.deals).toEqual([]);
    // Without it, the refusals of a connected CRM.
    const held = COPY.CRM_HELD(CRM_NAMES.twenty);
    expect(applyDealChange(fromCrm, { kind: 'update', id: 'd_aaaaaa', patch: { value: 5 } }, stamp()))
      .toEqual({ ok: false, error: 'invalid', message: held, fieldErrors: { value: held } });
    expect(applyDealChange(fromCrm, { kind: 'delete', id: 'd_aaaaaa' }, stamp()))
      .toEqual({ ok: false, error: 'invalid', message: COPY.CRM_REMOVE_THERE(CRM_NAMES.twenty) });
    // The rules of every deal still hold.
    expect(applyDealChange(fromCrm, { kind: 'update', id: 'd_aaaaaa', patch: { partnerId: 'p_2' }, crmOff: true }, stamp()))
      .toMatchObject({ ok: false, fieldErrors: { partnerId: COPY.DEAL_PARTNER_FIXED } });
    expect(remapDealChange({ kind: 'delete', id: 'local', crmOff: true }, { local: 'd_real' })).toEqual({ kind: 'delete', id: 'd_real', crmOff: true });
  });
});
