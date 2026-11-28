import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CHECK_LIMITS } from '@partner-desk/core';
import { GUIDE_PAGES, GUIDE_SECTIONS } from '@partner-desk/copy';
import { describe, expect, it } from 'vitest';

describe('the guide’s page links', () => {
  it.each([...GUIDE_PAGES])('%s is a page of the app', (page) => {
    expect(existsSync(join(__dirname, '..', 'app', '(signed-in)', page, 'page.tsx'))).toBe(true);
  });
});

describe('the guide’s checks', () => {
  // The copy package knows no core, so the guide writes the Overview's limits out: this keeps them the checks' own.
  it('say the limits the Overview’s checks use', () => {
    const [market, hypothesis, signed, target] = GUIDE_SECTIONS.find((s) => s.id === 'overview')!.appDoes;
    expect(market).toContain(`where ${CHECK_LIMITS.marketReached} or more partners reached`);
    expect(hypothesis).toContain(`that ${CHECK_LIMITS.hypothesisReviews} or more reviews in the period`);
    expect(CHECK_LIMITS.activationShare).toBe(0.5);
    expect(signed).toContain(`fewer than half of the partners signed ${CHECK_LIMITS.activationDays} days ago or more`);
    expect(CHECK_LIMITS.targetShare).toBe(0.5);
    expect(target).toContain(`where ${CHECK_LIMITS.targetReviews} or more reviews held in the period`);
    expect(target).toContain('more than half of them won fewer');
    const programs = GUIDE_SECTIONS.find((s) => s.id === 'programs')!.appDoes.join('\n');
    expect(programs).toContain(`no deal after ${CHECK_LIMITS.activationDays} days`);
  });
});
