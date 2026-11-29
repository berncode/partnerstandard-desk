import type { Actor } from '@partner-desk/commands';
import { makeTestDeps, TEST_NOW } from '@partner-desk/commands/testing';
import { describe, expect, it } from 'vitest';
import { dealsCrm } from './deals-crm';

const COMPANY = 'co_aaaaaaaaaa';
const anna: Actor = { kind: 'owner', userId: 'u_anna', displayName: 'Anna' };

describe('dealsCrm', () => {
  it('is the connected CRM, and null before a connection and once it is disconnected (the list is as without a CRM)', async () => {
    const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
    expect(await dealsCrm(deps, anna, COMPANY, { crm: [] })).toBeNull();
    const connection = await deps.crmConnections.save({ userId: 'u_anna', companyId: COMPANY, kind: 'twenty', baseUrl: 'https://crm.example.com', key: 'k-1234' });
    await deps.crmConnections.markMatched(connection.id, TEST_NOW);
    expect(await dealsCrm(deps, anna, COMPANY, { crm: [] })).toMatchObject({ name: 'Twenty', status: 'active', matched: true });
    await deps.crmConnections.disconnect(connection.id);
    expect(await dealsCrm(deps, anna, COMPANY, { crm: [] })).toBeNull();
  });
});
