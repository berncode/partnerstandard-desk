import type { RegistrationIdKind } from '../ids';
import type { IsoDate, IsoDateTime } from '../partners/types';
import type { CrmRow } from './crm-rows';
import type { DealFlow, DealLead } from './deal-flow';
import type { Registration } from './registrations';

export const DEAL_STATUSES = ['open', 'won', 'lost'] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];
/** Where an open deal stands, in order (owner, 2026-11-27). It sits beside the status, which stays the source of counts. */
export const DEAL_STAGES = ['registered', 'first_call', 'demo', 'negotiation'] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
/** 'unset': a deal that came from a CRM, where nobody has said yet who brought it. */
export const DEAL_BROUGHT_BY = ['partner', 'us', 'unset'] as const;
export type DealBroughtBy = (typeof DEAL_BROUGHT_BY)[number];
/**
 * The Deals file's rows: a deal on the Deals tab, a registration on the Registrations tab, a partner type's deal-flow
 * agreement on the Deal flow tab, a CRM row on the CRM tab.
 */
export type DealEntity = 'deal' | RegistrationIdKind | 'dealFlow' | 'crmRow';

export interface Deal {
  /** 'd_' + 6 characters. */
  id: string;
  /** A Partners row: one partner type of one company. Fixed after add. */
  partnerId: string;
  /** Required, 1 to 200 characters. */
  customer: string;
  /** '' when none. */
  customerWebsite: string;
  /** The field "Deal". '' when none; at most 120. */
  name: string;
  /** 0 or more, in the Company facts currency. */
  value: number | null;
  status: DealStatus;
  /**
   * An open deal's stage. Null: none (a deal saved before stages) or a cell the codec could not read: it reads as the
   * first (`openStage`). Kept, unshown, while won or lost.
   */
  stage: DealStage | null;
  /** The day the deal got to its stage, or was opened again. Null: not known. Set only by core's rules. */
  stageSince: IsoDate | null;
  /** Null while open; set while won or lost. */
  closedOn: IsoDate | null;
  broughtBy: DealBroughtBy;
  /** A typed name, '' when none; at most 120. */
  ourOwner: string;
  /** A People id of the partner's account. */
  partnerOwnerId: string | null;
  /** One line, at most 300. */
  nextStep: string;
  /**
   * Who leads this deal's current stage, as a change for this deal from its partner type's agreement (deal-flow.ts).
   * Null: as agreed. It holds for the stage it was set at: a move, Won, Lost or reopening clears it (changes.ts).
   */
  lead: DealLead | null;
  /**
   * The deal's id in the connected CRM; null: Desk holds the deal. Set only by the CRM sync and by Desk's own writes to
   * the CRM (an accept, `crmLink`), never by a patch from a screen.
   */
  crmId: string | null;
  updatedAt: IsoDateTime | null;
  updatedBy: string;
}

export interface DealBook {
  companyId: string;
  deals: Deal[];
  registrations: Registration[];
  /** One row per partner type that has a deal-flow agreement; a second row for one, typed by hand, is never set. */
  dealFlows: DealFlow[];
  /** What a connected CRM's stages, owners and picks mean in Desk, and the problems the sync found (crm-rows.ts). */
  crm: CrmRow[];
}
