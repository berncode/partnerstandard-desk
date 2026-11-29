// The program catalog's data lives in packages/method (owner, 2026-11-10: method content, CC BY 4.0). Pinned here so a
// change to it is seen and reviewed, not taken in passing.
import { describe, expect, it } from 'vitest';
import { PRODUCT_ONLY_BENEFITS } from '@partner-desk/method';
import {
  BADGE_URL, BENEFITS, CERTIFICATE_URL, GROUPS, KIND, MODELS, OUT, PLURAL, PREF_REQ, PROGRAM_TYPES, TYPE_DESC, WHO_INVOICES, benefitsFor, defaultName,
} from './catalog';

describe('the program catalog', () => {
  it('holds the same data as before it moved to the method package', () => {
    expect({ TYPE_DESC, PLURAL, GROUPS, OUT, KIND, PROGRAM_TYPES, WHO_INVOICES, MODELS, BENEFITS, PREF_REQ, CERTIFICATE_URL, BADGE_URL }).toMatchSnapshot();
  });

  it('covers technology and integration partners, and leaves data and OEM out', () => {
    expect(PROGRAM_TYPES).toContain('technology');
    expect(PROGRAM_TYPES).toContain('integration');
    expect(PROGRAM_TYPES).not.toContain('data');
    expect(PROGRAM_TYPES).not.toContain('oem');
    expect(Object.keys(OUT)).toEqual(['oem', 'data', 'other']);
  });

  it('offers the five product benefits to product programs only', () => {
    const keys = (type: Parameters<typeof benefitsFor>[0]) => benefitsFor(type).flatMap((g) => g.items.map(([k]) => k));
    const all = BENEFITS.flatMap((g) => g.items.map(([k]) => k));
    expect(all).toHaveLength(24);
    expect(keys('technology')).toEqual(all);
    expect(keys('integration')).toEqual(all);
    const today = all.filter((k) => !(PRODUCT_ONLY_BENEFITS as readonly string[]).includes(k));
    expect(today).toHaveLength(19);
    expect(keys('reseller')).toEqual(today);
    expect(keys('reseller').some((k) => (PRODUCT_ONLY_BENEFITS as readonly string[]).includes(k))).toBe(false);
  });

  it('names a product program by its type', () => {
    expect(defaultName('technology', 'Contoso')).toBe('Contoso Technology Program');
    expect(defaultName('integration', 'Contoso')).toBe('Contoso Integration Program');
  });
});
