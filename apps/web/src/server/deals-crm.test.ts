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
    expect(await dealsCrm(deps, anna, COMPANY, { crm: [] })).toMatchObject({ kind: 'twenty', name: 'Twenty', status: 'active', matched: true });
    await deps.crmConnections.disconnect(connection.id);
    expect(await dealsCrm(deps, anna, COMPANY, { crm: [] })).toBeNull();
  });

  it('names HubSpot by its kind, and its stages by the labels on the CRM tab', async () => {
    const deps = makeTestDeps({ companies: { u_anna: COMPANY } });
    const connection = await deps.crmConnections.save({ userId: 'u_anna', companyId: COMPANY, kind: 'hubspot', baseUrl: 'https://app.hubspot.com/contacts/1234567', key: 'pat-eu1-1234' });
    await deps.crmConnections.markMatched(connection.id, TEST_NOW);
    const stage = { id: 'cr_1', kind: 'stage' as const, crmId: '9001:11', crmName: 'Renewal due', desk: 'registered', updatedAt: TEST_NOW, updatedBy: 'Anna' };
    expect(await dealsCrm(deps, anna, COMPANY, { crm: [stage] })).toMatchObject({ kind: 'hubspot', name: 'HubSpot', stageLabels: { '9001:11': 'Renewal due' } });
  });
});
