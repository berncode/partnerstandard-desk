// The CRM tab of the Deals file: what a connected CRM's stages, owners and picks mean in Desk, and the problems a sync
// found. One row says "this CRM thing is this Desk thing". Pure: the commands read the CRM and the file.
import { z } from 'zod';
import { COPY } from '@partner-desk/copy';
import type { ApplyFailure, ApplyOutcome } from '../shared/outcome';
import { idSchema, toFieldErrors, updatedAtSchema, updatedBySchema } from '../shared/schemas';
import type { ChangeStamp } from '../shared/stamp';
import type { IsoDateTime } from '../partners/types';
import type { DealBook, DealStage } from './types';

/**
 * Older files have no `kept` row (final review, A1): it came after the first three kinds and `problem`; nor a `made`
 * row, which came with writing to the CRM; nor a `pipeline` row, which came with HubSpot; nor a `totals` row, which came
 * with the Overview's CRM numbers.
 */
export const CRM_ROW_KINDS = ['stage', 'partner', 'pick', 'problem', 'kept', 'made', 'pipeline', 'totals'] as const;
export type CrmRowKind = (typeof CRM_ROW_KINDS)[number];
/** What a CRM stage means in Desk: one of the four open stages, or the end of the deal. */
export type CrmDeskStage = DealStage | 'won' | 'lost';

/**
 * One row of the CRM tab. `desk` by kind: stage, a `CrmDeskStage`; partner, a Desk account id; pick, a Desk partner id
 * (a Partners row); problem, a problem code; kept, a CRM deal's Desk id and Desk-only fields while it is off the list
 * (JSON, read-plan.ts), given back when it comes back under the same partner type; made, the registration a CRM deal
 * Desk created came from, or '' (a deal Desk had before it was connected); pipeline, `partners` for a pipeline ticked
 * as holding partner deals, or `new` for the ticked one new deals from Desk go to; totals, the CRM's numbers of one
 * total as JSON (crm/totals.ts), its `updatedAt` when they were read.
 */
export interface CrmRow {
  /** 'cr_' + 6 characters. */
  id: string;
  kind: CrmRowKind;
  /**
   * The CRM's own id for the stage, the company (or the choice's value, where partners are choices), the pick, the deal
   * the problem is about, the deal Desk made, or the pipeline; for totals, which total: `open`, `undated`, or
   * `won:<from>:<to>` (crm/totals.ts).
   */
  crmId: string;
  /** The CRM's name for it, as the CRM shows it; '' for totals. */
  crmName: string;
  desk: string;
  updatedAt: IsoDateTime | null;
  updatedBy: string;
}

export const crmRowSchema = z.object({
  id: idSchema,
  kind: z.enum(CRM_ROW_KINDS),
  crmId: z.string().min(1, COPY.REQUIRED('CRM id')),
  crmName: z.string(),
  desk: z.string(),
  updatedAt: updatedAtSchema,
  updatedBy: updatedBySchema,
}) satisfies z.ZodType<CrmRow>;

export type CrmRowChange =
  | { kind: 'crmPut'; row: Omit<CrmRow, 'updatedAt' | 'updatedBy'> }
  | { kind: 'crmDrop'; id: string };

const GONE: ApplyFailure = { ok: false, error: 'not_found', message: COPY.GONE };

/** Puts a CRM row in place of the one with its id, or at the end; or drops one by id. */
export function applyCrmRowChange(book: DealBook, change: CrmRowChange, stamp: ChangeStamp): ApplyOutcome<DealBook> {
  if (change.kind === 'crmDrop') {
    if (!book.crm.some((row) => row.id === change.id)) return GONE;
    return { ok: true, value: { ...book, crm: book.crm.filter((row) => row.id !== change.id) }, entityId: null };
  }
  const result = crmRowSchema.safeParse({ ...change.row, updatedAt: stamp.now, updatedBy: stamp.actor });
  if (!result.success) {
    return { ok: false, error: 'invalid', message: COPY.FIX_FIELDS, fieldErrors: toFieldErrors(result.error) };
  }
  const crm = book.crm.slice();
  const at = crm.findIndex((row) => row.id === result.data.id);
  if (at === -1) crm.push(result.data);
  else crm[at] = result.data;
  return { ok: true, value: { ...book, crm }, entityId: result.data.id };
}
