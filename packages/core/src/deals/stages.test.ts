import { describe, expect, it } from 'vitest';
import { openStage, stageSinceOf } from './stages';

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
