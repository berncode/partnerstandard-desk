// The content in packages/method, checked against the domain. The other content checks live in
// packages/method/src/maps/content.test.ts.
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  OPERATING_MODELS, OPERATING_MODEL_ORDER, PARTNER_TYPES, STAGES, buildSamplePlan, buildSampleRecord, starterActivities, suggestedMilestones,
  type ModelNumberKey, type StarterCategory, type StarterSide,
} from '@partner-desk/method';
import { DEAL_SCORE_KEYS, PERCENT_KEYS } from '../reviews/scorecard';
import { SCORE_KEYS, type ScoreKey } from '../reviews/types';
import { computeHealth } from './derived';
import { joinPlan } from './join';
import { MAP_ENTITY_SCHEMAS as ENTITY_SCHEMAS, mapInfoSchema, planInfoSchema } from './schemas';
import { TODAY } from './test-builders';
import { ACTIVITY_SIDES, CATEGORIES, type ActivitySide, type Category, type MapPlan, type MapRecord } from './types';
import { findReferenceIssues } from './validate';

describe('starter activities', () => {
  it('offers at least three distinct, valid starters for every partner type and stage', () => {
    for (const type of PARTNER_TYPES) {
      for (const stage of STAGES) {
        const starters = starterActivities(type, stage);
        expect(starters.length, `${type}/${stage}`).toBeGreaterThanOrEqual(3);
        expect(new Set(starters.map((s) => s.title)).size).toBe(starters.length);
        for (const s of starters) {
          expect(CATEGORIES).toContain(s.category);
          expect(ACTIVITY_SIDES).toContain(s.side);
        }
      }
    }
  });
});

describe('suggested milestones', () => {
  // A guard that passes before the method's code exists (the extra argument is ignored): it holds the closing of a
  // review to the one milestone every category ends with.
  it('ends every type’s first milestones with the one closing a review marks', () => {
    for (const type of PARTNER_TYPES) {
      expect(suggestedMilestones('2026-10-01', type).at(-1)!.name, type).toBe(suggestedMilestones('2026-10-01').at(-1)!.name);
    }
  });
});

describe('sample plan', () => {
  // Typed as the stored MAP: the method package builds it without importing core.
  const plan: MapPlan = buildSamplePlan(TODAY);
  const record: MapRecord = buildSampleRecord(TODAY);
  const joined = joinPlan(plan, record, TODAY);

  it('is valid and fully linked', () => {
    expect(mapInfoSchema.safeParse(plan.info).success).toBe(true);
    expect(planInfoSchema.safeParse(joined.info).success).toBe(true);
    const groups = [
      ['objective', plan.objectives], ['activity', plan.activities], ['person', plan.people],
      ['milestone', plan.milestones], ['exitTrigger', plan.exitTriggers],
    ] as const;
    for (const [entity, items] of groups) {
      for (const item of items) expect(ENTITY_SCHEMAS[entity].safeParse(item).success, `${entity} ${item.id}`).toBe(true);
    }
    expect(findReferenceIssues(plan)).toEqual([]);
  });

  it('shows one realistic risk: a blocked partner activity', () => {
    expect(computeHealth({ plan: joined, today: TODAY, lastEventAt: null })).toEqual({
      health: 'at_risk',
      reasons: [{ kind: 'overdue', activityId: 'a_sample4', days: 14 }],
    });
  });

  it('has objectives on both sides', () => {
    expect(plan.objectives.filter((o) => o.side === 'us').length).toBeGreaterThan(0);
    expect(plan.objectives.filter((o) => o.side === 'partner').length).toBeGreaterThan(0);
  });
});

describe('the method package’s words for the domain', () => {
  it('names the same categories and sides as the domain', () => {
    expectTypeOf<StarterCategory>().toEqualTypeOf<Category>();
    expectTypeOf<StarterSide>().toEqualTypeOf<ActivitySide>();
    expect([...CATEGORIES].sort()).toEqual(['marketing', 'other', 'product', 'sales']);
  });

  // The method package names its numbers in plain words of its own: this keeps them the scorecard's keys.
  it('the models’ number keys are scorecard keys, their shares none', () => {
    const lines = OPERATING_MODEL_ORDER.flatMap((c) => OPERATING_MODELS[c].scorecard);
    const numbers = new Set<string>(lines.filter((l) => l.kind === 'number').map((l) => l.key));
    const keys: readonly string[] = SCORE_KEYS;
    for (const key of numbers) expect(keys, key).toContain(key);
    for (const share of lines.filter((l) => l.kind === 'share')) expect(keys, share.key).not.toContain(share.key);
    // And the other way: every key is a model's number, a deal or money number, or Would recommend us.
    expect(new Set([...numbers, ...DEAL_SCORE_KEYS, 'recommend'])).toEqual(new Set(SCORE_KEYS));
    // [builder's call] `toExtend`, expect-type's name for the check `toMatchTypeOf` made (deprecated). Costs if wrong: none.
    expectTypeOf<ModelNumberKey>().toExtend<ScoreKey>();
    expect(PERCENT_KEYS).toEqual(['deliverySatisfaction', 'integrationUptime']);
  });
});
