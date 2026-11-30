import { describe, expect, it } from 'vitest';
import type { CrmChoice } from './contract';
import { putChoices, sameChoiceLabel, sameChoices, sameFieldLabel } from './choice-merge';
import * as core from '../index';

const ACME: CrmChoice = { value: 'x1', label: 'Acme', hidden: false };
const OLD: CrmChoice = { value: 'x2', label: 'Old', hidden: true };
const NORTHWIND: CrmChoice = { value: 'a_k3m9x2', label: 'Northwind', hidden: false };

describe('the choice merge', () => {
  it('is core’s, for every CRM whose partners are choices', () => {
    expect(core.putChoices).toBe(putChoices);
    expect(core.sameChoices).toBe(sameChoices);
    expect(core.sameFieldLabel).toBe(sameFieldLabel);
    expect(core.sameChoiceLabel).toBe(sameChoiceLabel);
  });

  it('adds a new choice at the end, and keeps every other as it is and in its place', () => {
    const kept = [ACME, OLD];
    expect(putChoices(kept, [NORTHWIND])).toEqual([ACME, OLD, NORTHWIND]);
    // A copy: neither list changes.
    expect(kept).toEqual([ACME, OLD]);
    const next = putChoices(kept, []);
    expect(next).toEqual(kept);
    expect(next[0]).not.toBe(kept[0]);
  });

  it('changes a choice’s label and hidden flag by its value', () => {
    expect(putChoices([ACME, NORTHWIND], [{ ...NORTHWIND, label: 'Northwind Traders', hidden: true }]))
      .toEqual([ACME, { value: 'a_k3m9x2', label: 'Northwind Traders', hidden: true }]);
  });

  it('keeps labels unique trimmed and in any case, a hidden choice’s too (Ruling 32)', () => {
    // A new choice whose label is taken is left out: the same text, another case, spaces around it.
    const lower: CrmChoice = { value: 'a_3', label: 'acme ', hidden: false };
    const litware: CrmChoice = { value: 'a_4', label: 'Litware', hidden: false };
    expect(putChoices([ACME, OLD], [{ value: 'a_1', label: 'Acme', hidden: false }, { value: 'a_2', label: ' OLD', hidden: false }, lower, litware]))
      .toEqual([ACME, OLD, litware]);
    // A rename onto a taken label keeps the old label; its hidden flag still changes.
    expect(putChoices([ACME, OLD, litware], [{ ...litware, label: 'old', hidden: true }])).toEqual([ACME, OLD, { ...litware, hidden: true }]);
    // Its own label in another case is no other choice's: the rename goes through.
    expect(putChoices([ACME, OLD, litware], [{ ...litware, label: 'LITWARE' }])).toEqual([ACME, OLD, { ...litware, label: 'LITWARE' }]);
    // Labels taken earlier in the same list count too.
    expect(putChoices([], [NORTHWIND, { value: 'a_2', label: 'northwind', hidden: true }])).toEqual([NORTHWIND]);
  });

  it('says when nothing differs, order included', () => {
    expect(sameChoices([ACME, OLD], [{ ...ACME }, { ...OLD }])).toBe(true);
    expect(sameChoices([ACME, OLD], [OLD, ACME])).toBe(false);
    expect(sameChoices([ACME], [{ ...ACME, hidden: true }])).toBe(false);
    expect(sameChoices([ACME], [ACME, OLD])).toBe(false);
  });

  it('finds a choice label taken trimmed and in any case', () => {
    expect(sameChoiceLabel(' acme ', 'Acme')).toBe(true);
    expect(sameChoiceLabel('ACME', 'acme')).toBe(true);
    expect(sameChoiceLabel('Acme Group', 'Acme')).toBe(false);
  });

  it('finds a field label taken trimmed and in any case', () => {
    expect(sameFieldLabel(' partner ', 'Partner')).toBe(true);
    expect(sameFieldLabel('PARTNER', 'partner')).toBe(true);
    expect(sameFieldLabel('Partner Tech Win', 'Partner')).toBe(false);
  });
});
