import { describe, expect, it } from 'vitest';
import { COPY, copyFor, DATABASE_COPY } from './copy';

describe('copyFor (plan 13, task 12)', () => {
  it('gives Google’s and memory’s screens COPY itself, unchanged', () => {
    expect(copyFor('google')).toBe(COPY);
    expect(copyFor('memory')).toBe(COPY);
  });

  it('gives a company server its own texts for what speaks of Drive, and COPY for everything else', () => {
    const words = copyFor('database');
    expect(words.OPEN_IN_SHEETS).toBe('Download as a spreadsheet');
    expect(words.PROG_DELETE_TEXT('Reseller')).toBe('Reseller goes to the trash, where an admin can restore it later.');
    expect(copyFor('database')).toBe(words);
    expect(words.CANCEL).toBe(COPY.CANCEL);
  });

  it('says the links stop working without an "either way", since a company server offers only the trash', () => {
    const words = copyFor('database');
    expect(words.ITEMS_LINKS_OFF(1)).toBe('Its links stop working.');
    expect(words.CASES_LINKS_OFF(2)).toBe('Their share links stop working.');
    expect(words.CASES_TRASH_HINT(1)).toBe('It can come back from the trash only with its partner type.');
  });

  it('gives Settings one intro on both editions: it names no storage (design issue 31)', () => {
    expect(Object.hasOwn(DATABASE_COPY, 'SETTINGS_INTRO')).toBe(false);
    expect(copyFor('database').SETTINGS_INTRO).toBe(COPY.SETTINGS_INTRO);
  });

  it('says a company server’s sign-in in its own words on the integrations page', () => {
    const words = copyFor('database');
    expect(words.INTEGRATION_GOOGLE_SIGN_IN_TEXT).toBe('Sign in with your Google account.');
    expect(words.INTEGRATION_GOOGLE_SIGN_IN_INTRO).toBe('Your company turned on Google sign-in for this server. There is nothing to set up.');
    expect(COPY.INTEGRATION_GOOGLE_SIGN_IN_TEXT).toBe('One Google sign-in for all PartnerStandard tools.');
  });

  it('only replaces texts COPY has, and never says Google, Drive or Sheets, nor uses an em dash', () => {
    for (const [key, value] of Object.entries(DATABASE_COPY)) {
      expect(Object.hasOwn(COPY, key)).toBe(true);
      // A function text is tried with one and with many, so both its branches are read.
      const texts = typeof value === 'function' ? [1, 2, 'Acme'].map((arg) => (value as (a: unknown) => string)(arg)) : [value];
      // Sign-in is Google's even on a company server (a company can turn it on), so its two texts may say Google; storage words never do.
      const signIn = key.startsWith('INTEGRATION_GOOGLE_SIGN_IN');
      for (const text of texts) expect(text, key).not.toMatch(signIn ? /Drive|Sheets|—/ : /Google|Drive|Sheets|—/);
    }
  });
});
