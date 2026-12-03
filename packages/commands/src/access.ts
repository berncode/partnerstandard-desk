import type { MarketChange, PartnerAccess, PartnerChange, WorkspaceRole } from '@partner-desk/core';
import { levelAtLeast, type Actor } from './actor';

export const COMMAND_NAMES = [
  'partners.read', 'partners.change', 'partners.import', 'partners.remove', 'partners.recreate',
  'markets.read', 'markets.create', 'markets.change', 'markets.copy', 'markets.list', 'markets.archive',
  'company.read', 'company.rename', 'company.timezone',
  'companyFacts.read', 'companyFacts.save',
  'programs.list', 'programs.read', 'programs.create', 'programs.save', 'programs.delete', 'programs.refreshOutputs',
  'cases.list', 'cases.read', 'cases.create', 'cases.save', 'cases.copy', 'cases.recalculate', 'cases.delete',
  'cases.share', 'cases.unshare',
  'maps.list', 'maps.read', 'maps.start', 'maps.change', 'maps.delete', 'maps.share', 'maps.revoke', 'maps.shiftDates',
  'maps.notify', 'maps.notifyRead',
  'reviews.list', 'reviews.read', 'reviews.open', 'reviews.close', 'reviews.share', 'reviews.revoke',
  'week.read',
  'webhooks.list', 'webhooks.create', 'webhooks.delete', 'webhooks.test', 'webhooks.deliveries', 'webhooks.turnOff', 'webhooks.turnOn',
  'webhooks.resend',
  'proposals.create', 'proposals.list', 'proposals.withdraw', 'proposals.accept', 'proposals.reject',
  'files.export',
  'members.list', 'members.setRole', 'members.remove', 'invites.list', 'invites.create', 'invites.cancel',
  'trash.list', 'trash.restore',
  'deals.read', 'deals.add', 'deals.change', 'deals.import', 'deals.remove', 'deals.recreate',
  // A partner type's deal-flow agreement (operating models, decision 14): a person's, and an agent's at level change.
  'deals.setFlow',
  'partnerAccess.read', 'partnerAccess.set', 'partnerAccess.link', 'partnerAccess.turnOff',
  'registrations.read', 'registrations.accept', 'registrations.decline', 'registrations.extend', 'registrations.mine', 'registrations.submit',
  // A person at a partner takes back their own registration while it waits (Connect a CRM, part 2, owner 2026-11-29).
  'registrations.withdraw',
  'partnerView.read', 'partnerView.deals', 'partnerView.cases', 'partnerView.reviews', 'partnerView.plan', 'partnerView.nextStep',
  'partnerView.reviewDeals', 'overview.read',
  // A company's CRM connection (Connect a CRM, part 1): its state, connecting, adding what Desk needs, the match, a deal's
  // partner type, reading the CRM, what the match screen proposes, and its search for a CRM company by name.
  'crm.status', 'crm.connect', 'crm.setUp', 'crm.match', 'crm.pickType', 'crm.sync', 'crm.candidates', 'crm.searchCompanies',
  // Writing deals to the CRM (part 2): what the CRM has at a registration's customer, the open deals Desk had before the
  // connection, and linking or creating one of those there. Accepting and removing keep their own commands.
  'crm.customerMatches', 'crm.earlier', 'crm.linkDeal', 'crm.createDeal',
  // Disconnecting: stops reading, keeps the ids so a reconnect restores every link (part 2, point 9).
  'crm.disconnect',
  // The CRM's won and open totals, read with the key and kept in the Deals file for the Overview (the CRM's numbers).
  'crm.totals',
] as const;

export type CommandName = (typeof COMMAND_NAMES)[number];

export const READ_COMMANDS: readonly CommandName[] = [
  'partners.read', 'markets.read', 'markets.list', 'companyFacts.read', 'programs.list', 'programs.read', 'cases.list', 'cases.read',
  'maps.list', 'maps.read', 'reviews.list', 'reviews.read', 'week.read', 'webhooks.list', 'webhooks.deliveries', 'proposals.list',
  'members.list', 'company.read', 'maps.notifyRead', 'deals.read', 'partnerAccess.read', 'registrations.read',
  'overview.read', 'crm.status',
];

/**
 * Never for an agent, at any level. Moving a MAP's open dates goes with signing, a person's decision (ruling R4). The
 * timezone and a MAP's email settings decide what goes out by email in the person's name [builder's call]. Sending a
 * webhook delivery again is Settings' button only, no tool (question 28) [builder's call]. Accepting or rejecting a
 * proposal is the person's answer (agent proposals spec 5.2).
 */
export const OWNER_ONLY_COMMANDS: readonly CommandName[] = [
  'partners.recreate', 'markets.archive', 'company.rename', 'company.timezone', 'maps.shiftDates', 'maps.notify', 'webhooks.resend',
  // A database file's spreadsheet download: the person's button in the browser; agents read through their own tools.
  'files.export',
  'proposals.accept', 'proposals.reject',
  // Reading the company's time zone and a MAP's email settings: the person's Settings and dialog, as their changes are.
  'company.read', 'maps.notifyRead',
  // A company server's members and invites (plan 15): a person's own decision; the list names people, so no agent reads it.
  'members.list', 'members.setRole', 'members.remove', 'invites.list', 'invites.create', 'invites.cancel',
  // The trash (plan 16): what a person deleted, brought back by a person.
  'trash.list', 'trash.restore',
  // Deals (the deals list's spec): an agent changes a deal that is there, and never adds, imports or removes one. Adding
  // is its own command so this list alone keeps agents from adding [builder's call].
  'deals.add', 'deals.import', 'deals.remove',
  // Starting a new Deals file for a gone one, as for the Partners file (`partners.recreate`, above).
  'deals.recreate',
  // Partner access (decision 11): who at a partner has a link and what they may do, and the company's answers to a
  // registration, are people's decisions. `partnerAccess.read` names people, so no agent reads it (as `members.list`);
  // `registrations.read` is the one command of the feature an agent runs. Extending is the owner's too [builder's call].
  'partnerAccess.read', 'partnerAccess.set', 'partnerAccess.link', 'partnerAccess.turnOff',
  'registrations.accept', 'registrations.decline', 'registrations.extend',
  // A CRM connection (design "Agents and the API"): no agent connects, sets up or matches a CRM. Picking a deal's partner
  // type is a person's answer to a problem, and reading the CRM writes as the CRM; an agent reads the deals as they are.
  // The candidates and the company search ask the CRM with the key: the match screen's, not a tool [builder's call].
  'crm.connect', 'crm.setUp', 'crm.match', 'crm.pickType', 'crm.sync', 'crm.candidates', 'crm.searchCompanies',
  // Only a person writes to the CRM (part 2); the lookups before a write ask the CRM with the key, as the candidates do.
  'crm.customerMatches', 'crm.earlier', 'crm.linkDeal', 'crm.createDeal',
  // Disconnecting changes the connection: a person's, never an agent's.
  'crm.disconnect',
  // Reading the CRM's totals asks the CRM with the key and writes as the CRM, as Read now does (Ruling 3); an agent reads
  // the kept totals in get_overview.
  'crm.totals',
];

/**
 * All a person at a partner may do: register a deal, read their own registrations, read what the company shares with
 * them in the one view, work in the plan there as their plan link lets them (part 2, decisions 3 and 9), change the
 * next step of a deal whose owner at the partner they are (joint pipeline, decision 12), and read a held review's deal
 * lines below its summary (joint pipeline, part 2, decision 9). Nothing else, old or new; nobody else runs these, an
 * agent at any level included.
 */
export const PARTNER_PERSON_COMMANDS: readonly CommandName[] = [
  'registrations.mine', 'registrations.submit', 'registrations.withdraw', 'partnerView.read', 'partnerView.deals', 'partnerView.cases', 'partnerView.reviews',
  'partnerView.plan', 'partnerView.nextStep', 'partnerView.reviewDeals',
];

/** What a command of the person needs on the link row: one tick, any one of several, or null (a live link, no tick). */
export type AccessNeed = PartnerAccess | readonly PartnerAccess[] | null;

/** Whether `access` holds what `need` asks: the tick, one of the ticks (none of an empty list), or anything for null. */
export const meets = (access: readonly PartnerAccess[], need: AccessNeed): boolean => {
  if (need === null) return true;
  return typeof need === 'string' ? access.includes(need) : need.some((tick) => access.includes(tick));
};

/**
 * Either deal tick opens a deal's next step to its owner at the partner (joint pipeline, decision 12): Register deals
 * shows it on their own registration, See all shared deals on the company's list.
 */
export const NEXT_STEP_NEED = ['registerDeals', 'sharedDeals'] as const satisfies readonly PartnerAccess[];

/**
 * The tick the company gave the person that each of their commands needs, on the session and on the link row both (as
 * `meets` reads it); null: a live link, without a particular tick (the menu, and the plan, which a plan link opens, not
 * a tick); a list: any one of them. [builder's call] (decision 9) A review's deal lines need Review summaries, as the
 * summary they sit below; See all shared deals is checked in the command, which answers no lines without it, so an
 * untick never ends a session there. Costs if wrong: an untick of See all shared deals hides the lines on the next read
 * instead of ending the session, and the check sits in the command, not in this list.
 */
export const ACCESS_NEEDED: Readonly<Partial<Record<CommandName, AccessNeed>>> = {
  'registrations.mine': 'registerDeals', 'registrations.submit': 'registerDeals', 'registrations.withdraw': 'registerDeals',
  'partnerView.read': null, 'partnerView.deals': 'sharedDeals', 'partnerView.cases': 'businessCase', 'partnerView.reviews': 'reviewSummaries',
  'partnerView.plan': null, 'partnerView.nextStep': NEXT_STEP_NEED, 'partnerView.reviewDeals': 'reviewSummaries',
};

/**
 * A company server's admin only (spec 2026-11-07 §7.1, plan 15): the members, the invites, and the company's name and
 * time zone. Hosted, the owner is the admin of a workspace of one.
 */
export const ADMIN_COMMANDS: readonly CommandName[] = [
  'members.setRole', 'members.remove', 'invites.list', 'invites.create', 'invites.cancel', 'company.rename', 'company.timezone',
  'trash.list', 'trash.restore',
  // The CRM panels on Integrations are the admin's, as Storage is [builder's call]: a partner manager reads the CRM and
  // picks a deal's partner type on Deals.
  'crm.connect', 'crm.setUp', 'crm.match', 'crm.candidates', 'crm.searchCompanies', 'crm.disconnect',
];

/**
 * All a company server's viewer may run: the reads, a database file's download, which is reading too, and turning off or
 * deleting their own webhooks, made when they had another role [builder's call]. No change, no decision, no link, no
 * import, no new webhook (spec 2026-11-07 §7.1).
 */
export const VIEWER_COMMANDS: readonly CommandName[] = [...READ_COMMANDS, 'files.export', 'webhooks.turnOff', 'webhooks.delete'];

/** A company server's members and invites: only a member runs them, within their role. */
const MEMBER_COMMANDS: readonly CommandName[] = ['members.list', 'members.setRole', 'members.remove', 'invites.list', 'invites.create', 'invites.cancel'];

/** The role rule, before every other (spec 2026-11-07 §7.2): an agent acts within its member's role too. */
function roleAllows(role: WorkspaceRole, command: CommandName, kind: Actor['kind']): boolean {
  if (role === 'admin') return true;
  if (role === 'partnerManager') return !ADMIN_COMMANDS.includes(command);
  // A viewer's agent reads, and nothing else (spec 2026-11-07 §7.1).
  return kind === 'agent' ? READ_COMMANDS.includes(command) : VIEWER_COMMANDS.includes(command);
}

/** Only an agent at level propose: a person doesn't propose, they act (agent proposals spec 5.2). */
const PROPOSE_COMMANDS: readonly CommandName[] = ['proposals.create', 'proposals.withdraw'];

/** Commands whose change is a `MarketChange`: a new market's info is judged as an `updateInfo` of it. */
const MARKET_CHANGE_COMMANDS: readonly CommandName[] = ['markets.change', 'markets.create'];

/** Commands judged change by change: without the change, `can` refuses them (it fails closed). */
const CHANGE_COMMANDS: readonly CommandName[] = ['partners.change', 'partners.import', 'partners.remove', 'markets.change'];

/** Changes that move a partner through a decision. An agent may only propose these. */
export const DECISION_CHANGES: readonly PartnerChange['kind'][] = [
  'setStep', 'markSigned', 'setStage', 'close', 'reopen', 'markExited', 'undoSigned', 'correctExit',
];

/**
 * Commands that are a decision as a whole. An agent may only propose these; the proposal flow comes later. Sharing a
 * case shows it outside (spec 8), and deleting one moves its file to the trash [builder's call]. The same for a MAP:
 * sending a link is a proposal (MAP spec 8), and deleting one trashes its file and turns its links off. Closing a review
 * starts the next horizon, and sharing its summary sends it to the partner (reviews spec 8).
 */
export const DECISION_COMMANDS: readonly CommandName[] = [
  'programs.delete', 'cases.share', 'cases.delete', 'maps.share', 'maps.delete', 'reviews.close', 'reviews.share',
];

/** All a person with a link may do, on their own MAP only (spec 4). Never a review: they see none (reviews spec 8). */
const LINK_COMMANDS: readonly CommandName[] = ['maps.read', 'maps.change'];

const has = (fields: Record<string, unknown>, key: string): boolean => Object.hasOwn(fields, key);

/**
 * A decision: moves a partner through the method, removes one, sets a 4C score (desk or confirmed), or adds a partner
 * or an account. Agents only propose these (agent proposals spec 5.2). Adding a partner or an account one at a time
 * would be the import an agent must propose [builder's call]. Any write of a Proposals row is one too: only the
 * proposals commands write those rows, directly to the store, after their own `can` [builder's call].
 */
export const isDecision = (change: PartnerChange): boolean => {
  if (DECISION_CHANGES.includes(change.kind)) return true;
  switch (change.kind) {
    case 'delete':
      return change.entity === 'partner' || change.entity === 'proposalItem';
    case 'add':
      return change.entity === 'partner' || change.entity === 'account' || change.entity === 'proposalItem';
    case 'update':
      return change.entity === 'proposalItem'
        || (change.entity === 'partner' && (has(change.patch, 'desk') || has(change.patch, 'confirmed')));
    default:
      return false;
  }
};

/**
 * A market decision: a market's status and its status note (spec 4, `propose_market_status`), a partner
 * hypothesis's status (agent proposals spec 5.2), or deleting a hypothesis. Agents only propose these.
 */
export const isMarketDecision = (change: MarketChange): boolean => {
  switch (change.kind) {
    case 'updateInfo':
      return has(change.patch, 'status') || has(change.patch, 'statusNote');
    case 'add':
      return change.entity === 'hypothesis' && has(change.values, 'status');
    case 'update':
      return change.entity === 'hypothesis' && has(change.patch, 'status');
    case 'delete':
      // Deleting a hypothesis would get around "Dropped", the person's decision (question 34, builder's call 2026-11-12).
      return change.entity === 'hypothesis';
    default:
      return false;
  }
};

/**
 * The resource's owner only; on a company server, within the member's role first (`roleAllows`). An agent acts with that person's access: reads always, changes at level `change` or
 * `propose`, proposals at `propose`, never a decision. A person with a link reads and changes the one MAP it is for
 * (`resource.mapId`), and nothing else; which side they may change is the MAP's own rule (`canChangeMap`). A person at a
 * partner runs only `PARTNER_PERSON_COMMANDS`, for `resource.accountId` being their own company's account.
 *
 * `change` is a `MarketChange` for `markets.change` and `markets.create` (the new market's info as an `updateInfo`),
 * and a `PartnerChange` for the partner commands.
 */
export function can(
  actor: Actor, command: CommandName, resource: { ownerUserId: string; mapId?: string; accountId?: string }, change?: PartnerChange | MarketChange,
): boolean {
  if (actor.userId !== resource.ownerUserId) return false;
  if (actor.kind !== 'link' && actor.kind !== 'partnerPerson' && actor.member && !roleAllows(actor.member.role, command, actor.kind)) return false;
  // Members and invites are a company server's: without a member (hosted, a test user) there is nothing to manage.
  if (MEMBER_COMMANDS.includes(command) && (actor.kind === 'link' || actor.kind === 'partnerPerson' || !actor.member)) return false;
  // The person at a partner: their commands, for their own company's account and their own tick (none for the menu); a
  // resource without an account is refused (fails closed). Everyone else is refused these commands, here, before any
  // owner shortcut.
  if (actor.kind === 'partnerPerson') {
    const needed = ACCESS_NEEDED[command];
    return PARTNER_PERSON_COMMANDS.includes(command) && needed !== undefined && !!resource.accountId
      && resource.accountId === actor.accountId && meets(actor.access, needed);
  }
  if (PARTNER_PERSON_COMMANDS.includes(command)) return false;
  if (actor.kind === 'link') return LINK_COMMANDS.includes(command) && resource.mapId !== undefined && resource.mapId === actor.mapId;
  if (PROPOSE_COMMANDS.includes(command)) return actor.kind === 'agent' && actor.level === 'propose';
  // Fails closed: a partner change, import or removal, and a market change, are judged change by change, so they need
  // the change. A removal passes the partner type's delete, a decision: only a person removes a partner type.
  if (!change && CHANGE_COMMANDS.includes(command)) return false;
  if (actor.kind === 'owner') return true;
  if (OWNER_ONLY_COMMANDS.includes(command) || DECISION_COMMANDS.includes(command)) return false;
  if (READ_COMMANDS.includes(command)) return true;
  // An import adds partners: an agent proposes them instead (spec 5.2).
  if (command === 'partners.import') return false;
  if (!levelAtLeast(actor.level, 'change')) return false;
  if (!change) return true;
  return MARKET_CHANGE_COMMANDS.includes(command) ? !isMarketDecision(change as MarketChange) : !isDecision(change as PartnerChange);
}
