import { describe, expect, it } from 'vitest';
import { openStage, stageChoiceOf, stageChoicePatch, STAGE_CHOICES, stageSinceOf } from './stages';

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
