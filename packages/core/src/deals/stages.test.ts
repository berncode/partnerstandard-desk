import { describe, expect, it } from 'vitest';
import type { Deal } from './types';
import { openByStage, openStage, stageChoiceOf, stageChoicePatch, STAGE_CHOICES, stageSinceOf, withShownStage } from './stages';

describe('openStage', () => {
  it('openStage: an open deal’s own stage, else the first; none while won or lost', () => {
    expect(openStage({ status: 'open', stage: 'demo' })).toBe('demo');
    expect(openStage({ status: 'open', stage: null })).toBe('registered');
    expect(openStage({ status: 'won', stage: 'demo' })).toBeNull();
    expect(openStage({ status: 'lost', stage: null })).toBeNull();
  });
});

describe('stageSinceOf', () => {
  it('stageSinceOf: an open deal’s day, none once won or lost, none when not known', () => {
    expect(stageSinceOf({ status: 'open', stageSince: '2026-12-03' })).toBe('2026-12-03');
    expect(stageSinceOf({ status: 'won', stageSince: '2026-12-03' })).toBeNull();
    expect(stageSinceOf({ status: 'open', stageSince: null })).toBeNull();
  });
});

describe('the row’s stage choices', () => {
  it('STAGE_CHOICES: the four stages in order, then won and lost', () => {
    expect([...STAGE_CHOICES]).toEqual(['registered', 'first_call', 'demo', 'negotiation', 'won', 'lost']);
  });
  it('stageChoiceOf: the open stage, the first for none, else the status', () => {
    expect(stageChoiceOf({ status: 'open', stage: 'demo' })).toBe('demo');
    expect(stageChoiceOf({ status: 'open', stage: null })).toBe('registered');
    expect(stageChoiceOf({ status: 'won', stage: 'demo' })).toBe('won');
    expect(stageChoiceOf({ status: 'lost', stage: null })).toBe('lost');
  });
  it('stageChoicePatch: a stage opens the deal at it; won and lost send the status alone', () => {
    expect(stageChoicePatch('demo')).toEqual({ status: 'open', stage: 'demo' });
    expect(stageChoicePatch('won')).toEqual({ status: 'won' });
    expect(stageChoicePatch('lost')).toEqual({ status: 'lost' });
  });
});

describe('openByStage', () => {
  const d = (id: string, over: Partial<Deal>): Deal => ({
    id, partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: '', value: null, status: 'open', stage: null, stageSince: null,
    closedOn: null, broughtBy: 'partner', ourOwner: '', partnerOwnerId: null, nextStep: '', lead: null, crmId: null, updatedAt: '2026-10-01T09:00:00.000Z', updatedBy: 'Sam', ...over,
  });
  it('openByStage: four columns in order, open deals only, none reads as the first, each newest first', () => {
    const deals = [
      d('d_old001', { stage: 'demo', updatedAt: '2026-10-01T09:00:00.000Z' }),
      d('d_none01', { stage: null }),
      d('d_won001', { status: 'won', stage: 'demo', closedOn: '2026-10-02' }),
      d('d_lost01', { status: 'lost', stage: 'demo', closedOn: '2026-10-02' }),
      d('d_new001', { stage: 'demo', updatedAt: '2026-11-01T09:00:00.000Z' }),
    ];
    const columns = openByStage(deals);
    expect(columns.map((c) => c.stage)).toEqual(['registered', 'first_call', 'demo', 'negotiation']);
    expect(columns.map((c) => c.deals.map((x) => x.id))).toEqual([['d_none01'], [], ['d_new001', 'd_old001'], []]);
  });
});

describe('withShownStage', () => {
  const deal = (over: Partial<Deal>): Deal => ({
    id: 'd_one001', partnerId: 'p_1', customer: 'Northwind', customerWebsite: '', name: 'Pilot', value: 5000, status: 'open', stage: null, stageSince: '2026-12-03',
    closedOn: null, broughtBy: 'partner', ourOwner: 'Ruth', partnerOwnerId: null, nextStep: 'Call', lead: null, crmId: null, updatedAt: '2026-10-01T09:00:00.000Z', updatedBy: 'Sam', ...over,
  });
  it('withShownStage: an open deal with no stage shows the first, with its day as stored', () => {
    const open = deal({});
    expect(withShownStage(open)).toEqual({ ...open, stage: 'registered', stageSince: '2026-12-03' });
  });
  it('withShownStage: a won or lost deal shows no stage and no day, and every other field stays', () => {
    const won = deal({ status: 'won', stage: 'demo', closedOn: '2026-12-05' });
    expect(withShownStage(won)).toEqual({ ...won, stage: null, stageSince: null });
    const lost = deal({ status: 'lost', stage: null, closedOn: '2026-12-05' });
    expect(withShownStage(lost)).toEqual({ ...lost, stage: null, stageSince: null });
  });
  it('withShownStage: an open deal at a stage keeps it and does not change its input', () => {
    const open = deal({ stage: 'demo' });
    expect(withShownStage(open).stage).toBe('demo');
    expect(open.stage).toBe('demo');
  });
});
