import { describe, expect, it } from 'vitest';
import { newCompanyFacts } from '../programs/new-program';
import { DEFAULT_REGISTRATION_RULES } from '../deals/registrations';
import { PERSON_ROLES } from './types';
import {
  decodeAccess, encodeAccess, OFFERED_ACCESS, PARTNER_ACCESS, registerBlock, startingAccess,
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
