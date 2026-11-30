import { describe, expect, it } from 'vitest';
import type { MarketChange, PartnerChange } from '@partner-desk/core';
import {
  ACCESS_NEEDED, can, COMMAND_NAMES, DECISION_CHANGES, DECISION_COMMANDS, isDecision, isMarketDecision, meets, OWNER_ONLY_COMMANDS, PARTNER_PERSON_COMMANDS,
  READ_COMMANDS, type CommandName,
} from './access';
import { PARTNER_ACCESS, type PartnerAccess, type WorkspaceRole } from '@partner-desk/core';
import { withProposal, type Actor } from './actor';

const mine = { ownerUserId: 'u1' };
const owner: Actor = { kind: 'owner', userId: 'u1', displayName: 'Ruth' };
const agent = (level: 'read' | 'change' | 'propose'): Actor => ({
  kind: 'agent', userId: 'u1', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
});
const ALL: CommandName[] = ['partners.read', 'partners.change', 'partners.import', 'partners.remove', 'markets.read', 'markets.create', 'markets.change', 'markets.copy', 'partners.recreate', 'markets.list', 'markets.archive', 'company.rename',
  'companyFacts.read', 'companyFacts.save', 'programs.list', 'programs.read', 'programs.create', 'programs.save', 'programs.delete',
  'programs.refreshOutputs', 'cases.list', 'cases.read', 'cases.create', 'cases.save', 'cases.copy', 'cases.recalculate', 'cases.delete',
  'cases.share', 'cases.unshare', 'maps.list', 'maps.read', 'maps.start', 'maps.change', 'maps.delete', 'maps.share', 'maps.revoke',
  'maps.shiftDates', 'company.timezone', 'maps.notify', 'reviews.list', 'reviews.read', 'reviews.open', 'reviews.close', 'reviews.share',
  'reviews.revoke', 'week.read', 'webhooks.list', 'webhooks.create', 'webhooks.delete', 'webhooks.test', 'webhooks.deliveries',
  'webhooks.turnOff', 'webhooks.turnOn', 'webhooks.resend',
  'proposals.create', 'proposals.list', 'proposals.withdraw', 'proposals.accept', 'proposals.reject', 'files.export',
  'members.list', 'members.setRole', 'members.remove', 'invites.list', 'invites.create', 'invites.cancel', 'company.read', 'maps.notifyRead',
  'trash.list', 'trash.restore', 'deals.read', 'deals.add', 'deals.change', 'deals.import', 'deals.remove', 'deals.recreate', 'deals.setFlow',
  'partnerAccess.read', 'partnerAccess.set', 'partnerAccess.link', 'partnerAccess.turnOff',
  'registrations.read', 'registrations.accept', 'registrations.decline', 'registrations.extend', 'registrations.mine', 'registrations.submit',
  'registrations.withdraw', 'partnerView.read', 'partnerView.deals', 'partnerView.cases', 'partnerView.reviews', 'partnerView.plan', 'partnerView.nextStep',
  'partnerView.reviewDeals', 'overview.read',
  'crm.status', 'crm.connect', 'crm.setUp', 'crm.match', 'crm.pickType', 'crm.sync', 'crm.candidates', 'crm.searchCompanies',
  'crm.customerMatches', 'crm.earlier', 'crm.linkDeal', 'crm.createDeal', 'crm.disconnect', 'crm.totals'];
/** A company server's members and invites: never without a member (plan 15). */
const MEMBERS: CommandName[] = ['members.list', 'members.setRole', 'members.remove', 'invites.list', 'invites.create', 'invites.cancel'];
/** Commands only an agent at propose may run; a person never proposes. */
const PROPOSING: CommandName[] = ['proposals.create', 'proposals.withdraw'];
const link: Actor = { kind: 'link', userId: 'u1', linkId: 'ml_1', mapId: 'map_1', personId: 'p_1', side: 'partner', name: 'Lena' };

describe('can', () => {
  it('lets the owner do everything', () => {
    const needChange: CommandName[] = ['partners.change', 'partners.import', 'partners.remove', 'markets.change'];
    // The person at a partner's commands are theirs alone (partner access, decision 1; part 2, decision 9).
    const theirs: CommandName[] = [
      'registrations.mine', 'registrations.submit', 'registrations.withdraw', 'partnerView.read', 'partnerView.deals', 'partnerView.cases', 'partnerView.reviews',
      'partnerView.plan', 'partnerView.nextStep', 'partnerView.reviewDeals',
    ];
    for (const command of ALL.filter((c) => !needChange.includes(c) && !PROPOSING.includes(c) && !MEMBERS.includes(c) && !theirs.includes(c))) expect(can(owner, command, mine)).toBe(true);
    expect(can(owner, 'markets.change', mine, { kind: 'updateInfo', patch: { status: 'validated' } })).toBe(true);
    expect(can(owner, 'partners.import', mine, { kind: 'add', entity: 'partner', values: { company: 'Acme' } })).toBe(true);
    expect(can(owner, 'partners.change', mine, { kind: 'markSigned', partnerId: 'p_1', signedDate: '2026-01-01' })).toBe(true);
  });
  it('refuses another user', () => {
    const other: Actor = { kind: 'owner', userId: 'u2', displayName: 'Anna' };
    for (const command of ALL) expect(can(other, command, mine)).toBe(false);
    expect(can({ ...agent('change'), userId: 'u2' }, 'partners.read', mine)).toBe(false);
  });
  it('fails closed when a partner change, import or market change names no change', () => {
    expect(can(owner, 'partners.change', mine)).toBe(false);
    expect(can(agent('change'), 'partners.import', mine)).toBe(false);
    expect(can(owner, 'markets.change', mine)).toBe(false);
    expect(can(agent('change'), 'markets.change', mine)).toBe(false);
  });
  it('lets only the owner remove a partner type, and fails closed without the partner type', () => {
    const removal = { kind: 'delete', entity: 'partner', id: 'p_1' } as const;
    expect(can(owner, 'partners.remove', mine, removal)).toBe(true);
    expect(can(owner, 'partners.remove', mine)).toBe(false);
    for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), 'partners.remove', mine, removal)).toBe(false);
  });
  it('never lets an agent delete a partner', () => {
    expect(can(agent('change'), 'partners.change', mine, { kind: 'delete', entity: 'partner', id: 'p_1' })).toBe(false);
    expect(can(agent('change'), 'partners.change', mine, { kind: 'delete', entity: 'call', id: 'k_1' })).toBe(true);
    expect(can(owner, 'partners.change', mine, { kind: 'delete', entity: 'partner', id: 'p_1' })).toBe(true);
  });
  it('lets an agent read', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(can(agent(level), 'partners.read', mine)).toBe(true);
      expect(can(agent(level), 'markets.read', mine)).toBe(true);
    }
  });
  it('lets an agent list markets at any level, but never recreate a book', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(can(agent(level), 'markets.list', mine)).toBe(true);
      expect(can(agent(level), 'partners.recreate', mine)).toBe(false);
    }
    expect(can(owner, 'partners.recreate', mine)).toBe(true);
  });
  it('never lets an agent archive a market or rename the company', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(can(agent(level), 'markets.archive', mine)).toBe(false);
      expect(can(agent(level), 'company.rename', mine)).toBe(false);
    }
  });
  it('lets a change-level agent update a call', () => {
    const change = { kind: 'update', entity: 'call', id: 'k_1', patch: { notes: 'x' } } as const;
    expect(can(agent('change'), 'partners.change', mine, change)).toBe(true);
    expect(can(agent('change'), 'markets.create', mine)).toBe(true);
    expect(can(agent('read'), 'partners.change', mine, change)).toBe(false);
    expect(can(agent('propose'), 'partners.change', mine, change)).toBe(true);
    expect(can(agent('read'), 'markets.create', mine)).toBe(false);
  });
  it('never lets an agent sign, close, exit, undo a signing or correct an exit', () => {
    const decisions = [
      { kind: 'setStep', partnerId: 'p_1', to: 'discovery_call' },
      { kind: 'markSigned', partnerId: 'p_1', signedDate: '2026-01-01' },
      { kind: 'setStage', partnerId: 'p_1', to: 'onboarding' },
      { kind: 'close', partnerId: 'p_1', as: 'no', reason: 'x' },
      { kind: 'reopen', partnerId: 'p_1' },
      { kind: 'markExited', partnerId: 'p_1', exitedDate: '2026-01-01', reason: 'x' },
      { kind: 'undoSigned', partnerId: 'p_1' },
      { kind: 'correctExit', partnerId: 'p_1', exitedDate: '2026-02-01', reason: 'x' },
    ] as const;
    expect(decisions.map((d) => d.kind).sort()).toEqual([...DECISION_CHANGES].sort());
    for (const d of decisions) {
      for (const level of ['change', 'propose'] as const) expect(can(agent(level), 'partners.change', mine, d)).toBe(false);
      expect(can(owner, 'partners.change', mine, d)).toBe(true);
    }
  });
  it('lets an agent read Company facts and programs at any level', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      for (const command of ['companyFacts.read', 'programs.list', 'programs.read'] as const) expect(can(agent(level), command, mine)).toBe(true);
    }
  });
  it('lets program and Company facts writes follow the grant', () => {
    const writes = ['companyFacts.save', 'programs.create', 'programs.save', 'programs.refreshOutputs'] as const;
    for (const command of writes) {
      expect(can(owner, command, mine)).toBe(true);
      expect(can(agent('change'), command, mine)).toBe(true);
      expect(can(agent('read'), command, mine)).toBe(false);
      expect(can(agent('propose'), command, mine)).toBe(true);
    }
  });
  it('lets an agent list and read business cases at any level', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      for (const command of ['cases.list', 'cases.read'] as const) expect(can(agent(level), command, mine)).toBe(true);
    }
  });
  it('lets business case changes follow the grant, turning a link off included', () => {
    const writes = ['cases.create', 'cases.save', 'cases.copy', 'cases.recalculate', 'cases.unshare'] as const;
    for (const command of writes) {
      expect(can(owner, command, mine)).toBe(true);
      expect(can(agent('change'), command, mine)).toBe(true);
      expect(can(agent('read'), command, mine)).toBe(false);
      expect(can(agent('propose'), command, mine)).toBe(true);
    }
  });
  it('treats sharing and deleting a business case as decisions: a person only', () => {
    for (const command of ['cases.share', 'cases.delete'] as const) {
      expect(can(owner, command, mine)).toBe(true);
      for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), command, mine)).toBe(false);
    }
  });
  it('treats deleting a program as a decision: a person only', () => {
    expect(DECISION_COMMANDS).toEqual(['programs.delete', 'cases.share', 'cases.delete', 'maps.share', 'maps.delete', 'reviews.close', 'reviews.share']);
    expect(can(owner, 'programs.delete', mine)).toBe(true);
    for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), 'programs.delete', mine)).toBe(false);
  });

  it('keeps the timezone and a MAP’s email settings to the person', () => {
    for (const command of ['company.timezone', 'maps.notify'] as const) {
      expect(can(owner, command, mine)).toBe(true);
      for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), command, mine)).toBe(false);
      expect(can(link, command, { ...mine, mapId: 'map_1' })).toBe(false);
    }
  });

  it('keeps a database file’s download to the person: no agent, no link', () => {
    expect(can(owner, 'files.export', mine)).toBe(true);
    for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), 'files.export', mine)).toBe(false);
    expect(can(link, 'files.export', { ...mine, mapId: 'map_1' })).toBe(false);
  });

  it('lets an agent read deals at any level and change one, or set a deal-flow agreement, from level change; adding, importing, removing and starting a new file are the person’s', () => {
    for (const command of ['deals.read', 'deals.add', 'deals.change', 'deals.import', 'deals.remove', 'deals.recreate', 'deals.setFlow'] as const) {
      expect(can(owner, command, mine)).toBe(true);
      expect(can(link, command, { ...mine, mapId: 'map_1' })).toBe(false);
      expect(can({ ...owner, userId: 'u2' }, command, mine)).toBe(false);
    }
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(can(agent(level), 'deals.read', mine)).toBe(true);
      expect(can(agent(level), 'deals.change', mine)).toBe(level !== 'read');
      expect(can(agent(level), 'deals.setFlow', mine)).toBe(level !== 'read');
      for (const command of ['deals.add', 'deals.import', 'deals.remove', 'deals.recreate'] as const) expect(can(agent(level), command, mine)).toBe(false);
    }
    expect(READ_COMMANDS).toContain('deals.read');
    expect(READ_COMMANDS).not.toContain('deals.setFlow');
    expect(OWNER_ONLY_COMMANDS).not.toContain('deals.setFlow');
    for (const command of ['deals.add', 'deals.import', 'deals.remove', 'deals.recreate'] as const) expect(OWNER_ONLY_COMMANDS).toContain(command);
  });

  it('lets an agent read the CRM connection’s state, and never connect, set up, match, pick, read the CRM or its candidates', () => {
    const crmOwners = [
      'crm.connect', 'crm.setUp', 'crm.match', 'crm.pickType', 'crm.sync', 'crm.candidates', 'crm.searchCompanies',
      // Writing deals to the CRM (part 2): only a person writes there, and the lookups before it ask the CRM with the key.
      'crm.customerMatches', 'crm.earlier', 'crm.linkDeal', 'crm.createDeal',
      // Disconnecting changes the connection: a person's.
      'crm.disconnect',
      // The CRM's totals: asked with the key and kept in the Deals file as the CRM's (Ruling 3); an agent reads them in get_overview.
      'crm.totals',
    ] as const;
    for (const command of ['crm.status', ...crmOwners] as const) {
      expect(can(owner, command, mine)).toBe(true);
      expect(can(link, command, { ...mine, mapId: 'map_1' })).toBe(false);
      expect(can({ ...owner, userId: 'u2' }, command, mine)).toBe(false);
    }
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(can(agent(level), 'crm.status', mine)).toBe(true);
      for (const command of crmOwners) expect(can(agent(level), command, mine)).toBe(false);
    }
    expect(READ_COMMANDS).toContain('crm.status');
    for (const command of crmOwners) {
      expect(OWNER_ONLY_COMMANDS).toContain(command);
      expect(READ_COMMANDS).not.toContain(command);
    }
  });

  it('names every command', () => {
    expect([...COMMAND_NAMES].sort()).toEqual([...ALL].sort());
  });
  it('lets an agent list webhooks and their deliveries at any level, and add, delete, test and turn them off and on at level change only', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      for (const command of ['webhooks.list', 'webhooks.deliveries'] as const) expect(can(agent(level), command, mine)).toBe(true);
    }
    expect(can(link, 'webhooks.deliveries', mine)).toBe(false);
    for (const command of ['webhooks.create', 'webhooks.delete', 'webhooks.test', 'webhooks.turnOff', 'webhooks.turnOn'] as const) {
      expect(can(owner, command, mine)).toBe(true);
      expect(can(agent('change'), command, mine)).toBe(true);
      expect(can(agent('read'), command, mine)).toBe(false);
      expect(can(agent('propose'), command, mine)).toBe(true);
      expect(can(link, command, mine)).toBe(false);
    }
  });
  it('webhooks.resend is owner only', () => {
    expect(OWNER_ONLY_COMMANDS).toContain('webhooks.resend');
    expect(READ_COMMANDS).not.toContain('webhooks.resend');
    expect(can(owner, 'webhooks.resend', mine)).toBe(true);
    for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), 'webhooks.resend', mine)).toBe(false);
    expect(can(link, 'webhooks.resend', mine)).toBe(false);
    expect(can({ ...owner, userId: 'u2' }, 'webhooks.resend', mine)).toBe(false);
  });
  it('lets an agent list and read MAPs at any level, and start, change and revoke links at level change', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      for (const command of ['maps.list', 'maps.read'] as const) expect(can(agent(level), command, mine)).toBe(true);
    }
    for (const command of ['maps.start', 'maps.change', 'maps.revoke'] as const) {
      expect(can(owner, command, mine)).toBe(true);
      expect(can(agent('change'), command, mine)).toBe(true);
      expect(can(agent('read'), command, mine)).toBe(false);
      expect(can(agent('propose'), command, mine)).toBe(true);
    }
  });
  it('treats sharing and deleting a MAP as decisions, and moving its dates as the owner’s only', () => {
    for (const command of ['maps.share', 'maps.delete', 'maps.shiftDates'] as const) {
      expect(can(owner, command, mine)).toBe(true);
      for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), command, mine)).toBe(false);
    }
  });
  it('lets an agent read reviews and This week at any level, open a review and revoke its summary at level change, and only propose closing and sharing', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      for (const command of ['reviews.list', 'reviews.read', 'week.read'] as const) expect(can(agent(level), command, mine)).toBe(true);
      for (const command of ['reviews.close', 'reviews.share'] as const) expect(can(agent(level), command, mine)).toBe(false);
    }
    for (const command of ['reviews.open', 'reviews.revoke'] as const) {
      expect(can(owner, command, mine)).toBe(true);
      expect(can(agent('change'), command, mine)).toBe(true);
      expect(can(agent('read'), command, mine)).toBe(false);
      expect(can(agent('propose'), command, mine)).toBe(true);
    }
    for (const command of ['reviews.close', 'reviews.share'] as const) expect(can(owner, command, mine)).toBe(true);
  });
  it('lets a person with a link only read and change their own MAP', () => {
    const theirs = { ownerUserId: 'u1', mapId: 'map_1' };
    expect(can(link, 'maps.read', theirs)).toBe(true);
    expect(can(link, 'maps.change', theirs)).toBe(true);
    expect(can(link, 'maps.read', { ownerUserId: 'u1', mapId: 'map_2' })).toBe(false);
    expect(can(link, 'maps.change', { ownerUserId: 'u1', mapId: 'map_2' })).toBe(false);
    expect(can(link, 'maps.read', mine)).toBe(false);
    expect(can(link, 'maps.read', { ownerUserId: 'u2', mapId: 'map_1' })).toBe(false);
    for (const command of ALL.filter((c) => c !== 'maps.read' && c !== 'maps.change')) {
      expect(can(link, command, theirs, { kind: 'updateInfo', patch: { marketName: 'x' } })).toBe(false);
      expect(can(link, command, theirs, { kind: 'update', entity: 'call', id: 'k_1', patch: { notes: 'x' } })).toBe(false);
      expect(can(link, command, theirs)).toBe(false);
    }
  });

  describe('the decisions, refused to every agent', () => {
    const levels = ['change', 'propose'] as const;
    const partnerUpdate = (patch: Record<string, unknown>): PartnerChange => ({ kind: 'update', entity: 'partner', id: 'p_1', patch });
    it('can refuses every agent a desk score', () => {
      const change = partnerUpdate({ desk: { credibility: 3 } });
      expect(isDecision(change)).toBe(true);
      for (const level of levels) expect(can(agent(level), 'partners.change', mine, change)).toBe(false);
      expect(can(owner, 'partners.change', mine, change)).toBe(true);
    });
    it('can refuses every agent a confirmed score', () => {
      const change = partnerUpdate({ confirmed: { commitment: 2 } });
      expect(isDecision(change)).toBe(true);
      for (const level of levels) expect(can(agent(level), 'partners.change', mine, change)).toBe(false);
      expect(can(owner, 'partners.change', mine, change)).toBe(true);
      const both: PartnerChange = { kind: 'add', entity: 'partner', values: { accountId: 'a_1', partnerType: 'reseller', desk: { capability: 1 } } };
      for (const level of levels) expect(can(agent(level), 'partners.change', mine, both)).toBe(false);
    });
    it('can still lets an agent change a partner type’s other fields', () => {
      const change = partnerUpdate({ whyItFits: 'Strong in Austria', notes: { credibility: 'Two references' } });
      expect(isDecision(change)).toBe(false);
      for (const level of levels) expect(can(agent(level), 'partners.change', mine, change)).toBe(true);
    });
    it('can refuses every agent an import', () => {
      const change: PartnerChange = { kind: 'add', entity: 'account', values: { company: 'Acme' } };
      for (const level of ['read', ...levels] as const) expect(can(agent(level), 'partners.import', mine, change)).toBe(false);
      const call: PartnerChange = { kind: 'add', entity: 'call', values: { notes: 'x' } };
      for (const level of levels) expect(can(agent(level), 'partners.import', mine, call)).toBe(false);
      expect(can(owner, 'partners.import', mine, change)).toBe(true);
    });
    it('can refuses every agent adding a partner or an account through partners.change', () => {
      const adds: PartnerChange[] = [
        { kind: 'add', entity: 'account', values: { company: 'Acme' } },
        { kind: 'add', entity: 'partner', values: { accountId: 'a_1', partnerType: 'reseller' } },
      ];
      for (const change of adds) {
        expect(isDecision(change)).toBe(true);
        for (const level of levels) expect(can(agent(level), 'partners.change', mine, change)).toBe(false);
        expect(can(owner, 'partners.change', mine, change)).toBe(true);
      }
      const person: PartnerChange = { kind: 'add', entity: 'person', values: { accountId: 'a_1', name: 'Lena' } };
      expect(isDecision(person)).toBe(false);
      for (const level of levels) expect(can(agent(level), 'partners.change', mine, person)).toBe(true);
      const account: PartnerChange = { kind: 'update', entity: 'account', id: 'a_1', patch: { website: 'acme.at' } };
      for (const level of levels) expect(can(agent(level), 'partners.change', mine, account)).toBe(true);
    });
    it('can refuses every agent a hypothesis status', () => {
      const changes = [
        marketChange({ kind: 'update', entity: 'hypothesis', id: 'h_1', patch: { status: 'holds' } }),
        marketChange({ kind: 'add', entity: 'hypothesis', values: { name: 'Banks', status: 'holds' } }),
      ];
      for (const change of changes) {
        expect(isMarketDecision(change)).toBe(true);
        for (const level of levels) expect(can(agent(level), 'markets.change', mine, change)).toBe(false);
        expect(can(owner, 'markets.change', mine, change)).toBe(true);
      }
      const texts = marketChange({ kind: 'update', entity: 'hypothesis', id: 'h_1', patch: { theirSide: 'More margin' } });
      expect(isMarketDecision(texts)).toBe(false);
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, texts)).toBe(true);
      const draft = marketChange({ kind: 'add', entity: 'hypothesis', values: { name: 'Banks' } });
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, draft)).toBe(true);
    });
    it('can refuses every agent deleting a hypothesis: dropping one is the person\'s decision', () => {
      const change = marketChange({ kind: 'delete', entity: 'hypothesis', id: 'h_1' });
      expect(isMarketDecision(change)).toBe(true);
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, change)).toBe(false);
      expect(can(owner, 'markets.change', mine, change)).toBe(true);
      const valuePoint = marketChange({ kind: 'delete', entity: 'valuePoint', id: 'v_1' });
      expect(isMarketDecision(valuePoint)).toBe(false);
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, valuePoint), level).toBe(true);
    });
    it('can refuses every agent a market status', () => {
      const change = marketChange({ kind: 'updateInfo', patch: { status: 'validated' } });
      expect(isMarketDecision(change)).toBe(true);
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, change)).toBe(false);
      expect(can(owner, 'markets.change', mine, change)).toBe(true);
      const texts = marketChange({ kind: 'updateInfo', patch: { marketName: 'Austria' } });
      expect(isMarketDecision(texts)).toBe(false);
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, texts)).toBe(true);
      expect(can(agent('read'), 'markets.change', mine, texts)).toBe(false);
      const note = marketChange({ kind: 'updateInfo', patch: { statusNote: 'Three banks said yes' } });
      expect(isMarketDecision(note)).toBe(true);
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, note)).toBe(false);
      expect(can(owner, 'markets.change', mine, note)).toBe(true);
      const exclusion = marketChange({ kind: 'add', entity: 'exclusion', values: { company: 'Evil Inc' } });
      for (const level of levels) expect(can(agent(level), 'markets.change', mine, exclusion)).toBe(true);
    });
    it('can refuses every agent a market made with a status, and lets it make one without', () => {
      const decided = marketChange({ kind: 'updateInfo', patch: { marketName: 'Austria', status: 'validated' } });
      const plain = marketChange({ kind: 'updateInfo', patch: { marketName: 'Austria' } });
      for (const level of levels) {
        expect(can(agent(level), 'markets.create', mine, decided)).toBe(false);
        expect(can(agent(level), 'markets.create', mine, plain)).toBe(true);
      }
      expect(can(agent('read'), 'markets.create', mine, plain)).toBe(false);
      expect(can(owner, 'markets.create', mine, decided)).toBe(true);
    });
    it('can refuses every agent any write of a Proposals row: only the proposal commands write those, as the owner', () => {
      const writes: PartnerChange[] = [
        { kind: 'add', entity: 'proposalItem', values: { proposalId: 'pr_1' } },
        { kind: 'update', entity: 'proposalItem', id: 'pi_1', patch: { status: 'accepted' } },
        { kind: 'delete', entity: 'proposalItem', id: 'pi_1' },
      ];
      for (const change of writes) {
        expect(isDecision(change)).toBe(true);
        for (const level of levels) expect(can(agent(level), 'partners.change', mine, change)).toBe(false);
        expect(can(owner, 'partners.change', mine, change)).toBe(true);
      }
    });
    it('can refuses every agent a step, a stage, a signing and a close, as before', () => {
      const changes: PartnerChange[] = [
        { kind: 'setStep', partnerId: 'p_1', to: 'discovery_call' },
        { kind: 'setStage', partnerId: 'p_1', to: 'onboarding' },
        { kind: 'markSigned', partnerId: 'p_1', signedDate: '2026-01-01' },
        { kind: 'close', partnerId: 'p_1', as: 'no', reason: 'x' },
      ];
      for (const change of changes) {
        expect(isDecision(change)).toBe(true);
        for (const level of levels) expect(can(agent(level), 'partners.change', mine, change)).toBe(false);
      }
    });
  });

  it('a propose-level agent may do what a change-level agent may, and propose and withdraw; a change-level agent may not propose', () => {
    const call: PartnerChange = { kind: 'update', entity: 'call', id: 'k_1', patch: { notes: 'x' } };
    for (const command of ALL) {
      const change = command === 'markets.change' ? marketChange({ kind: 'updateInfo', patch: { marketName: 'x' } })
        : command.startsWith('partners.') ? call : undefined;
      if (PROPOSING.includes(command)) continue;
      expect(can(agent('propose'), command, mine, change)).toBe(can(agent('change'), command, mine, change));
    }
    for (const command of PROPOSING) {
      expect(can(agent('propose'), command, mine)).toBe(true);
      expect(can(agent('change'), command, mine)).toBe(false);
      expect(can(agent('read'), command, mine)).toBe(false);
      expect(can({ ...agent('propose'), userId: 'u2' }, command, mine)).toBe(false);
    }
    for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), 'proposals.list', mine)).toBe(true);
    expect(READ_COMMANDS).toContain('proposals.list');
  });

  it('a person may not propose; only the owner accepts or rejects', () => {
    for (const command of PROPOSING) {
      expect(can(owner, command, mine)).toBe(false);
      expect(can(link, command, { ...mine, mapId: 'map_1' })).toBe(false);
    }
    expect(can(owner, 'proposals.list', mine)).toBe(true);
    for (const command of ['proposals.accept', 'proposals.reject'] as const) {
      expect(OWNER_ONLY_COMMANDS).toContain(command);
      expect(can(owner, command, mine)).toBe(true);
      expect(can(withProposal({ kind: 'owner', userId: 'u1', displayName: 'Ruth' }, { id: 'pr_1', agentName: 'Claude' }), command, mine)).toBe(true);
      for (const level of ['read', 'change', 'propose'] as const) expect(can(agent(level), command, mine)).toBe(false);
      expect(can(link, command, { ...mine, mapId: 'map_1' })).toBe(false);
      expect(can({ ...owner, userId: 'u2' }, command, mine)).toBe(false);
    }
  });
});

const marketChange = (change: MarketChange) => change;

describe('can by role on a company server (plan 15, task 3)', () => {
  const ws = { ownerUserId: 'ws_aaaaaaaaaa' };
  const as = (role: WorkspaceRole): Actor => ({ kind: 'owner', userId: 'ws_aaaaaaaaaa', displayName: 'Anna', member: { personId: 'u_anna', role } });
  const agentAs = (role: WorkspaceRole, level: 'read' | 'change' | 'propose'): Actor => ({
    kind: 'agent', userId: 'ws_aaaaaaaaaa', displayName: 'Anna', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
    member: { personId: 'u_anna', role },
  });
  const hostedOwner: Actor = { kind: 'owner', userId: 'ws_aaaaaaaaaa', displayName: 'Anna' };
  const hostedAgent = (level: 'read' | 'change' | 'propose'): Actor => ({
    kind: 'agent', userId: 'ws_aaaaaaaaaa', displayName: 'Anna', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
  });
  /** A change that isn't a decision, for the commands judged change by change. */
  const changeFor = (command: CommandName): PartnerChange | MarketChange | undefined => {
    if (command === 'markets.change') return { kind: 'updateInfo', patch: { marketName: 'DACH' } };
    if (command === 'partners.change' || command === 'partners.import') return { kind: 'add', entity: 'person', values: { accountId: 'a_1', name: 'Lena' } };
    if (command === 'partners.remove') return { kind: 'delete', entity: 'person', id: 'e_1' };
    return undefined;
  };
  const allowed = (actor: Actor) => COMMAND_NAMES.filter((c) => can(actor, c, ws, changeFor(c)));

  // Written out, not taken from access.ts: the table is the spec's (§7.1).
  const VIEWER: CommandName[] = [
    'partners.read', 'markets.read', 'markets.list', 'companyFacts.read', 'programs.list', 'programs.read', 'cases.list', 'cases.read', 'maps.list',
    'maps.read', 'reviews.list', 'reviews.read', 'week.read', 'webhooks.list', 'webhooks.deliveries', 'proposals.list', 'members.list', 'files.export',
    'company.read', 'maps.notifyRead', 'webhooks.turnOff', 'webhooks.delete', 'deals.read', 'partnerAccess.read', 'registrations.read',
    'overview.read', 'crm.status',
  ];
  const ADMIN_ONLY: CommandName[] = [
    'members.setRole', 'members.remove', 'invites.list', 'invites.create', 'invites.cancel', 'company.rename', 'company.timezone',
    'trash.list', 'trash.restore',
    // The CRM panel on Settings, as Storage: connecting, setting up and matching are the admin's.
    'crm.connect', 'crm.setUp', 'crm.match', 'crm.candidates', 'crm.searchCompanies', 'crm.disconnect',
  ];

  it('nobody without a member manages members or invites: hosted, a test user, a link (plan 15)', () => {
    for (const command of MEMBERS) {
      expect(can(hostedOwner, command, ws)).toBe(false);
      expect(can(hostedAgent('propose'), command, ws)).toBe(false);
      expect(can({ ...link, userId: 'ws_aaaaaaaaaa' }, command, { ...ws, mapId: 'map_1' })).toBe(false);
    }
  });

  it('an admin may all a hosted owner may, and the members and invites', () => {
    expect(allowed(as('admin'))).toEqual([...allowed(hostedOwner), ...MEMBERS].sort((a, b) => COMMAND_NAMES.indexOf(a) - COMMAND_NAMES.indexOf(b)));
    for (const command of ADMIN_ONLY) expect(allowed(as('admin'))).toContain(command);
  });

  it('a partner manager may all but the admin’s commands', () => {
    expect(allowed(as('partnerManager'))).toEqual(allowed(hostedOwner).filter((c) => !ADMIN_ONLY.includes(c)).concat('members.list')
      .sort((a, b) => COMMAND_NAMES.indexOf(a) - COMMAND_NAMES.indexOf(b)));
    expect(allowed(as('partnerManager'))).toContain('partners.change');
    expect(allowed(as('partnerManager'))).toContain('proposals.accept');
    expect(allowed(as('partnerManager'))).toContain('webhooks.create');
  });

  it('a viewer reads, sees the members, downloads a file and stops their own webhooks, and changes nothing', () => {
    expect(allowed(as('viewer')).sort()).toEqual([...VIEWER].sort());
    expect(can(as('viewer'), 'markets.change', ws, { kind: 'updateInfo', patch: { status: 'validated' } })).toBe(false);
    expect(can(as('viewer'), 'partners.change', ws, { kind: 'markSigned', partnerId: 'p_1', signedDate: '2026-01-01' })).toBe(false);
  });

  it('an agent acts within its member’s role: a viewer’s agent reads only, at any level', () => {
    for (const level of ['read', 'change', 'propose'] as const) {
      const reads = allowed(hostedAgent(level)).filter((c) => READ_COMMANDS.includes(c));
      expect(allowed(agentAs('viewer', level))).toEqual(reads);
      expect(allowed(agentAs('partnerManager', level))).toEqual(allowed(hostedAgent(level)));
      expect(allowed(agentAs('admin', level))).toEqual(allowed(hostedAgent(level)));
    }
    expect(allowed(agentAs('viewer', 'propose'))).not.toContain('proposals.create');
  });

  it('no agent manages members or invites, or reads the members list, at any role or level', () => {
    for (const role of ['admin', 'partnerManager', 'viewer'] as const) {
      for (const level of ['read', 'change', 'propose'] as const) {
        for (const command of ['members.list', 'company.read', 'maps.notifyRead', ...ADMIN_ONLY] as const) expect(can(agentAs(role, level), command, ws)).toBe(false);
      }
    }
  });

  it('still refuses another workspace, whatever the role', () => {
    expect(COMMAND_NAMES.filter((c) => can(as('admin'), c, mine, changeFor(c)))).toEqual([]);
  });
});

describe('can for the person at the partner (partner access, task 5)', () => {
  const lena: Actor = {
    kind: 'partnerPerson', userId: 'u_anna', linkId: 'pl_aaaaaaaaaaaaaaaa', companyId: 'co_test000001', accountId: 'a_lit001', personId: 'e_lena01',
    access: ['registerDeals'], name: 'Lena Ortiz',
  };
  const own = { ownerUserId: 'u_anna', accountId: 'a_lit001' };
  const ws = { ownerUserId: 'ws_aaaaaaaaaa' };
  const NEW_OWNER_COMMANDS: CommandName[] = [
    'partnerAccess.set', 'partnerAccess.link', 'partnerAccess.turnOff', 'registrations.accept', 'registrations.decline', 'registrations.extend',
  ];
  const NEW_COMMANDS: CommandName[] = [...NEW_OWNER_COMMANDS, 'partnerAccess.read', 'registrations.read', 'registrations.mine', 'registrations.submit', 'registrations.withdraw'];
  const MINE: CommandName[] = ['registrations.mine', 'registrations.submit', 'registrations.withdraw'];
  const agentOf = (level: 'read' | 'change' | 'propose'): Actor => ({
    kind: 'agent', userId: 'u_anna', displayName: 'Ruth', agentName: 'Claude', level, via: { kind: 'app', clientId: 'c_claude' },
  });
  const memberOf = (role: WorkspaceRole, kind: 'owner' | 'agent' = 'owner'): Actor => (kind === 'owner'
    ? { kind: 'owner', userId: 'ws_aaaaaaaaaa', displayName: 'Anna', member: { personId: 'u_anna', role } }
    : {
      kind: 'agent', userId: 'ws_aaaaaaaaaa', displayName: 'Anna', agentName: 'Claude', level: 'propose', via: { kind: 'app', clientId: 'c_claude' },
      member: { personId: 'u_anna', role },
    });

  it('names the commands and who may run which', () => {
    expect(PARTNER_PERSON_COMMANDS).toEqual([
      'registrations.mine', 'registrations.submit', 'registrations.withdraw', 'partnerView.read', 'partnerView.deals', 'partnerView.cases', 'partnerView.reviews',
      'partnerView.plan', 'partnerView.nextStep', 'partnerView.reviewDeals',
    ]);
    expect(ACCESS_NEEDED).toEqual({
      'registrations.mine': 'registerDeals', 'registrations.submit': 'registerDeals', 'registrations.withdraw': 'registerDeals',
      'partnerView.read': null, 'partnerView.deals': 'sharedDeals', 'partnerView.cases': 'businessCase', 'partnerView.reviews': 'reviewSummaries',
      'partnerView.plan': null, 'partnerView.nextStep': ['registerDeals', 'sharedDeals'], 'partnerView.reviewDeals': 'reviewSummaries',
    });
    for (const command of NEW_OWNER_COMMANDS) expect(OWNER_ONLY_COMMANDS).toContain(command);
    expect(OWNER_ONLY_COMMANDS).toContain('partnerAccess.read');
    expect(READ_COMMANDS).toContain('partnerAccess.read');
    expect(READ_COMMANDS).toContain('registrations.read');
    expect(OWNER_ONLY_COMMANDS).not.toContain('registrations.read');
    for (const command of MINE) {
      expect(READ_COMMANDS).not.toContain(command);
      expect(OWNER_ONLY_COMMANDS).not.toContain(command);
    }
  });

  it('lets the person register and read their own registrations, for their own company only', () => {
    expect(can(lena, 'registrations.submit', own)).toBe(true);
    expect(can(lena, 'registrations.mine', own)).toBe(true);
    expect(can(lena, 'registrations.submit', { ownerUserId: 'u_anna', accountId: 'a_fab001' })).toBe(false);
    expect(can(lena, 'registrations.mine', { ownerUserId: 'u_anna', accountId: 'a_fab001' })).toBe(false);
    expect(can(lena, 'registrations.submit', { ownerUserId: 'u_bert', accountId: 'a_lit001' })).toBe(false);
    expect(can(lena, 'registrations.mine', { ownerUserId: 'u_bert', accountId: 'a_lit001' })).toBe(false);
    expect(can(lena, 'registrations.withdraw', own)).toBe(true);
    expect(can(lena, 'registrations.withdraw', { ownerUserId: 'u_anna', accountId: 'a_fab001' })).toBe(false);
    for (const level of ['read', 'change', 'propose'] as const) expect(can(agentOf(level), 'registrations.withdraw', own)).toBe(false);
  });

  it('fails closed without an account on the resource, also when the person has the tick', () => {
    expect(can(lena, 'registrations.submit', { ownerUserId: 'u_anna' })).toBe(false);
    expect(can(lena, 'registrations.mine', { ownerUserId: 'u_anna' })).toBe(false);
    expect(can(lena, 'registrations.submit', { ownerUserId: 'u_anna', accountId: undefined })).toBe(false);
    expect(can(lena, 'registrations.mine', { ownerUserId: 'u_anna', accountId: '' })).toBe(false);
  });

  it('needs the tick Register deals', () => {
    const noTick = { ...lena, access: [] } as Actor;
    const others = { ...lena, access: ['sharedDeals', 'businessCase', 'reviewSummaries'] } as Actor;
    for (const command of MINE) {
      expect(can(noTick, command, own)).toBe(false);
      expect(can(others, command, own)).toBe(false);
    }
  });

  it('refuses every other command, old and new, whatever the resource', () => {
    const resources = [own, { ...own, mapId: 'map_aaaaaaaaaa' }, { ownerUserId: 'u_anna' }, { ownerUserId: 'u_anna', mapId: 'map_aaaaaaaaaa' }];
    const everything = { ...lena, access: ['registerDeals', 'sharedDeals', 'businessCase', 'reviewSummaries'] } as Actor;
    const others = COMMAND_NAMES.filter((c) => !PARTNER_PERSON_COMMANDS.includes(c));
    expect(others.length).toBe(COMMAND_NAMES.length - PARTNER_PERSON_COMMANDS.length);
    for (const actor of [lena, everything]) {
      for (const command of others) {
        for (const resource of resources) {
          // Every change shape, so a command judged change by change is refused too.
          for (const change of [undefined, { kind: 'add', entity: 'person', values: { accountId: 'a_1', name: 'Lena' } } as PartnerChange]) {
            expect(can(actor, command, resource, change), `${command}`).toBe(false);
          }
        }
      }
    }
    // With Register deals alone: her two, the view's menu and plan, which need a live link and no tick (part 2, decision 9),
    // and a deal's next step, which either deal tick opens (joint pipeline, decision 12).
    expect(COMMAND_NAMES.filter((c) => can(lena, c, own))).toEqual([...MINE, 'partnerView.read', 'partnerView.plan', 'partnerView.nextStep']);
  });

  it('refuses the person on a company server: no member role opens a command', () => {
    expect(can(lena, 'registrations.submit', { ownerUserId: 'ws_aaaaaaaaaa', accountId: 'a_lit001' })).toBe(false);
    const onServer = { ...lena, userId: 'ws_aaaaaaaaaa' } as Actor;
    expect(can(onServer, 'registrations.submit', { ownerUserId: 'ws_aaaaaaaaaa', accountId: 'a_lit001' })).toBe(true);
    for (const command of MEMBERS) expect(can(onServer, command, { ownerUserId: 'ws_aaaaaaaaaa', accountId: 'a_lit001' })).toBe(false);
  });

  it('refuses the two partner commands to the owner, a member and every agent', () => {
    const actors: Actor[] = [
      { ...owner, userId: 'u_anna' }, agentOf('read'), agentOf('change'), agentOf('propose'),
      memberOf('admin'), memberOf('partnerManager'), memberOf('viewer'), memberOf('admin', 'agent'),
    ];
    for (const actor of actors) {
      for (const command of MINE) {
        expect(can(actor, command, { ownerUserId: actor.userId, accountId: 'a_lit001' }), `${actor.kind} ${command}`).toBe(false);
        expect(can(actor, command, { ownerUserId: actor.userId })).toBe(false);
      }
    }
  });

  it('refuses every new command to a person with a plan link', () => {
    const planLink: Actor = { ...link, userId: 'u_anna' };
    for (const command of NEW_COMMANDS) {
      expect(can(planLink, command, { ownerUserId: 'u_anna', mapId: 'map_1', accountId: 'a_lit001' }), command).toBe(false);
      expect(can(planLink, command, { ownerUserId: 'u_anna', mapId: 'map_1' }), command).toBe(false);
    }
    expect(can(planLink, 'maps.read', { ownerUserId: 'u_anna', mapId: 'map_1' })).toBe(true);
  });

  it('lets the owner do the eight owner commands, and an agent only read registrations, at every level', () => {
    for (const command of [...NEW_OWNER_COMMANDS, 'partnerAccess.read', 'registrations.read'] as const) expect(can(owner, command, mine), command).toBe(true);
    for (const level of ['read', 'change', 'propose'] as const) {
      expect(can(agent(level), 'registrations.read', mine)).toBe(true);
      for (const command of [...NEW_OWNER_COMMANDS, 'partnerAccess.read', ...MINE] as const) expect(can(agent(level), command, mine), `${level} ${command}`).toBe(false);
      expect(COMMAND_NAMES.filter((c) => NEW_COMMANDS.includes(c) && can(agent(level), c, mine))).toEqual(['registrations.read']);
    }
  });

  it('lets a company server’s partner manager and admin run all eight, and a viewer only the two reads', () => {
    for (const role of ['admin', 'partnerManager'] as const) {
      for (const command of [...NEW_OWNER_COMMANDS, 'partnerAccess.read', 'registrations.read'] as const) expect(can(memberOf(role), command, ws), `${role} ${command}`).toBe(true);
    }
    const viewer = memberOf('viewer');
    expect(COMMAND_NAMES.filter((c) => NEW_COMMANDS.includes(c) && can(viewer, c, ws))).toEqual(['partnerAccess.read', 'registrations.read']);
    for (const role of ['admin', 'partnerManager', 'viewer'] as const) {
      for (const level of ['read', 'change', 'propose'] as const) {
        const a = { ...memberOf(role, 'agent'), level } as Actor;
        expect(COMMAND_NAMES.filter((c) => NEW_COMMANDS.includes(c) && can(a, c, ws)), `${role} ${level}`).toEqual(['registrations.read']);
      }
    }
  });
});

describe('can for the view of the person at the partner (partner access, part 2)', () => {
  const ben: Actor = {
    kind: 'partnerPerson', userId: 'u_anna', linkId: 'pl_ben0000000000001', companyId: 'co_test000001', accountId: 'a_lit001', personId: 'e_benk01',
    access: [], name: 'Ben Kim',
  };
  const own = { ownerUserId: 'u_anna', accountId: 'a_lit001' };
  const VIEW: CommandName[] = [
    'partnerView.read', 'partnerView.deals', 'partnerView.cases', 'partnerView.reviews', 'partnerView.plan', 'partnerView.nextStep', 'partnerView.reviewDeals',
  ];
  const TICKED: Array<[CommandName, PartnerAccess]> = [
    ['partnerView.deals', 'sharedDeals'], ['partnerView.cases', 'businessCase'], ['partnerView.reviews', 'reviewSummaries'],
    ['partnerView.reviewDeals', 'reviewSummaries'],
  ];

  it('the person runs the view’s reads', () => {
    expect(can(ben, 'partnerView.read', own)).toBe(true);
    // The plan is not a tick: a live link and the plan link (decision 3), with no tick at all.
    expect(can(ben, 'partnerView.plan', own)).toBe(true);
    for (const [command, tick] of TICKED) {
      expect(can(ben, command, own), command).toBe(false);
      expect(can({ ...ben, access: [tick] } as Actor, command, own), command).toBe(true);
      // Another tick does not stand in for this one.
      const others = PARTNER_ACCESS.filter((t) => t !== tick);
      expect(can({ ...ben, access: others } as Actor, command, own), command).toBe(false);
    }
    const everything = { ...ben, access: [...PARTNER_ACCESS] } as Actor;
    for (const command of VIEW) {
      expect(can(everything, command, { ownerUserId: 'u_anna' }), command).toBe(false);
      expect(can(everything, command, { ownerUserId: 'u_anna', accountId: '' }), command).toBe(false);
      expect(can(everything, command, { ownerUserId: 'u_anna', accountId: 'a_fab001' }), command).toBe(false);
      expect(can(everything, command, { ownerUserId: 'u_bert', accountId: 'a_lit001' }), command).toBe(false);
      expect(can(everything, command, own), command).toBe(true);
    }
  });

  it('the partner’s next step needs one of the two deal ticks, for their own company', () => {
    for (const access of [['registerDeals'], ['sharedDeals'], ['registerDeals', 'sharedDeals'], [...PARTNER_ACCESS]] as const) {
      expect(can({ ...ben, access } as Actor, 'partnerView.nextStep', own), access.join()).toBe(true);
    }
    for (const access of [['businessCase', 'reviewSummaries'], ['businessCase'], []] as const) {
      expect(can({ ...ben, access } as Actor, 'partnerView.nextStep', own), access.join()).toBe(false);
    }
    const both = { ...ben, access: ['registerDeals', 'sharedDeals'] } as Actor;
    expect(can(both, 'partnerView.nextStep', { ownerUserId: 'u_anna', accountId: 'a_fab001' })).toBe(false);
    expect(can(both, 'partnerView.nextStep', { ownerUserId: 'u_anna' })).toBe(false);
    expect(can(both, 'partnerView.nextStep', { ownerUserId: 'u_anna', accountId: '' })).toBe(false);
    expect(can(both, 'partnerView.nextStep', { ownerUserId: 'u_bert', accountId: 'a_lit001' })).toBe(false);
  });

  it('a review’s deal lines need Review summaries, as the summary they sit below, for their own company (joint pipeline, decision 9)', () => {
    // See all shared deals is checked in the command, on the session and the link row, and answers no lines without it.
    expect(can({ ...ben, access: ['reviewSummaries'] } as Actor, 'partnerView.reviewDeals', own)).toBe(true);
    expect(can({ ...ben, access: ['reviewSummaries', 'sharedDeals'] } as Actor, 'partnerView.reviewDeals', own)).toBe(true);
    expect(can({ ...ben, access: ['sharedDeals'] } as Actor, 'partnerView.reviewDeals', own)).toBe(false);
    expect(can({ ...ben, access: [] } as Actor, 'partnerView.reviewDeals', own)).toBe(false);
    const both = { ...ben, access: ['reviewSummaries', 'sharedDeals'] } as Actor;
    expect(can(both, 'partnerView.reviewDeals', { ownerUserId: 'u_anna', accountId: 'a_fab001' })).toBe(false);
    expect(can(both, 'partnerView.reviewDeals', { ownerUserId: 'u_bert', accountId: 'a_lit001' })).toBe(false);
    expect(can(both, 'partnerView.reviewDeals', { ownerUserId: 'u_anna' })).toBe(false);
    expect(can(both, 'partnerView.reviewDeals', { ownerUserId: 'u_anna', accountId: '' })).toBe(false);
  });

  it('nobody else', () => {
    const planLink: Actor = { ...link, userId: 'u_anna' };
    const proposing: Actor = { ...agent('propose'), userId: 'u_anna' };
    const actors: Actor[] = [
      { ...owner, userId: 'u_anna' }, proposing, { ...agent('change'), userId: 'u_anna' }, { ...agent('read'), userId: 'u_anna' }, planLink,
    ];
    for (const actor of actors) {
      for (const command of VIEW) {
        for (const resource of [own, { ...own, mapId: 'map_1' }, { ownerUserId: 'u_anna' }, { ownerUserId: 'u_anna', mapId: 'map_1' }]) {
          expect(can(actor, command, resource), `${actor.kind} ${command}`).toBe(false);
        }
      }
    }
  });

  it('puts none of them among the company’s reads or the owner’s commands', () => {
    for (const command of VIEW) {
      expect(READ_COMMANDS).not.toContain(command);
      expect(OWNER_ONLY_COMMANDS).not.toContain(command);
    }
  });
});

describe('meets: what a command of the person needs on the link row', () => {
  it('one tick, any one of several, or none', () => {
    expect(meets(['sharedDeals'], ['registerDeals', 'sharedDeals'])).toBe(true);
    expect(meets(['registerDeals'], ['registerDeals', 'sharedDeals'])).toBe(true);
    expect(meets(['businessCase', 'reviewSummaries'], ['registerDeals', 'sharedDeals'])).toBe(false);
    expect(meets([], ['registerDeals', 'sharedDeals'])).toBe(false);
    expect(meets([], null)).toBe(true);
    expect(meets(['businessCase'], null)).toBe(true);
    expect(meets(['businessCase'], 'sharedDeals')).toBe(false);
    expect(meets(['sharedDeals'], 'sharedDeals')).toBe(true);
    // An empty list asks for a tick and names none: nothing meets it (fails closed).
    expect(meets([...PARTNER_ACCESS], [])).toBe(false);
  });
});
