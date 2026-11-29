import { describe, expect, it } from 'vitest';
import { personOf, type Actor } from './actor';
import { record, UNRECORDED_COMMANDS } from './result';
import { makeTestDeps } from './testing';

const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const agent: Actor = { kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level: 'change', via: { kind: 'app', clientId: 'c_claude' } };

describe('record', () => {
  it('records no read, for an agent or a person (owner, 2026-11-14)', async () => {
    const deps = makeTestDeps();
    await record(deps, agent, 'partners.read', 'f1', ['p1']);
    await record(deps, owner, 'partners.read', 'f1', ['p1']);
    await record(deps, owner, 'maps.notifyRead', 'f1', ['m1']);
    await record(deps, owner, 'files.export', 'f1', []);
    expect(deps.events.events).toHaveLength(0);
  });
  it('keeps a change command for an agent', async () => {
    const deps = makeTestDeps();
    await record(deps, agent, 'partners.change', 'f1', ['p1']);
    expect(deps.events.events.map((e) => [e.command, e.actorKind])).toEqual([['partners.change', 'agent']]);
  });
  it('record writes the proposal id of an owner acting on a proposal', async () => {
    const deps = makeTestDeps();
    const accepting: Actor = { ...owner, proposal: { id: 'prp_aaaaaaaaaa', agentName: 'Claude' } };
    await record(deps, accepting, 'partners.change', 'f1', ['p1'], 'setStep');
    // The proposals commands name it themselves: an agent proposing, the person rejecting.
    await record(deps, agent, 'proposals.create', 'f1', ['prp_bbbbbbbbbb', 'p1'], undefined, 'prp_bbbbbbbbbb');
    await record(deps, owner, 'partners.change', 'f1', ['p1']);
    expect(deps.events.events.map((e) => [e.command, e.change, e.proposalId])).toEqual([
      ['partners.change', 'setStep', 'prp_aaaaaaaaaa'], ['proposals.create', undefined, 'prp_bbbbbbbbbb'], ['partners.change', undefined, undefined],
    ]);
    expect(deps.events.events[2]).not.toHaveProperty('proposalId');
  });
  it('records who did it: on a company server the member, never the workspace (plan 15)', async () => {
    const deps = makeTestDeps();
    const member = { personId: 'u_ben', role: 'partnerManager' } as const;
    const ben: Actor = { kind: 'owner', userId: 'ws_aaaaaaaaaa', displayName: 'Ben', member };
    const bensAgent: Actor = { ...agent, userId: 'ws_aaaaaaaaaa', member };
    const link: Actor = { kind: 'link', userId: 'ws_aaaaaaaaaa', linkId: 'l1', mapId: 'map_1', personId: 'e_1', side: 'partner', name: 'Lena' };
    await record(deps, ben, 'partners.change', 'f1', ['p1']);
    await record(deps, bensAgent, 'partners.change', 'f1', ['p1']);
    await record(deps, owner, 'partners.change', 'f1', ['p1']);
    await record(deps, link, 'maps.change', 'f1', ['k1']);
    expect(deps.events.events.map((e) => [e.actorKind, e.actorUserId])).toEqual([
      ['owner', 'u_ben'], ['agent', 'u_ben'], ['owner', 'u1'], ['link', 'ws_aaaaaaaaaa'],
    ]);
    expect([ben, bensAgent, owner, link].map(personOf)).toEqual(['u_ben', 'u_ben', 'u1', 'ws_aaaaaaaaaa']);
  });
});

describe('UNRECORDED_COMMANDS for the CRM connection', () => {
  it('holds its two reads, the state and the candidates, and none of its changes', () => {
    for (const command of ['crm.status', 'crm.candidates'] as const) expect(UNRECORDED_COMMANDS).toContain(command);
    for (const command of ['crm.connect', 'crm.setUp', 'crm.match', 'crm.pickType', 'crm.sync'] as const) expect(UNRECORDED_COMMANDS).not.toContain(command);
  });
});

describe('UNRECORDED_COMMANDS for partner access', () => {
  it('holds the reads and the person’s own list, and not registering', () => {
    for (const command of ['registrations.mine', 'registrations.read', 'partnerAccess.read'] as const) expect(UNRECORDED_COMMANDS).toContain(command);
    expect(UNRECORDED_COMMANDS).not.toContain('registrations.submit');
    for (const command of ['partnerAccess.set', 'partnerAccess.link', 'partnerAccess.turnOff', 'registrations.accept', 'registrations.decline', 'registrations.extend'] as const) {
      expect(UNRECORDED_COMMANDS).not.toContain(command);
    }
  });
});

describe('UNRECORDED_COMMANDS for the view (partner access, part 2)', () => {
  it('holds the six commands of the view: a change in the plan records maps.change, as a plan link’s does', () => {
    for (const command of ['partnerView.read', 'partnerView.deals', 'partnerView.cases', 'partnerView.reviews', 'partnerView.plan', 'partnerView.reviewDeals'] as const) {
      expect(UNRECORDED_COMMANDS).toContain(command);
    }
  });

  it('not the partner’s change of a deal’s next step: a write, recorded with the deal’s id (joint pipeline, decision 12)', async () => {
    expect(UNRECORDED_COMMANDS).not.toContain('partnerView.nextStep');
    const deps = makeTestDeps();
    const lena: Actor = {
      kind: 'partnerPerson', userId: 'u1', linkId: 'pl_1', companyId: 'co_aaaaaaaaaa', accountId: 'a_1', personId: 'e_1', access: ['sharedDeals'], name: 'Lena',
    };
    await record(deps, lena, 'partnerView.nextStep', 'f1', ['d_aaaaaa']);
    expect(deps.events.events.map((e) => [e.command, e.actorKind, e.entityIds])).toEqual([['partnerView.nextStep', 'partnerPerson', ['d_aaaaaa']]]);
  });
});
