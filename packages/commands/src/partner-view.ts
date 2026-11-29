// The one view of a person at a partner (`/p`, partner access part 2): the menu of what they may open, all shared deals
// of their company, the business cases the company shared and the review summaries it sent. Every command here is the
// person's own and only reads (a deal's next step is changed by `changeNextStepInView`, partner-next-step.ts): it checks
// their People row, their address's hash and their link row's tick itself on every call (`viewStanding`), records no
// event and writes nothing. What the person may read is decided here, field by
// field: never a row's `updatedBy`, an address, a token, our side of a case or another partner's anything. A case and a
// summary are opened by id through `readSharedCase` (cases.ts) and `readSentSummary` (review-links.ts).
import {
  DEAL_STAGES, PARTNER_ACCESS, dealFlowOf, leadsOf, openStage, shownLead, sortDeals, viewKindsOf, type Currency, type CrmKind, type DealBook, type DealBroughtBy,
  type DealFlowLeads, type DealStage, type DealStatus, type IsoDate, type IsoDateTime, type Partner, type PartnerAccess, type Registration, type ShownLead,
  type ViewKind,
} from '@partner-desk/core';
import type { PartnerType } from '@partner-desk/method';
import { z } from 'zod';
import type { Actor } from './actor';
import type { Deps } from './deps';
import { ownerTimeZone } from './map-shared';
import { mayChangeNextStep } from './partner-next-step';
import { myRegistrationOf, type MyRegistration } from './partner-page';
import { ownType, planLinksOf, viewStanding, viewUnavailable, type Standing } from './partner-standing';
import { invalid, ok, type CommandResult } from './result';
import { factsRules } from './shared';

const emptyInput = z.object({}).strict();

export interface PartnerTypeRef { partnerId: string; partnerType: PartnerType }

export interface PartnerView {
  personName: string;
  partnerName: string;
  kinds: ViewKind[];
  /** Ticks on the link row now: which Deals parts to show. */
  access: PartnerAccess[];
  /** One per partner type with a MAP where the person holds a partner-side plan link (decision 3), Partners order. */
  plans: Array<PartnerTypeRef & { mapId: string }>;
  partnerTypes: PartnerTypeRef[];
  now: IsoDateTime;
}

/**
 * A deal as the person at the partner sees it (decision 11): its id to key a row and, for its owner at the partner, to
 * change its next step (joint pipeline, decision 12).
 */
export interface SharedDeal {
  id: string;
  partnerId: string;
  customer: string;
  name: string;
  value: number | null;
  status: DealStatus;
  /**
   * An open deal's stage as every screen shows it (none reads as the first); null once won or lost. [builder's call] (plan
   * decision 9) Never the day it got there. Costs if wrong: one field, one line.
   */
  stage: DealStage | null;
  closedOn: IsoDate | null;
  broughtBy: DealBroughtBy;
  /** The typed name of our owner. */
  ourOwner: string;
  /** The People name of the partner's owner when that is a person of the person's own company, else null. */
  partnerOwnerName: string | null;
  nextStep: string;
  /** Whether this person may change the next step (`mayChangeNextStep`, the rule the write checks): Change beside it. */
  mayChangeNextStep: boolean;
  /** Who leads an open deal's stage, as the company's row shows it (`shownLead`): none once won or lost, or with nothing set. */
  lead: ShownLead | null;
}

export interface SharedRegistration extends MyRegistration {
  /** The People name of who registered it when that is a person of the person's own company, else null. */
  registeredByName: string | null;
}

export interface SharedDeals {
  partnerName: string;
  currency: Currency | null;
  timeZone: string;
  now: IsoDateTime;
  partnerTypes: PartnerTypeRef[];
  /** `sortDeals` order. */
  deals: SharedDeal[];
  /** Newest registered first. */
  registrations: SharedRegistration[];
  /**
   * The deal-flow agreement of each of the company's partner types that has one with a stage set, Partners order: the four
   * leads only, never the row's id, time or who set it.
   */
  flows: Array<{ partnerId: string; leads: DealFlowLeads }>;
  /**
   * The CRM the company's deals come from, and when it was last read: for the line that says how old the list is. Never
   * the address, the key, a stage's name or a link. Null without a connection. A connection whose key was refused keeps
   * its last read time.
   */
  crm: { kind: CrmKind; lastReadAt: IsoDateTime | null } | null;
}

export interface SharedCaseRow { caseId: string; partnerId: string; partnerType: PartnerType; sharedAt: IsoDateTime }

export interface SentSummaryRow { mapId: string; reviewId: string; partnerId: string; partnerType: PartnerType; heldOn: IsoDate; sentAt: IsoDateTime }

const refOf = (p: Partner): PartnerTypeRef => ({ partnerId: p.id, partnerType: p.partnerType });

/**
 * The menu: the kinds the link row ticks, and the plan of each partner type whose MAP holds a plan link of the person
 * (decision 3): not revoked, partner side, the same address hash as the personal link, of the same owner. An idle plan
 * link (90 days unused) still counts; a revoked one never does (owner, 2026-11-27): a person who uses the view never opens
 * the plan link itself. [builder's call] (decision 7) The menu is decided from our tables and the Partners file only; the
 * MAP's People is checked when the plan opens, so a person taken out of a MAP's People by hand sees the item and its "no
 * longer shared" note. Costs if wrong: one MAP read per partner type on every page.
 */
export async function readPartnerView(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<PartnerView>> {
  if (!emptyInput.safeParse(input).success) return invalid();
  const who = await viewStanding(deps, actor, 'partnerView.read');
  if (!who.ok) return who;
  const s = who.standing;
  const owner = s.entry.ownerUserId;
  const plans: PartnerView['plans'] = [];
  for (const type of s.types) {
    const map = await deps.directory.mapFor(s.named.companyId, type.id);
    if (!map || !ownType(s, map)) continue;
    // The cheap half of the page's check (`planLinksOf`); the page also wants the link's person in the MAP's People.
    const held = planLinksOf(await deps.mapLinks.listForMap(map.mapId), { mapId: map.mapId, ownerUserId: owner, emailHash: s.link.emailHash });
    if (held.length > 0) plans.push({ ...refOf(type), mapId: map.mapId });
  }
  const access = PARTNER_ACCESS.filter((kind) => s.link.access.includes(kind));
  return ok({
    personName: s.person.name, partnerName: s.partnerName, kinds: viewKindsOf(access, plans.length > 0), access, plans,
    partnerTypes: s.types.map(refOf), now: deps.clock(),
  });
}

/**
 * All shared deals (decision 11, "as you see it"): every deal and every registration, in any state, of a partner type of
 * the person's company. [builder's call] (decision 11) Field by field as `SharedDeal` and `SharedRegistration` say: no
 * customer website on a deal, since the spec's list leaves it out; names only of people of the person's own company.
 * Costs if wrong: one field. No Deals file: empty lists, and none is made. A file of another owner, or one the store
 * can't read: unavailable, never `forbidden`.
 * [builder's call] (operating models, decision 17) The deal-flow agreements and each open deal's lead come with See all
 * shared deals only, field by field: each agreement's four leads, and a deal's lead and whether it is changed for that
 * deal. Register deals alone reads neither (its read is `readMyRegistrations`). Costs if wrong: a person with Register
 * deals only doesn't see who leads. An agreement with no stage set is left out, as if there were none.
 */
export async function readSharedDeals(deps: Deps, actor: Actor, input: unknown): Promise<CommandResult<SharedDeals>> {
  if (!emptyInput.safeParse(input).success) return invalid();
  const who = await viewStanding(deps, actor, 'partnerView.deals');
  if (!who.ok) return who;
  const s = who.standing;
  const owner = s.entry.ownerUserId;
  const facts = factsRules(deps, s.named.companyId, (found) => found.ownerUserId === owner);
  const found = await deps.directory.dealBook(s.named.companyId);
  let book: DealBook | null = null;
  if (found) {
    if (found.ownerUserId !== owner) return viewUnavailable('file_not_found');
    const read = await deps.dealBooks.read({ fileId: found.fileId });
    if (!read.ok) return viewUnavailable(read.error);
    book = read.snapshot.value;
  }
  const types = new Map(s.types.map((t) => [t.id, t]));
  const nameOf = colleagueName(s);
  const deals: SharedDeal[] = sortDeals((book?.deals ?? []).filter((d) => types.has(d.partnerId))).map((d) => ({
    id: d.id, partnerId: d.partnerId, customer: d.customer, name: d.name, value: d.value, status: d.status, stage: openStage(d), closedOn: d.closedOn,
    broughtBy: d.broughtBy, ourOwner: d.ourOwner, partnerOwnerName: nameOf(d.partnerOwnerId), nextStep: d.nextStep,
    mayChangeNextStep: mayChangeNextStep(d, s.person.id, types.get(d.partnerId)!),
    lead: leadOf(d, book),
  }));
  const flows = s.types.flatMap((type) => {
    const leads = leadsOf(book ? dealFlowOf(book, type.id) : null);
    return DEAL_STAGES.some((stage) => leads[stage] !== null) ? [{ partnerId: type.id, leads }] : [];
  });
  // The person's own waiting rows carry their stamp, for Withdraw (ruling F3: their own registration, whichever list shows
  // it), and only while Register deals is ticked, on the link row and in the session: Withdraw needs it. No other row
  // does. [builder's call] An own row once answered carries none here (its own list answers null). Costs if wrong: none.
  const mayWithdraw = s.link.access.includes('registerDeals') && s.named.access.includes('registerDeals');
  const stamped = (r: Registration) => mayWithdraw && r.registeredById === s.person.id && r.state === 'waiting';
  const registrations: SharedRegistration[] = (book?.registrations ?? []).filter((r) => types.has(r.partnerId))
    .sort((a, b) => b.registeredAt.localeCompare(a.registeredAt))
    // The deal's own row above has the next step: an accepted registration here shows none (plan decision 10).
    .map((r) => ({ ...myRegistrationOf(r, book?.deals ?? [], { nextStep: false, stamp: stamped(r) }), registeredByName: nameOf(r.registeredById) }));
  const { currency } = await facts;
  const connection = await deps.crmConnections.forCompany(s.named.companyId);
  const crm = connection && connection.status !== 'off' && connection.userId === owner ? { kind: connection.kind, lastReadAt: connection.lastReadAt } : null;
  return ok({
    partnerName: s.partnerName, currency, timeZone: await ownerTimeZone(deps, owner), now: deps.clock(), partnerTypes: s.types.map(refOf),
    deals, registrations, flows, crm,
  });
}

/** A deal's shown lead, field by field. */
function leadOf(deal: DealBook['deals'][number], book: DealBook | null): ShownLead | null {
  const shown = shownLead(deal, book ? dealFlowOf(book, deal.partnerId) : null);
  return shown === null ? null : { lead: shown.lead, changed: shown.changed };
}

/** The People name of a person of the standing person's own company; null for anyone else, an empty name, or none. */
function colleagueName(s: Standing): (personId: string | null) => string | null {
  return (personId) => {
    if (personId === null) return null;
    const found = s.book.people.find((p) => p.id === personId && p.accountId === s.person.accountId);
    return found?.name.trim() || null;
  };
}

/**
 * The business cases shared with the person's company (decision 12): those of its partner types with a working share
 * link, newest link first. A stopped link takes a case out at once. [builder's call] (decision 12) A row shows the
 * partner type and the day the current link was made, never the case's title, which is ours. Costs if wrong: one field.
 * Reads our tables only.
 */
export async function listSharedCases(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ cases: SharedCaseRow[]; timeZone: string; now: IsoDateTime }>> {
  if (!emptyInput.safeParse(input).success) return invalid();
  const who = await viewStanding(deps, actor, 'partnerView.cases');
  if (!who.ok) return who;
  const s = who.standing;
  const owner = s.entry.ownerUserId;
  const cases: SharedCaseRow[] = [];
  for (const listed of await deps.directory.businessCases(s.named.companyId)) {
    const type = ownType(s, { ...listed, companyId: s.named.companyId });
    if (!type) continue;
    const active = await deps.shareLinks.activeFor(owner, listed.caseId);
    if (active) cases.push({ caseId: listed.caseId, partnerId: type.id, partnerType: type.partnerType, sharedAt: active.createdAt });
  }
  cases.sort((a, b) => b.sharedAt.localeCompare(a.sharedAt));
  return ok({ cases, timeZone: await ownerTimeZone(deps, owner), now: deps.clock() });
}

/**
 * The review summaries the company sent (decision 13): from each MAP of a partner type of the person's company, its held
 * reviews with a working summary link, newest held first. Read with `deps.maps.read`, not `readMap`, whose answer to a
 * link holder leaves the reviews out. A review row that can't be read is left out, as in every read. [builder's call]
 * (decision 13) A MAP file that can't be read makes the list unavailable, never a list that silently lacks a summary;
 * costs if wrong: a partial list with a note. [builder's call] A MAP file in the trash is left out: its summary link shows
 * "gone" too. Costs if wrong: one condition.
 */
export async function listSentSummaries(
  deps: Deps, actor: Actor, input: unknown,
): Promise<CommandResult<{ summaries: SentSummaryRow[]; timeZone: string; now: IsoDateTime }>> {
  if (!emptyInput.safeParse(input).success) return invalid();
  const who = await viewStanding(deps, actor, 'partnerView.reviews');
  if (!who.ok) return who;
  const s = who.standing;
  const owner = s.entry.ownerUserId;
  const summaries: SentSummaryRow[] = [];
  for (const type of s.types) {
    const map = await deps.directory.mapFor(s.named.companyId, type.id);
    if (!map || !ownType(s, map)) continue;
    const read = await deps.maps.read({ fileId: map.fileId });
    if (!read.ok) {
      if (read.error === 'file_not_found') continue;
      return viewUnavailable(read.error);
    }
    for (const review of read.snapshot.value.reviews) {
      if (review.state !== 'held' || review.heldOn === null) continue;
      const active = await deps.reviewLinks.activeFor(owner, map.mapId, review.id);
      if (active) {
        summaries.push({
          mapId: map.mapId, reviewId: review.id, partnerId: type.id, partnerType: type.partnerType, heldOn: review.heldOn, sentAt: active.createdAt,
        });
      }
    }
  }
  summaries.sort((a, b) => b.heldOn.localeCompare(a.heldOn) || b.sentAt.localeCompare(a.sentAt));
  return ok({ summaries, timeZone: await ownerTimeZone(deps, owner), now: deps.clock() });
}
