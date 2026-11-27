import { describe, expect, it } from 'vitest';
import { newCompanyFacts } from '../programs/new-program';
import { DEFAULT_REGISTRATION_RULES } from '../deals/registrations';
import { PERSON_ROLES } from './types';
import {
  decodeAccess, encodeAccess, OFFERED_ACCESS, PARTNER_ACCESS, registerBlock, sharedDealsViewers, startingAccess, VIEW_KINDS, viewKindsOf,
} from './partner-access';

describe('startingAccess', () => {
  it("follows the spec's table", () => {
    expect(startingAccess('seller')).toEqual(['registerDeals']);
    expect(startingAccess('contact')).toEqual(['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries']);
    expect(startingAccess('sponsor')).toEqual(['businessCase', 'reviewSummaries']);
  });
  it('answers offered kinds only, for every role', () => {
    for (const role of PERSON_ROLES) for (const kind of startingAccess(role)) expect(OFFERED_ACCESS).toContain(kind);
  });
  it('offers every kind', () => {
    expect(OFFERED_ACCESS).toEqual(PARTNER_ACCESS);
  });
  it('keeps all four kinds in the data model', () => {
    expect(PARTNER_ACCESS).toEqual(['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries']);
  });
});

describe('viewKindsOf', () => {
  it('lists the menu in VIEW_KINDS order, from the ticks and the plan', () => {
    expect(VIEW_KINDS).toEqual(['deals', 'plan', 'cases', 'reviews']);
    expect(viewKindsOf(['registerDeals'], false)).toEqual(['deals']);
    expect(viewKindsOf(['sharedDeals'], true)).toEqual(['deals', 'plan']);
    expect(viewKindsOf(['reviewSummaries', 'businessCase'], false)).toEqual(['cases', 'reviews']);
    expect(viewKindsOf([], true)).toEqual(['plan']);
    expect(viewKindsOf([], false)).toEqual([]);
  });
  it('shows Deals once for both of its ticks, and every kind for all four with a plan', () => {
    expect(viewKindsOf(['registerDeals', 'sharedDeals'], false)).toEqual(['deals']);
    expect(viewKindsOf(PARTNER_ACCESS, true)).toEqual(['deals', 'plan', 'cases', 'reviews']);
  });
});

describe('sharedDealsViewers', () => {
  // People order: Lena, then Ben, of Litware; Sara is Fabrikam's.
  const people = [
    { id: 'e_lena01', accountId: 'a_lit001', name: 'Lena Ortiz' },
    { id: 'e_benk01', accountId: 'a_lit001', name: 'Ben Kim' },
    { id: 'e_sara01', accountId: 'a_fab001', name: 'Sara Diaz' },
  ];
  it('names the account’s people whose link ticks See all shared deals, in People order', () => {
    expect(sharedDealsViewers(people, 'a_lit001', [
      { personId: 'e_benk01', access: ['sharedDeals'], opens: true }, { personId: 'e_lena01', access: ['registerDeals'], opens: true }, { personId: 'e_sara01', access: ['sharedDeals'], opens: true },
    ])).toEqual(['Ben Kim']);
    expect(sharedDealsViewers(people, 'a_lit001', [
      { personId: 'e_benk01', access: ['sharedDeals'], opens: true }, { personId: 'e_lena01', access: ['registerDeals', 'sharedDeals'], opens: true },
    ])).toEqual(['Lena Ortiz', 'Ben Kim']);
  });
  it('no link, nobody', () => {
    expect(sharedDealsViewers(people, 'a_lit001', [])).toEqual([]);
  });
  it('a link that does not open the person’s page names nobody, whatever it ticks', () => {
    expect(sharedDealsViewers(people, 'a_lit001', [
      { personId: 'e_benk01', access: ['sharedDeals'], opens: false }, { personId: 'e_lena01', access: ['sharedDeals'], opens: true },
    ])).toEqual(['Lena Ortiz']);
  });
  it('a link of somebody no longer in People names nobody', () => {
    expect(sharedDealsViewers(people, 'a_lit001', [{ personId: 'e_gone01', access: ['sharedDeals'], opens: true }])).toEqual([]);
  });
});

describe('encodeAccess and decodeAccess', () => {
  it('writes kinds once, in the fixed order', () => {
    expect(encodeAccess(['businessCase', 'registerDeals', 'registerDeals'])).toBe('registerDeals,businessCase');
  });
  it('reads kinds it knows and skips the rest', () => {
    expect(decodeAccess('registerDeals, maybe,,businessCase')).toEqual(['registerDeals', 'businessCase']);
    expect(decodeAccess('')).toEqual([]);
  });
});

describe('registerBlock', () => {
  const live = { signedDate: '2026-10-01', stage: 'growth', closed: null } as const;
  it('lets a signed, live partner register', () => {
    expect(registerBlock(live)).toBeNull();
  });
  it('blocks a partner that is not signed', () => {
    expect(registerBlock({ ...live, signedDate: null })).toBe('notSigned');
  });
  it('blocks a closed partner and one in exit', () => {
    expect(registerBlock({ ...live, closed: 'no' })).toBe('ended');
    expect(registerBlock({ ...live, closed: 'not_now' })).toBe('ended');
    expect(registerBlock({ ...live, stage: 'exit' })).toBe('ended');
  });
  it('says ended, not "not signed", for a closed or exited partner that was never signed', () => {
    expect(registerBlock({ ...live, signedDate: null, closed: 'no' })).toBe('ended');
    expect(registerBlock({ ...live, signedDate: null, closed: 'not_now' })).toBe('ended');
    expect(registerBlock({ ...live, signedDate: null, stage: 'exit' })).toBe('ended');
  });
});

describe('DEFAULT_REGISTRATION_RULES', () => {
  it('is what a new Company facts file holds', () => {
    const { protect, extend, answer, conflict } = newCompanyFacts('co_test000001').rules;
    expect(DEFAULT_REGISTRATION_RULES).toEqual({ protect, extend, answer, conflict });
  });
});
