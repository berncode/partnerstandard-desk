import { z } from 'zod';
import { COPY } from '@partner-desk/copy';
import { idSchema, isoDateSchema, updatedAtSchema, updatedBySchema } from '../shared/schemas';
import { DEAL_LEADS } from './deal-flow';
import { DEAL_BROUGHT_BY, DEAL_STAGES, DEAL_STATUSES, type Deal } from './types';

export const DEAL_CUSTOMER_MAX = 200;
export const DEAL_NAME_MAX = 120;
export const DEAL_OWNER_MAX = 120;
export const DEAL_NEXT_STEP_MAX = 300;
/** [builder's call] A website is a link, so it gets the same room as the customer name. */
export const DEAL_WEBSITE_MAX = 200;

/** Deal fields the app sets (the CRM sync sets the CRM id); values and patches never do. The day of a deal's stage follows its stage and status (changes.ts). */
export const DEAL_MANAGED = ['id', 'updatedAt', 'updatedBy', 'stageSince', 'crmId'] as const;

const short = (max: number) => z.string().max(max, COPY.DEAL_TOO_LONG(max));

export const dealSchema = z.object({
  id: idSchema,
  partnerId: z.string().min(1, COPY.REQUIRED('Partner')),
  customer: z.string().trim().min(1, COPY.REQUIRED('Customer')).max(DEAL_CUSTOMER_MAX, COPY.DEAL_TOO_LONG(DEAL_CUSTOMER_MAX)),
  customerWebsite: short(DEAL_WEBSITE_MAX),
  name: short(DEAL_NAME_MAX),
  value: z.number(COPY.NOT_NEGATIVE).min(0, COPY.NOT_NEGATIVE).nullable(),
  status: z.enum(DEAL_STATUSES),
  stage: z.enum(DEAL_STAGES).nullable(),
  stageSince: isoDateSchema.nullable(),
  closedOn: isoDateSchema.nullable(),
  broughtBy: z.enum(DEAL_BROUGHT_BY),
  ourOwner: short(DEAL_OWNER_MAX),
  partnerOwnerId: idSchema.nullable(),
  nextStep: short(DEAL_NEXT_STEP_MAX),
  lead: z.enum(DEAL_LEADS).nullable(),
  crmId: z.string().min(1).nullable(),
  updatedAt: updatedAtSchema,
  updatedBy: updatedBySchema,
}) satisfies z.ZodType<Deal>;
