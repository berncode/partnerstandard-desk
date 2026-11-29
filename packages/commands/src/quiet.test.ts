import { describe, expect, it } from 'vitest';
import type { Actor } from './actor';
import { changePartner, readPartners } from './partners';
import { readCompanyFacts } from './programs';
import { readQuietPartners } from './quiet';
import { readThisWeek } from './this-week';
import { makeTestDeps } from './testing';

const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const stranger: Actor = { kind: 'owner', userId: 'u2', displayName: 'Anna' };
const companyId = 'co_aaaaaaaaaa';

function value<T>(r: { ok: true; value: T } | { ok: false }): T {
  if (!r.ok) throw new Error(`expected ok, got ${JSON.stringify(r)}`);
  return r.value;
}

async function setup() {
  const deps = makeTestDeps({ companies: { u1: 'co_aaaaaaaaaa', u2: 'co_bbbbbbbbbb' } });
  await deps.companies.rename('u1', 'Halden');
  await readPartners(deps, owner, { companyId });
  await readCompanyFacts(deps, owner, { companyId });
  const change = async (c: Record<string, unknown>) => value(await changePartner(deps, owner, { companyId, change: c }));
  const accountId = (await change({ kind: 'add', entity: 'account', values: { company: 'Litware Group' } })).entityId!;
  const partnerId = (await change({ kind: 'add', entity: 'partner', values: { accountId, partnerType: 'reseller' } })).entityId!;
  const book = (await deps.directory.partnerBook(companyId))!;
  // Signed 120 days before today straight through the store: no event.
  const signed = await deps.partnerBooks.apply({ fileId: book.fileId }, { kind: 'markSigned', partnerId, signedDate: '2026-06-30' }, { now: '2026-06-30T08:00:00.000Z', actor: 'Hand' });
  if (!signed.ok) throw new Error('setup');
  return { deps, partnerId };
}

describe('readQuietPartners', () => {
  it('gives the same lines as This week\'s quiet', async () => {
    const { deps, partnerId } = await setup();
    const lines = value(await readQuietPartners(deps, owner, { companyId }));
    expect(lines.map((l) => l.partnerId)).toEqual([partnerId]);
    expect(lines).toEqual(value(await readThisWeek(deps, owner, { companyId })).quiet);
  });

  it('refuses another company\'s id, as readThisWeek does, and a bad one', async () => {
    const { deps } = await setup();
    expect(await readQuietPartners(deps, stranger, { companyId })).toEqual(await readThisWeek(deps, stranger, { companyId }));
    expect(await readQuietPartners(deps, stranger, { companyId })).toMatchObject({ ok: false });
    expect(await readQuietPartners(deps, owner, { companyId: 'nope' })).toMatchObject({ ok: false, error: 'invalid' });
  });

  it('gives an empty list to a company with no Partners file, and records no event', async () => {
    const empty = makeTestDeps({ companies: { u1: 'co_aaaaaaaaaa' } });
    expect(await readQuietPartners(empty, owner, { companyId })).toEqual({ ok: true, value: [] });
    const { deps } = await setup();
    deps.events.events.length = 0;
    value(await readQuietPartners(deps, owner, { companyId }));
    expect(deps.events.events).toEqual([]);
  });
});
