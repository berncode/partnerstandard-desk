import { describe, expect, it } from 'vitest';
import { DEFAULT_REGISTRATION_RULES } from '@partner-desk/core';
import type { Actor } from './actor';
import { readCompanyFacts, saveCompanyFacts } from './programs';
import { factsRules } from './shared';
import { makeTestDeps } from './testing';

const COMPANY = 'co_test000001';
const owner: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };
const owns = (entry: { ownerUserId: string }) => entry.ownerUserId === 'u_anna';
const defaults = { rules: DEFAULT_REGISTRATION_RULES, currency: null };

async function withFacts(protect = 60) {
  const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
  const read = await readCompanyFacts(deps, owner, { companyId: COMPANY });
  if (!read.ok) throw new Error('setup');
  const facts = read.value.value;
  const saved = await saveCompanyFacts(deps, owner, {
    companyId: COMPANY, facts: { ...facts, rules: { ...facts.rules, protect } }, base: facts, expectedUpdatedAt: facts.updatedAt || null,
  });
  if (!saved.ok) throw new Error('setup');
  deps.events.events.length = 0;
  return deps;
}

describe('factsRules', () => {
  it('reads the rules and the currency of Company facts', async () => {
    const deps = await withFacts(60);
    expect(await factsRules(deps, COMPANY, owns)).toEqual({ rules: { protect: 60, extend: 30, answer: 48, conflict: 'first' }, currency: 'EUR' });
  });

  it('answers the defaults without a Company facts file, and makes none and records nothing', async () => {
    const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
    expect(await factsRules(deps, COMPANY, owns)).toEqual(defaults);
    expect(await deps.directory.companyFacts(COMPANY)).toBeNull();
    expect(deps.events.events).toEqual([]);
  });

  it('answers the defaults when owns refuses the file', async () => {
    const deps = await withFacts();
    expect(await factsRules(deps, COMPANY, () => false)).toEqual(defaults);
  });

  it('answers the defaults when the read fails, or throws', async () => {
    const failing = await withFacts();
    failing.companyFacts.read = async () => ({ ok: false, error: 'file_not_found', message: 'gone' });
    expect(await factsRules(failing, COMPANY, owns)).toEqual(defaults);
    const throwing = await withFacts();
    throwing.companyFacts.read = async () => { throw new Error('boom'); };
    expect(await factsRules(throwing, COMPANY, owns)).toEqual(defaults);
    const lookup = await withFacts();
    lookup.directory.companyFacts = async () => { throw new Error('boom'); };
    expect(await factsRules(lookup, COMPANY, owns)).toEqual(defaults);
  });
});
