import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CHECK_LIMITS, QUIET_DAYS } from '@partner-desk/core';
import { COPY, GUIDE_PAGES, GUIDE_SECTIONS } from '@partner-desk/copy';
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

describe('the guide’s paper partnership watch', () => {
  // The copy package knows no core, so the guide writes the 90 out: this keeps it QUIET_DAYS.
  it('says the days the watch uses, as the fifth check of the Overview', () => {
    const fifth = GUIDE_SECTIONS.find((s) => s.id === 'overview')!.appDoes[4]!;
    expect(fifth).toContain(`${QUIET_DAYS} days`);
    expect(fifth).toContain(`**${COPY.WEEK_QUIET}**`);
  });
  it('tells This week’s list, its three buttons and the Partners filter', () => {
    const text = GUIDE_SECTIONS.find((s) => s.id === 'this-week')!;
    const all = [text.why, ...text.steps, ...text.appDoes].join('\n');
    for (const name of [COPY.WEEK_QUIET, COPY.WEEK_QUIET_ADD_STEP, COPY.WEEK_QUIET_SCHEDULE, COPY.WEEK_QUIET_EXIT, COPY.FILTER_NO_ACTIVITY]) {
      expect(all).toContain(`**${name}**`);
    }
    // The rule's own line, not the whole section: the filter's name ("No activity for 90 days") has the number too.
    const rule = text.appDoes.find((line) => line.startsWith(`**${COPY.WEEK_QUIET}**`));
    expect(rule).toBeDefined();
    expect(rule!.replaceAll(`**${COPY.WEEK_QUIET}**`, '')).toContain(`${QUIET_DAYS} days`);
    expect(all).not.toContain('four lists');
  });
});
