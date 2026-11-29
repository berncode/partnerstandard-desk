import { z } from 'zod';
import { COPY } from '@partner-desk/copy';
import { CASE_SOURCES } from '../cases/types';
import { DEAL_CUSTOMER_MAX, DEAL_NAME_MAX, DEAL_NEXT_STEP_MAX, DEAL_OWNER_MAX } from '../deals/schemas';
import { STAGE_CHOICES } from '../deals/stages';
import { idSchema, isoDateSchema, text } from '../shared/schemas';
import { PERCENT_KEYS } from './scorecard';
import { HYPOTHESIS_ANSWERS, REVIEW_ITEM_KINDS, REVIEW_STATES, SCORE_KEYS, type ReviewDeal } from './types';

const nullableDate = isoDateSchema.nullable();
const amount = z.number().min(0, 'Use 0 or more').nullable();

export const reviewSchema = z.object({
  id: idSchema,
  horizon: z.number().int().min(1, 'A horizon starts at 1'),
  state: z.enum(REVIEW_STATES),
  heldOn: nullableDate,
  caseId: idSchema.nullable(),
  decisions: text,
  relationshipNote: text,
  nextHorizonDays: z.number().int().min(7, 'Use at least 7 days').max(730, 'Use at most 730 days'),
  includeScorecard: z.boolean(),
  summarySentAt: z.string().nullable(),
  summarySentTo: text,
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});

/** A number's fields without its row rule: zod can't omit or pick from a refined object (the change schema needs to). */
export const reviewNumberObject = z.object({
  id: idSchema,
  reviewId: idSchema,
  key: z.enum(SCORE_KEYS),
  actual: amount,
  target: amount,
  source: z.enum(CASE_SOURCES as [string, ...string[]]).nullable(),
  note: text,
  nextTarget: amount,
});

/**
 * A number's row rules: Would recommend us is from 0 to 10, and the two percent numbers (PERCENT_KEYS: Customer
 * satisfaction with delivery, Integration uptime) from 0 to 100, said at the field that is over (final review A2).
 */
export const reviewNumberSchema = reviewNumberObject.refine(
  (row) => row.key !== 'recommend' || [row.actual, row.target, row.nextTarget].every((n) => n === null || n <= 10),
  { message: 'Use a number from 0 to 10', path: ['actual'] },
).superRefine((row, ctx) => {
  if (!PERCENT_KEYS.includes(row.key)) return;
  for (const field of ['actual', 'target', 'nextTarget'] as const) {
    const n = row[field];
    if (n !== null && n > 100) ctx.addIssue({ code: 'custom', message: COPY.REVIEW_PERCENT_MAX, path: [field] });
  }
});

/**
 * An item's fields without its row rule (see `reviewNumberObject`). A draft saves as you type, so a commitment may have
 * an empty title; closing the review checks it (task 2).
 */
export const reviewItemObject = z.object({
  id: idSchema,
  reviewId: idSchema,
  kind: z.enum(REVIEW_ITEM_KINDS),
  refId: idSchema.nullable(),
  title: text,
  side: z.enum(['us', 'partner', 'joint']).nullable(),
  ownerId: idSchema.nullable(),
  dueDate: nullableDate,
  milestoneId: idSchema.nullable(),
  answer: z.enum(HYPOTHESIS_ANSWERS).nullable(),
  note: text,
  moved: z.boolean(),
});

export const reviewItemSchema = reviewItemObject.refine((row) => row.answer === null || row.kind === 'hypothesis', {
  message: 'Only a hypothesis has an answer',
  path: ['answer'],
});

const dealText = (max: number) => z.string().max(max, COPY.DEAL_TOO_LONG(max));

/**
 * A deal line a held review keeps: every field a valid deal holds, at the deal's own limits, so closing never refuses a
 * deal the Deals file has. The partner's owner is a People name, as long as a name there may be. [builder's call] No
 * smallest length and no trim: a line keeps the text as the deal held it. Costs if wrong: a customer emptied by hand in
 * the sheet reads as an empty name rather than a line left out.
 */
export const reviewDealSchema = z.object({
  id: idSchema,
  reviewId: idSchema,
  dealId: idSchema,
  customer: dealText(DEAL_CUSTOMER_MAX),
  name: dealText(DEAL_NAME_MAX),
  stage: z.enum(STAGE_CHOICES),
  since: nullableDate,
  nextStep: dealText(DEAL_NEXT_STEP_MAX),
  ourOwner: dealText(DEAL_OWNER_MAX),
  partnerOwner: text,
}) satisfies z.ZodType<ReviewDeal>;
