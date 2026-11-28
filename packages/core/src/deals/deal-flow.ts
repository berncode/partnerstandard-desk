// The deal-flow agreement: once per partner type, who leads each of its deals' four stages (owner, point 12, answer D).
// One row per partner type on the Deals file's Deal flow tab; a deal's own `lead` is a change for its current stage
// only (changes.ts). Pure: the commands read the file and check the partner.
import { z } from 'zod';
import { COPY } from '@partner-desk/copy';
import { newId } from '../ids';
import type { IsoDateTime } from '../partners/types';
import type { ApplyFailure, ApplyOutcome } from '../shared/outcome';
import { idSchema, toFieldErrors, updatedAtSchema, updatedBySchema } from '../shared/schemas';
import type { ChangeStamp } from '../shared/stamp';
import { openStage } from './stages';
import { DEAL_STAGES, type Deal, type DealBook, type DealStage } from './types';

/** Who leads a stage: we, the partner, or both together. In this order everywhere (the file's dropdown, the screens). */
export const DEAL_LEADS = ['us', 'partner', 'together'] as const;
export type DealLead = (typeof DEAL_LEADS)[number];
/** Each of the four stages' lead; null: not set. */
export type DealFlowLeads = Record<DealStage, DealLead | null>;

export interface DealFlow extends DealFlowLeads {
  /** 'df_' + 6 characters. */
  id: string;
  /** A Partners row: one partner type of one company. */
  partnerId: string;
  updatedAt: IsoDateTime | null;
  updatedBy: string;
}

/** Setting a partner type's agreement: all four stages, from a read at `expectedUpdatedAt` (null: it had none). */
export type DealFlowChange = { kind: 'setFlow'; partnerId: string; leads: DealFlowLeads; expectedUpdatedAt: IsoDateTime | null };

const leadSchema = z.enum(DEAL_LEADS).nullable();

export const dealFlowSchema = z.object({
  id: idSchema,
  partnerId: z.string().min(1, COPY.REQUIRED('Partner')),
  registered: leadSchema,
  first_call: leadSchema,
  demo: leadSchema,
  negotiation: leadSchema,
  updatedAt: updatedAtSchema,
  updatedBy: updatedBySchema,
}) satisfies z.ZodType<DealFlow>;

const CONFLICT: ApplyFailure = { ok: false, error: 'conflict', message: COPY.CONFLICT };

/**
 * The partner type's agreement: its first row. [builder's call] (plan decision 12) A second row of the same partner,
 * typed by hand, is read and kept, never set or written. Costs if wrong: none.
 */
export function dealFlowOf(book: { readonly dealFlows: readonly DealFlow[] }, partnerId: string): DealFlow | null {
  return book.dealFlows.find((flow) => flow.partnerId === partnerId) ?? null;
}

/** The four leads of an agreement; none set without one. */
export function leadsOf(flow: DealFlow | null): DealFlowLeads {
  return Object.fromEntries(DEAL_STAGES.map((stage) => [stage, flow?.[stage] ?? null])) as DealFlowLeads;
}

/** What a deal shows as its lead: who leads, and whether that is a change for this deal from the agreement. */
export interface ShownLead {
  lead: DealLead;
  changed: boolean;
}

/**
 * The lead a deal shows for its stage (`openStage`, so a deal with no stage reads Registered's): none once won or lost;
 * else the deal's own, `changed` when it differs from the agreement's for that stage; else the agreement's; else none.
 */
export function shownLead(deal: Pick<Deal, 'status' | 'stage' | 'lead'>, flow: DealFlow | null): ShownLead | null {
  const stage = openStage(deal);
  return stage === null ? null : shownLeadFor(deal, leadsOf(flow)[stage]);
}

/**
 * `shownLead` from the agreement's lead for the deal's stage alone (`agreed`), for a screen that has only that lead, as a
 * deal row does. [builder's call] One rule in one place, not a copy of it in the row. Costs if wrong: one export.
 */
export function shownLeadFor(deal: Pick<Deal, 'status' | 'stage' | 'lead'>, agreed: DealLead | null): ShownLead | null {
  if (openStage(deal) === null) return null;
  if (deal.lead !== null) return { lead: deal.lead, changed: deal.lead !== agreed };
  return agreed === null ? null : { lead: agreed, changed: false };
}

/**
 * Sets a partner type's agreement (plan decision 13): a new `df_` row when the partner has none and `expectedUpdatedAt`
 * is null; its first row when that row's `updatedAt` is `expectedUpdatedAt`; anything else is a conflict. Only the four
 * stages are taken, each one of the three leads or none; a lead that isn't is refused at its stage.
 * [builder's call] Clearing all four keeps the row, with its new time. Costs if wrong: an empty row in the file.
 */
export function applyDealFlowChange(book: DealBook, change: DealFlowChange, stamp: ChangeStamp): ApplyOutcome<DealBook> {
  const index = book.dealFlows.findIndex((flow) => flow.partnerId === change.partnerId);
  const current = index === -1 ? null : book.dealFlows[index]!;
  if (current === null ? change.expectedUpdatedAt !== null : current.updatedAt !== change.expectedUpdatedAt) return CONFLICT;
  const given = (change.leads ?? {}) as Record<string, unknown>;
  const leads = Object.fromEntries(DEAL_STAGES.map((stage) => [stage, given[stage]]));
  const row = {
    id: current?.id ?? (stamp.newId ?? newId)('dealFlow'), partnerId: change.partnerId, ...leads, updatedAt: stamp.now, updatedBy: stamp.actor,
  };
  const result = dealFlowSchema.safeParse(row);
  if (!result.success) return { ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: toFieldErrors(result.error) };
  const dealFlows = book.dealFlows.slice();
  if (index === -1) dealFlows.push(result.data);
  else dealFlows[index] = result.data;
  return { ok: true, value: { ...book, dealFlows }, entityId: result.data.id };
}
