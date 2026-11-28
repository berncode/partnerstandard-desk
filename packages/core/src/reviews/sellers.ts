// The sellers of a channel review's prep (operating models, decision 10): the account's Sellers, then anyone else who owns
// one of this type's deals, each with what the deals list shows they did in the period. Pure: no I/O. A line holds no
// value (Method, not a CRM).
import type { Deal, DealStage } from '../deals/types';
import { openStage } from '../deals/stages';
import { DEAL_STAGES } from '../deals/types';
import type { Registration } from '../deals/registrations';
import type { IsoDate, Person } from '../partners/types';

export interface SellerLine {
  personId: string;
  name: string;
  activeSeller: boolean;
  /** Deals this person registered for this partner type in the period. */
  registered: number;
  /**
   * The stages of the open deals they own that reached their stage in the period, or whose day it reached it is not
   * known, in stage order (an open deal that sat at its stage since before the period is not counted).
   */
  open: DealStage[];
  /** The days they won a deal they own, newest first. */
  won: IsoDate[];
  /** The days they lost a deal they own, newest first. */
  lost: IsoDate[];
}

export interface SellerLinesInput {
  people: readonly Person[];
  /** The partner's account: only its people are listed. */
  accountId: string;
  partnerId: string;
  deals: readonly Deal[];
  registrations: readonly Registration[];
  /** The period's days, both included. */
  from: IsoDate;
  until: IsoDate;
}

const inPeriod = (day: IsoDate | null, from: IsoDate, until: IsoDate): day is IsoDate => day !== null && day >= from && day <= until;
const newestFirst = (a: IsoDate, b: IsoDate) => b.localeCompare(a);

/**
 * One line per seller of the account in People order, then per anyone else of the account who owns one of this type's
 * deals, in People order too. What each did, from the deals list: deals registered by them in the period; open deals
 * they own that got to their stage in the period [builder's call: the scorecard asks who took a selling step in the
 * period, so an open deal that has sat at its stage since before it is not a step; one whose day is not known counts,
 * since hiding it would be a guess; costs if wrong: an old deal shows or hides]; deals they won or lost in the period.
 * A person who is not a Seller is listed when they own one of the deals (see the end); a contact who only
 * registered a deal, owning none, is left out [builder's call, as decision 10 names owners; costs if wrong: a registrant
 * who is no seller is missing]. A registration counts in any state [builder's call: it was registered
 * whatever the answer; costs if wrong: a declined one counts].
 */
export function sellerLines(input: SellerLinesInput): SellerLine[] {
  const { partnerId, from, until } = input;
  const deals = input.deals.filter((d) => d.partnerId === partnerId);
  const registrations = input.registrations.filter((r) => r.partnerId === partnerId && inPeriod(r.registeredOn, from, until));
  const lines = input.people.filter((p) => p.accountId === input.accountId).map((p): SellerLine => {
    const owned = deals.filter((d) => d.partnerOwnerId === p.id);
    const stages = owned
      .filter((d) => d.status === 'open' && (d.stageSince === null || inPeriod(d.stageSince, from, until)))
      .map((d) => openStage(d)!);
    const closedOn = (status: 'won' | 'lost') => owned
      .filter((d) => d.status === status && inPeriod(d.closedOn, from, until)).map((d) => d.closedOn!).sort(newestFirst);
    return {
      personId: p.id, name: p.name, activeSeller: p.activeSeller,
      registered: registrations.filter((r) => r.registeredById === p.id).length,
      open: stages.sort((a, b) => DEAL_STAGES.indexOf(a) - DEAL_STAGES.indexOf(b)),
      won: closedOn('won'), lost: closedOn('lost'),
    };
  });
  // [builder's call, decision 10] Anyone else is listed when they own a deal of this type that is open now (whatever day it
  // reached its stage) or won or lost in the period, so a stalled owner shows with "no deal in this period". Costs if wrong:
  // an owner of an old open deal stands on the list with nothing done.
  const owners = new Set(deals.filter((d) => d.partnerOwnerId !== null
    && (d.status === 'open' || inPeriod(d.closedOn, from, until))).map((d) => d.partnerOwnerId));
  const isSeller = new Set(input.people.filter((p) => p.role === 'seller').map((p) => p.id));
  return [...lines.filter((l) => isSeller.has(l.personId)), ...lines.filter((l) => !isSeller.has(l.personId) && owners.has(l.personId))];
}
